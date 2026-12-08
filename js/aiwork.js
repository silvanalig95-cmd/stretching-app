// What the AI helper does with the app's own data: read one video (watching it, or reading its text) and keep the answer with it,
// read many, and look for more teachers. The calls are in gemini.js, the words and the careful reading in ai.js.
// Everything is opt-in: nothing here runs unless a person pressed a button.

import { ctx, client } from './ctx.js';
import { reanalyze } from './analyze.js';
import { askGemini, AIError } from './gemini.js';
import { videoPrompt, textPrompt, teacherPrompt, videoFindPrompt, readVideoAnswer, parseTeachers, parseVideoSuggestions } from './ai.js';
import { CATALOGUE } from './catalogue.js';
import { quotaDay, importVideoIds } from './youtube.js';
import { importRecords } from './state.js';
import { spendAi } from './aiplan.js';

export const MAX_MY_TEACHERS = 200;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What is known about a video as the text for Gemini to read (never your own notes, tags or ratings: only what is public). */
const textOf = (video) => ({
  title: video.title, channel: video.channel, durationSec: video.durationSec, description: video.description ?? '',
  chapters: video.profile?.chapters ?? [], comments: (video.comments ?? []).slice(0, 40).map((c) => c.t ?? c.text ?? c), transcript: video.transcript ?? '',
});

/**
 * Ask Gemini about one video. mode 'video': it watches the public video (needs only the id); 'text': it reads what is known.
 * Returns the checked reading ({v:1, ...}); throws AIError or AIParseError with a message a person can read.
 */
export async function askAboutVideo(video, { mode = 'video' } = {}) {
  if (!video?.id) throw new AIError('There is no video to look at.', 'rejected');
  const p = mode === 'video' ? videoPrompt(video) : textPrompt(textOf(video));
  const res = await askGemini({ system: p.system, prompt: p.prompt, maxTokens: p.maxTokens, video: mode === 'video' ? video.id : null, json: true, lowRes: true });
  spendAi(ctx.state, { calls: 1, watchSec: mode === 'video' ? video.durationSec ?? 0 : 0 }, quotaDay());   // what Google has now counted against today's free allowance (the answer may still turn out unreadable: it was used all the same)
  return readVideoAnswer(res.text, { durationSec: video.durationSec ?? null, model: res.model, mode });
}

/** The same, kept: the reading is stored with the video and its profile re-derived. */
export async function readStoredVideo(videoId, opts) {
  const video = ctx.state.videos[videoId];
  if (!video) throw new AIError('That video isn’t known to the app any more.', 'rejected');
  const ai = await askAboutVideo(video, opts);
  const now = ctx.state.videos[videoId] ?? video;   // (it may have been updated while Gemini was working)
  ctx.state.videos[videoId] = reanalyze({ ...now, ai });
  ctx.store.save();
  return ai;
}

/** Take a reading away again (the profile goes back to what the words alone say). */
export function removeReading(videoId) {
  const v = ctx.state.videos[videoId];
  if (!v?.ai) return false;
  const { ai, ...rest } = v;
  void ai;
  ctx.state.videos[videoId] = reanalyze(rest);
  ctx.store.save();
  return true;
}

/** Which stored videos are worth asking about (`only` limits it to some ids). 'video': library videos with no chapter list and no reading yet. 'text': any with comments or a transcript and no reading. */
export function aiCandidates(mode = 'video', { state = ctx.state, only = null } = {}) {
  const allowed = new Set(only ?? Object.keys(state.library));   // `only`: just these videos (a teacher's page), library or not
  const hasChapters = (v) => (v.profile?.chapters?.length ?? 0) >= 3;
  return Object.values(state.videos).filter((v) => allowed.has(v.id) && !v.ai && !v.broken && v.embeddable !== false && !state.blocked.includes(v.id)
    && (mode === 'video' ? !hasChapters(v) && (v.durationSec ?? 0) > 0 && (v.durationSec ?? 0) <= 90 * 60 : !!(v.comments?.length || v.transcript || v.description))).map((v) => v.id);
}

/**
 * Ask about many videos one after the other. It stops by itself when Gemini says it is busy or the day's allowance is used up,
 * and whenever `shouldStop()` says so. Returns what happened.
 */
export async function readMany(ids, { mode = 'video', progress = () => {}, shouldStop = () => false, pauseMs = mode === 'video' ? 0 : 4000, sleepFn = sleep, maxWaits = 3 } = {}) {
  const out = { done: 0, failed: [], stopped: null };
  for (const [i, id] of ids.entries()) {
    if (shouldStop()) { out.stopped = 'you'; break; }
    progress(`${i + 1} of ${ids.length}: ${ctx.state.videos[id]?.title ?? id}`);
    let waits = 0, ended = false;
    for (;;) {
      try { await readStoredVideo(id, { mode }); out.done++; break; }
      catch (e) {
        if (e.code === 'busy' && waits < maxWaits && !shouldStop()) {   // a pause Google asks for (a per-minute limit): wait it out and try this video again
          waits++;
          progress(`Google asks for a short pause (${Math.min(e.retryAfter ?? 30, 120)} s)…`);
          await sleepFn(Math.min(e.retryAfter ?? 30, 120) * 1000);
          continue;
        }
        if (['daily_cap', 'google_daily', 'busy', 'invalid_key', 'no_key', 'offline', 'unreachable', 'model'].includes(e.code)) { out.stopped = e.code; out.message = e.message; ended = true; break; }
        out.failed.push({ id, message: e.message });
        break;
      }
    }
    if (ended) break;
    if (pauseMs && i < ids.length - 1) await sleepFn(pauseMs);
  }
  return out;
}

/**
 * Ask Gemini (with Google Search) for follow-along videos that are not stored yet. What comes back are only ids, titles and a reason:
 * nothing is believed or kept until YouTube has confirmed the video exists (findVideosWithGemini).
 * @returns {Promise<{videos:{id:string,title:string,channel:string,why:string}[], sources:{uri:string,title:string}[], queries:string[]}>}
 */
export async function suggestVideos({ areas = [], styles = [], terms = [], minMin = null, count = 12 } = {}) {
  const st = ctx.state;
  const known = [...Object.keys(st.videos), ...(st.blocked ?? []), ...Object.keys(st.rejected ?? {})];
  const titles = Object.keys(st.library ?? {}).map((id) => st.videos[id]?.title).filter(Boolean).slice(-40);
  const p = videoFindPrompt({ areas, styles, terms, minMin, exclude: titles, count });
  const res = await askGemini({ system: p.system, prompt: p.prompt, maxTokens: p.maxTokens, search: true, json: false });
  spendAi(st, { calls: 1 }, quotaDay());
  return { videos: parseVideoSuggestions(res.text, { known, max: count + 8 }), sources: res.sources ?? [], queries: res.queries ?? [] };
}

/**
 * Gemini suggests videos, YouTube confirms them (about 1 unit per 50), and the quality filter judges them like any other discovered video:
 * what is not a good routine of a kind you want is turned away and remembered, not stored.
 * @returns {Promise<{suggested:number, added:number, filtered:number, missing:number, noYouTube:boolean, addedIds:string[], sources:object[], queries:string[]}>}
 */
export async function findVideosWithGemini({ areas = [], styles = [], terms = [], minMin = null, count = 12, progress = () => {} } = {}) {
  const found = await suggestVideos({ areas, styles, terms, minMin, count });
  const out = { suggested: found.videos.length, added: 0, filtered: 0, missing: 0, noYouTube: false, addedIds: [], sources: found.sources, queries: found.queries };
  if (!found.videos.length) return out;
  const yt = client();
  if (!yt) { out.noYouTube = true; return out; }
  const res = await importVideoIds({ client: yt, ids: found.videos.map((v) => v.id), state: ctx.state, progress });
  const before = new Set(Object.keys(ctx.state.videos));
  out.addedIds = res.records.filter((r) => !before.has(r.id)).map((r) => r.id);
  out.added = importRecords(ctx.state, res.records, { rejected: res.rejected });
  out.filtered = res.filtered ?? 0; out.missing = res.missing ?? 0;
  ctx.store.save();
  return out;
}

/**
 * Ask Gemini (with Google Search) for teachers that are not in the list yet. The answer is checked and marked unverified.
 * @returns {Promise<{teachers:object[], sources:{uri:string,title:string}[], queries:string[]}>}
 */
export async function suggestTeachers({ styles = [], focus = [], voice = '', count = 8 } = {}) {
  const mine = ctx.state.myTeachers ?? [];
  const known = [...CATALOGUE.map((t) => t.name), ...mine.map((t) => t.name)];
  const p = teacherPrompt({ styles, focus, voice, exclude: known, count });
  const res = await askGemini({ system: p.system, prompt: p.prompt, maxTokens: p.maxTokens, search: true, json: false });
  return { teachers: parseTeachers(res.text, { known }), sources: res.sources ?? [], queries: res.queries ?? [] };
}

/** Keep a suggested teacher in your own list. */
export function keepTeacher(entry) {
  const list = (ctx.state.myTeachers ??= []);
  const key = entry.name.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (list.some((t) => t.name.toLowerCase().replace(/[^a-z0-9]+/g, '') === key)) return false;
  if (list.length >= MAX_MY_TEACHERS) list.shift();
  list.push(entry);
  ctx.store.save();
  return true;
}
export function dropTeacher(name) {
  const before = (ctx.state.myTeachers ?? []).length;
  ctx.state.myTeachers = (ctx.state.myTeachers ?? []).filter((t) => t.name !== name);
  if (ctx.state.myTeachers.length !== before) ctx.store.save();
}
