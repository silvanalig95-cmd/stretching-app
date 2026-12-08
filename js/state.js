// The app's data shape, how it is upgraded between versions, and the pure
// functions that change it. (Disk/browser persistence lives in store.js.)
//
// Two kinds of data, saved separately:
//   PROFILE (precious, small)  library, history & ratings, blocked, following, preferences
//   INDEX   (rebuildable)      every video the app has seen + its analysis, channels, search memory
// Losing the index costs some re-fetching. Losing the profile would cost you your
// history, so it is versioned, migrated, backed up (serve.py) and never edited
// by a version that doesn't understand it.

import { SUGGESTIONS, SUGGESTIONS_VERSION } from '../data/suggestions.js';
import { analyzeVideoText, reanalyze, ANALYSIS_VERSION } from './analyze.js';
import { VOICES } from './teacher.js';
import { mergeVideo } from './youtube.js';
import { STYLE_BY_ID } from './style.js';
import { localDate, channelKey, channelBlocker, channelMatcher, scoring } from './model.js';
import { DEFAULT_KINDS, DEFAULT_MIN_SCORE, DEFAULT_PREFER_MIN, rejectedRecently } from './score.js';
import { APP_NAME } from './brand.js';
import { normName } from './channel.js';

export const SCHEMA = 2;
export const MAX_VIDEOS = 2000;
export const DEFAULT_TRUSTED = [
  'Yoga With Adriene', 'Yoga With Kassandra', 'Sarah Beth Yoga', 'Boho Beautiful', 'Mady Morrison', 'Travis Eliot', 'Breathe and Flow',
];
export const DEFAULT_PREFS = {
  trusted: DEFAULT_TRUSTED, adventure: 0.35, minMin: 20, maxMin: 90, searchWeb: true,
  smartSearch: true,   // a search starts from the videos you have collected and asks YouTube only for what they don't cover (js/searchplan.js)
  preferMin: DEFAULT_PREFER_MIN,   // the shortest video you usually want, in minutes: shorter ones rank lower and are collected sparingly, never left out (0 = no preference)
  thoroughness: 'balanced',   // how wide a web search goes: quick | balanced | thorough | exhaustive (see THOROUGHNESS)
  autoLibrary: false,  // true: everything a search finds is added to your library automatically
  focus: [],           // your standing tight / weak spots: [{id, mode}]
  weeklyGoal: 3,       // routines per week you aim for in the training log (0 = no goal)
  enrichTop: 3,        // read comments for this many top picks that haven't been read yet
  showSpecific: false, // show the specific muscle chips (lower abs, psoas, knees...) in the pickers
  voice: '',           // a standing wish: 'female' or 'male' teacher ('' = no preference)
  minScore: DEFAULT_MIN_SCORE,      // the quality filter: videos you did not choose yourself that score lower than this (0-100) are neither stored nor shown (js/score.js)
  wantedKinds: [...DEFAULT_KINDS],  // which kinds of routine count for that score: yoga, stretch, pilates, mobility, rolling, rehab, taichi, meditation, barre, strength
  bestQuality: true,   // ask YouTube for the highest picture quality when a video plays (it may not obey; see js/player.js)
};

export function emptyState() {
  return {
    schema: SCHEMA,
    analysisVersion: ANALYSIS_VERSION,
    suggestionsVersion: 0,
    // ---- profile
    library: {},     // id -> {addedAt, tags[], note, snapshot:{title, channel, durationSec}}  (starts EMPTY: you build it)
    history: [],     // every routine you've done, with your "did it help?" answers
    blocked: [],     // video ids you never want to see again
    blockedChannels: [],  // channels you never want to see again: [{key, name, channelId?}]
    favoriteChannels: [], // channels you love: their videos rank higher when they fit the request [{key, name, channelId?}]
    teacherVoices: [], // who teaches on a channel, as you told the app: [{key, name, channelId?, voice: 'female'|'male'|'mixed'}]
    myTeachers: [],   // teachers you kept from Gemini's suggestions: entries like the built-in teachers list, marked by: 'gemini'
    teacherChannels: {},   // which YouTube channel a teacher in the list is, once you picked it: {normalised name: channelId} (their page matches videos by it)
    following: [],   // teachers whose uploads you track: [{channelId, name, addedAt}]
    savedSearches: [], // named library searches: [{id, name, q, area, len, tag, tab}]
    collections: [], // your own groups of library videos ("Morning", "After a run"): [{id, name, videoIds[], createdAt}]
    styleFixes: {},  // videoId -> style id, when you told the app what kind of routine a video really is
    prefs: { ...DEFAULT_PREFS, trusted: [...DEFAULT_TRUSTED], focus: [] },
    // ---- index
    videos: {},      // id -> video record (metadata + raw text/comments sample + derived profile)
    channels: {},    // channelId -> {id, name, subscribers}
    queryLog: {},    // normalized query -> {count, order, nextPageToken, lastAt}
    rejected: {},    // videos the quality filter turned away: id -> [score, day number]. Remembered so they are not fetched and judged again and again (js/state.js rememberRejected)
    quota: { day: '', used: 0 },
    aiUse: { day: '', calls: 0, watchSec: 0 },   // what the AI helper has used today (Google's day): requests, and seconds of video watched (js/aiplan.js)
  };
}

/** The two documents that go to disk. */
export function splitState(state) {
  return {
    profile: { app: 'unfurl', schema: SCHEMA, library: state.library, history: state.history, blocked: state.blocked, blockedChannels: state.blockedChannels, favoriteChannels: state.favoriteChannels, teacherVoices: state.teacherVoices, myTeachers: state.myTeachers, teacherChannels: state.teacherChannels, collections: state.collections, styleFixes: state.styleFixes, following: state.following, savedSearches: state.savedSearches, prefs: state.prefs },
    index: { schema: SCHEMA, analysisVersion: state.analysisVersion, suggestionsVersion: state.suggestionsVersion, videos: state.videos, channels: state.channels, queryLog: state.queryLog, rejected: state.rejected, quota: state.quota, aiUse: state.aiUse },
  };
}

// ---------------------------------------------------------------- upgrading old data

/**
 * Upgrade steps for the PROFILE document: PROFILE_MIGRATIONS[n] turns a schema-n
 * profile into a schema-(n+1) profile. (Schema 1 was a single combined state.json;
 * see fromLegacyV1.) Add a step here whenever the profile's shape changes, bump
 * SCHEMA, and add a test with a saved sample of the old shape.
 */
export const PROFILE_MIGRATIONS = {};

export function migrateProfile(doc, target = SCHEMA, migrations = PROFILE_MIGRATIONS) {
  let d = doc;
  while ((d.schema ?? 1) < target) {
    const step = migrations[d.schema ?? 1];
    if (!step) throw new Error(`No upgrade path from data format ${d.schema ?? 1} to ${target}.`);
    d = step(structuredClone(d));
  }
  return d;
}

/** Version 1 kept everything in one file; split it, and turn "saved" + "done" + hand-added videos into the library. */
export function fromLegacyV1(legacy) {
  const lv = legacy.videos && typeof legacy.videos === 'object' ? legacy.videos : {};
  const snap = (v) => (v ? { title: v.title, channel: v.channel, durationSec: v.durationSec } : undefined);
  const library = {};
  const add = (id, at) => {
    if (!id || library[id]) return;
    library[id] = { addedAt: at || lv[id]?.addedAt || Date.now(), tags: [], note: '', snapshot: snap(lv[id]) };
  };
  for (const id of legacy.saved ?? []) add(id);
  for (const h of legacy.history ?? []) add(h.videoId, Date.parse(h.at));
  for (const v of Object.values(lv)) if (v?.source === 'manual') add(v.id, v.addedAt);

  const videos = {};
  for (const [id, v] of Object.entries(lv)) if (v && typeof v === 'object') videos[id] = { ...v, source: v.source === 'starter' ? 'suggestion' : v.source };
  return {
    profile: {
      app: 'unfurl', schema: SCHEMA, library,
      history: (legacy.history ?? []).map((h) => ({ ...h, title: h.title ?? lv[h.videoId]?.title, channel: h.channel ?? lv[h.videoId]?.channel })),
      blocked: legacy.blocked ?? [], following: [],
      prefs: { ...DEFAULT_PREFS, ...(legacy.prefs ?? {}) },
    },
    index: { schema: SCHEMA, analysisVersion: legacy.analysisVersion ?? 1, suggestionsVersion: 0, videos, channels: legacy.channels ?? {}, queryLog: legacy.queryLog ?? {}, quota: legacy.quota ?? { day: '', used: 0 } },
  };
}

// ---------------------------------------------------------------- loading

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

/**
 * Turn whatever is on disk into a ready-to-use state.
 * @param {{profile?:object|null, index?:object|null, legacy?:object|null}} docs  legacy = an old single-file state
 * @returns {{state:object, readOnly:boolean, changed:boolean, notes:string[]}}
 *   changed: something was upgraded/repaired/seeded, so it should be saved.
 *   readOnly: the data is from a NEWER version of the app; don't write anything.
 *   droppedStrength: the data came from versions 0.4/0.5, which had a Strength section; it was removed (see dropStrength).
 */
export function loadState({ profile = null, index = null, legacy = null } = {}) {
  const notes = [];
  let changed = false, readOnly = false;
  let p = isObj(profile) ? profile : null, ix = isObj(index) ? index : null;

  if (!p && isObj(legacy)) {
    ({ profile: p, index: ix } = fromLegacyV1(legacy));
    notes.push('Upgraded your data to the new format. Your old file was kept as a backup.');
    changed = true;
  }
  if (p && (p.schema ?? 1) > SCHEMA) {
    readOnly = true;
    notes.push(`Your data was saved by a newer version of ${APP_NAME} (data format ${p.schema}; this version understands ${SCHEMA}). It is shown read-only so nothing gets damaged. Please update the app.`);
  } else if (p && (p.schema ?? 1) < SCHEMA) {
    p = migrateProfile(p);
    notes.push('Upgraded your data to the current format (a backup of the old one was kept).');
    changed = true;
  }

  let droppedStrength = false;
  if (p && !readOnly && dropStrength(p)) {
    droppedStrength = true; changed = true;
    notes.push('The Strength section has been removed: its saved workouts, plans and sessions are gone from your data. A copy of your data from just before is kept under Settings → Your data → Backups.');
  }

  const s = emptyState();
  if (p) {
    if (isObj(p.library)) s.library = p.library;
    if (Array.isArray(p.history)) s.history = p.history.filter((h) => isObj(h) && typeof h.videoId === 'string');
    if (Array.isArray(p.blocked)) s.blocked = p.blocked;
    if (Array.isArray(p.blockedChannels)) s.blockedChannels = p.blockedChannels.filter((c) => isObj(c) && typeof c.key === 'string');
    if (Array.isArray(p.favoriteChannels)) s.favoriteChannels = p.favoriteChannels.filter((c) => isObj(c) && typeof c.key === 'string');
    if (Array.isArray(p.teacherVoices)) s.teacherVoices = p.teacherVoices.filter((c) => isObj(c) && typeof c.key === 'string' && VOICES.includes(c.voice)).slice(0, MAX_TEACHER_MARKS);
    if (Array.isArray(p.myTeachers)) s.myTeachers = p.myTeachers.filter((t) => isObj(t) && typeof t.name === 'string' && t.name.trim() && Array.isArray(t.styles)).slice(0, 200);
    if (isObj(p.teacherChannels)) s.teacherChannels = Object.fromEntries(Object.entries(p.teacherChannels).filter(([k, v]) => k && typeof v === 'string' && /^UC[\w-]{22}$/.test(v)).slice(0, MAX_TEACHER_CHANNELS));
    s.collections = cleanCollections(p.collections);
    if (isObj(p.styleFixes)) s.styleFixes = Object.fromEntries(Object.entries(p.styleFixes).filter(([k, v]) => typeof k === 'string' && STYLE_BY_ID[v]));
    if (Array.isArray(p.following)) s.following = p.following;
    if (Array.isArray(p.savedSearches)) s.savedSearches = p.savedSearches.filter((x) => isObj(x) && typeof x.q === 'string');
    if (isObj(p.prefs)) {
      s.prefs = { ...s.prefs, ...p.prefs };
      if (!('preferMin' in p.prefs)) {   // saved before there was a length preference
        s.prefs.preferMin = DEFAULT_PREFER_MIN; if (!readOnly) changed = true;   // (data from a newer version is shown as it is and never rewritten)
        if (p.prefs.minMin === 10 && p.prefs.maxMin === 25 && !readOnly) {   // the old starting range, never changed: it left out every long video
          s.prefs.minMin = 20; s.prefs.maxMin = 90;
          notes.push(`Today now starts at ${DEFAULT_PREFER_MIN} minutes and goes up to 90: shorter routines are rarely what people want, and the old 10–25 range hid every long one. You can change it on Today, and the shortest length you usually want under Settings → Quality filter.`);
        }
      }
    }
  }
  if (ix && ((ix.schema ?? 1) === SCHEMA || readOnly)) {
    if (isObj(ix.videos)) s.videos = ix.videos;
    if (isObj(ix.channels)) s.channels = ix.channels;
    if (isObj(ix.queryLog)) s.queryLog = ix.queryLog;
    if (isObj(ix.rejected)) s.rejected = Object.fromEntries(Object.entries(ix.rejected).filter(([k, v]) => /^[\w-]{11}$/.test(k) && Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1])).slice(-MAX_REJECTED));
    if (isObj(ix.quota)) s.quota = ix.quota;
    if (isObj(ix.aiUse) && typeof ix.aiUse.day === 'string') s.aiUse = { day: ix.aiUse.day, calls: Math.max(0, Number(ix.aiUse.calls) || 0), watchSec: Math.max(0, Number(ix.aiUse.watchSec) || 0) };
    s.suggestionsVersion = ix.suggestionsVersion ?? 0;
    s.analysisVersion = ix.analysisVersion ?? 1;
  } else if (ix) {
    changed = true; // an index from an incompatible version is simply rebuilt
  }

  for (const [id, fix] of Object.entries(s.styleFixes)) {   // corrections live in the profile; make sure the index agrees with them
    const v = s.videos[id];
    if (isObj(v) && v.styleFix !== fix) { v.styleFix = fix; if (v.profile) s.videos[id] = reanalyze(v); }
  }
  if (!readOnly) {
    if (seedSuggestions(s)) changed = true;
    if (ensureStubs(s)) changed = true;
    if (reindex(s)) changed = true;
  } else {
    ensureStubs(s);
  }
  for (const [id, v] of Object.entries(s.videos)) {
    if (!isObj(v)) { delete s.videos[id]; continue; }
    v.id = id;
    if (!v.profile) v.profile = analyzeVideoText(v);
  }
  return { state: s, readOnly, changed, notes, droppedStrength };
}

/**
 * Versions 0.4 and 0.5 briefly carried a Strength section (workouts, plans, logged sessions, a weekly strength goal).
 * It no longer exists, so what it left in a profile is removed rather than shown as something it was not.
 * Everything else is untouched. Works on `p` in place and says whether there was anything to remove.
 */
function dropStrength(p) {
  let found = false;
  if ('strength' in p) { delete p.strength; found = true; }
  if (Array.isArray(p.history)) {
    const kept = p.history.filter((h) => !(isObj(h) && h.kind === 'strength'));
    if (kept.length !== p.history.length) { p.history = kept; found = true; }
    for (const h of p.history) if (isObj(h) && 'category' in h) { delete h.category; found = true; }   // "stretching / strength / other" on things logged without a video
  }
  if (isObj(p.prefs)) for (const k of ['strengthGoal', 'strengthGoalSet']) if (k in p.prefs) { delete p.prefs[k]; found = true; }
  return found;
}

/** Fresh install / tests: an empty library and the suggestions shelf. */
export const freshState = () => loadState({}).state;

/** Add any suggestions this install hasn't seen. Never touches existing records. */
function seedSuggestions(s) {
  if (s.suggestionsVersion >= SUGGESTIONS_VERSION) return false;
  for (const v of SUGGESTIONS) if (!s.videos[v.id]) s.videos[v.id] = { ...v, addedAt: Date.now() };
  s.suggestionsVersion = SUGGESTIONS_VERSION;
  return true;
}

/** Library/history must never point at a video the index has lost (e.g. after the index was deleted). */
function ensureStubs(s) {
  let changed = false;
  const need = [
    ...Object.entries(s.library).map(([id, l]) => [id, l.snapshot]),
    ...s.history.map((h) => [h.videoId, { title: h.title, channel: h.channel }]),
  ];
  for (const [id, snap] of need) {
    if (s.videos[id]) continue;
    s.videos[id] = { id, title: snap?.title ?? 'Video (details will reload)', channel: snap?.channel ?? '', durationSec: snap?.durationSec ?? null, verified: false, source: 'restored', embeddable: true, addedAt: Date.now() };
    changed = true;
  }
  return changed;
}

/** If the analysis code changed since this data was last analysed, redo it from the stored raw material. */
function reindex(s) {
  if (s.analysisVersion === ANALYSIS_VERSION) return false;
  for (const [id, v] of Object.entries(s.videos)) if (isObj(v)) s.videos[id] = reanalyze(withMine(s, id, v));
  s.analysisVersion = ANALYSIS_VERSION;
  return true;
}
export const reindexAll = (s) => { s.analysisVersion = -1; return reindex(s); };

// ---------------------------------------------------------------- your own words about a video

/**
 * What you wrote about a video: its library note and tags, and what you wrote after doing it. The notes live in your
 * profile (they are yours); a copy rides along on the video record so the analysis can read them, and is renewed
 * whenever they change or the index is rebuilt.
 */
export function mineFor(state, id) {
  const lib = state.library[id];
  const note = lib?.note ?? '', tags = lib?.tags ?? [];
  const sessions = state.history.filter((h) => h.videoId === id && h.note).map((h) => h.note).slice(-5);
  return note || tags.length || sessions.length ? { note, tags: [...tags], sessions } : null;
}
function withMine(state, id, video) {
  const mine = mineFor(state, id);
  const next = { ...video };
  if (mine) next.mine = mine; else delete next.mine;
  return next;
}
/** Re-read one video with your latest words about it (after a note, tag or session note changed). */
export function refreshMine(state, id) {
  const v = state.videos[id];
  if (!isObj(v)) return;
  const had = JSON.stringify(v.mine ?? null);
  const next = withMine(state, id, v);
  if (JSON.stringify(next.mine ?? null) !== had) state.videos[id] = reanalyze(next);
}
/** The same for every video that has (or just lost) words of yours. */
export function refreshAllMine(state) {
  for (const id of Object.keys(state.videos)) refreshMine(state, id);
}

// ---------------------------------------------------------------- library

export const inLibrary = (state, id) => id in state.library;

function snapshot(state, id) {
  const v = state.videos[id];
  if (v && state.library[id]) state.library[id].snapshot = { title: v.title, channel: v.channel, durationSec: v.durationSec };
}

export function addToLibrary(state, id, extra = {}) {
  if (!state.library[id]) state.library[id] = { addedAt: Date.now(), tags: [], note: '' };
  Object.assign(state.library[id], extra);
  snapshot(state, id);
  return state.library[id];
}
export function removeFromLibrary(state, id) {
  delete state.library[id];
  for (const c of state.collections) c.videoIds = c.videoIds.filter((x) => x !== id);   // a collection only holds library videos
  refreshMine(state, id);
}
/** Returns true if the video is in the library afterwards. */
export function toggleLibrary(state, id) {
  if (inLibrary(state, id)) { removeFromLibrary(state, id); return false; }
  addToLibrary(state, id); return true;
}
// ---------------------------------------------------------------- collections and style corrections

export const MAX_COLLECTIONS = 30;
const cleanCollections = (raw) => (Array.isArray(raw) ? raw : []).filter((c) => isObj(c) && typeof c.id === 'string' && typeof c.name === 'string' && c.name.trim()).slice(0, MAX_COLLECTIONS)
  .map((c) => ({ id: c.id, name: c.name.trim().slice(0, 40), createdAt: Number(c.createdAt) || 0, videoIds: [...new Set((Array.isArray(c.videoIds) ? c.videoIds : []).filter((x) => typeof x === 'string'))].slice(0, 500) }));

/** A new, empty collection. Returns it, the existing one if the name is taken, or null (no name / too many). */
export function createCollection(state, name) {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!clean) return null;
  const same = state.collections.find((c) => c.name.toLowerCase() === clean.toLowerCase());
  if (same) return same;
  if (state.collections.length >= MAX_COLLECTIONS) return null;
  const c = { id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: clean, videoIds: [], createdAt: Date.now() };
  state.collections.push(c);
  return c;
}
export function renameCollection(state, id, name) {
  const c = state.collections.find((x) => x.id === id);
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!c || !clean || state.collections.some((x) => x.id !== id && x.name.toLowerCase() === clean.toLowerCase())) return false;
  c.name = clean;
  return true;
}
export function deleteCollection(state, id) { state.collections = state.collections.filter((c) => c.id !== id); }
/** Adding puts the video in your library too (a collection is a way of sorting what you keep). */
export function addToCollection(state, id, videoId) {
  const c = state.collections.find((x) => x.id === id);
  if (!c || !state.videos[videoId]) return false;
  addToLibrary(state, videoId);
  if (!c.videoIds.includes(videoId)) c.videoIds.push(videoId);
  return true;
}
export function removeFromCollection(state, id, videoId) {
  const c = state.collections.find((x) => x.id === id);
  if (c) c.videoIds = c.videoIds.filter((x) => x !== videoId);
}
/** Move a video one place earlier (-1) or later (+1) in a collection, for "play in order". */
export function moveInCollection(state, id, videoId, dir) {
  const c = state.collections.find((x) => x.id === id);
  const i = c ? c.videoIds.indexOf(videoId) : -1, j = i + dir;
  if (i < 0 || j < 0 || j >= c.videoIds.length) return false;
  [c.videoIds[i], c.videoIds[j]] = [c.videoIds[j], c.videoIds[i]];
  return true;
}
export const collectionsOf = (state, videoId) => state.collections.filter((c) => c.videoIds.includes(videoId));

/** "This is really Pilates": remember the person's correction of what kind of routine a video is. `null` takes it back. */
export function setStyleFix(state, videoId, styleId) {
  if (styleId && !STYLE_BY_ID[styleId]) return false;
  if (styleId) state.styleFixes[videoId] = styleId; else delete state.styleFixes[videoId];
  const v = state.videos[videoId];
  if (v) {
    if (styleId) v.styleFix = styleId; else delete v.styleFix;
    state.videos[videoId] = reanalyze(v);
  }
  return true;
}

export function updateLibraryItem(state, id, { tags, note }) {
  const item = state.library[id];
  if (!item) return null;
  if (tags) item.tags = [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 12);
  if (note != null) item.note = String(note).slice(0, 500);
  refreshMine(state, id);
  return item;
}
export const allTags = (state) => [...new Set(Object.values(state.library).flatMap((l) => l.tags ?? []))].sort();

// ---------------------------------------------------------------- discovery results

/** Merge a discovery result into the index. Returns how many videos are new. */
export function applyDiscovery(state, result) {
  let added = 0;
  for (const r of result.records) {
    const isNew = !state.videos[r.id];
    if (isNew) added++;
    state.videos[r.id] = mergeVideo(state.videos[r.id], r);
    if (isNew && state.prefs.autoLibrary) addToLibrary(state, r.id);
  }
  Object.assign(state.channels, result.channels);
  rememberRejected(state, result.rejected);
  for (const [k, u] of Object.entries(result.queryUpdates)) state.queryLog[k] = { ...state.queryLog[k], ...u };
  trimIndex(state);
  return added;
}

export const MAX_REJECTED = 3000;
const today = () => Math.floor(Date.now() / 864e5);
const withId = (id, v) => (v.id === id ? v : { ...v, id });   // the key is the truth about which video a record is

/** Remember videos the quality filter turned away ({id: score}), so the next search or sweep does not fetch and judge them again. */
export function rememberRejected(state, scores = {}) {
  for (const [id, score] of Object.entries(scores)) if (id in state.rejected) { delete state.rejected[id]; state.rejected[id] = [score, today()]; } else state.rejected[id] = [score, today()];
  trimRejected(state);
}
export function trimRejected(state) {
  const ids = Object.keys(state.rejected);
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_REJECTED))) delete state.rejected[id];   // (insertion order: the oldest go first)
}
/** Was this id turned away recently, and is it still below what you ask for? Then it is not worth another look. */
export function isRejected(state, id, min = state.prefs.minScore ?? DEFAULT_MIN_SCORE) {
  return rejectedRecently(state.rejected?.[id], min, today());
}

/**
 * Past the cap, forget the lowest-scoring discovered videos first (never your library, history, suggestions, or videos you picked by hand).
 * Before this it forgot whatever had the worst like ratio, which has little to do with whether it is a good routine for you.
 */
export function trimIndex(state, max = MAX_VIDEOS) {
  const ids = Object.keys(state.videos);
  if (ids.length <= max) return;
  const sc = scoring(state);
  const droppable = ids.filter((id) => !sc.exempt(withId(id, state.videos[id]))).map((id) => [id, sc.verdict(withId(id, state.videos[id])).score]).sort((a, b) => a[1] - b[1]);
  for (const [id] of droppable.slice(0, ids.length - max)) delete state.videos[id];
}

/**
 * Take out of the index the discovered videos that no longer pass your filter, or whose channel you blocked. Library videos, anything you did,
 * hand-picked links and the starter shelf are never touched.
 * @returns {{removed:number, blocked:number, lowScore:number}}
 */
export function tidyIndex(state) {
  const sc = scoring(state);
  let blocked = 0, lowScore = 0;
  for (const [id, v] of Object.entries(state.videos)) {
    if (sc.exempt(withId(id, v))) continue;
    const verdict = sc.verdict(withId(id, v));
    if (verdict.ok) continue;
    if (verdict.reason === 'score') { lowScore++; rememberRejected(state, { [id]: verdict.score }); } else blocked++;
    delete state.videos[id];
  }
  return { removed: blocked + lowScore, blocked, lowScore };
}

/** After blocking a channel: its stored videos go too (except ones in your library or that you did). Returns how many. */
export function purgeChannelVideos(state, entry) {
  const sc = scoring(state);
  const is = channelMatcher([entry]);
  let n = 0;
  for (const [id, v] of Object.entries(state.videos)) if (is(v) && !sc.exempt(withId(id, v))) { delete state.videos[id]; n++; }
  return n;
}

/** Add a hand-picked video (pasted link) to the index AND your library. */
export function addManualVideo(state, rec, { toLibrary = true } = {}) {
  const base = { views: null, likes: null, embeddable: true, verified: false, source: 'manual', addedAt: Date.now(), ...rec };
  const merged = mergeVideo(state.videos[rec.id], { ...base, profile: undefined });
  merged.profile = analyzeVideoText(merged);
  state.videos[rec.id] = merged;
  if (toLibrary) addToLibrary(state, rec.id);
  return merged;
}

/** Records from a channel/playlist import: into the index, optionally into the library. */
/** Keep a video that has already been analysed (profile, evidence and comment sample intact), optionally in the library. */
export function addAnalyzedVideo(state, video, { toLibrary = true } = {}) {
  const merged = mergeVideo(state.videos[video.id], { addedAt: Date.now(), ...video, source: 'manual' });
  state.videos[video.id] = merged;
  if (toLibrary) addToLibrary(state, video.id);
  return merged;
}

export function importRecords(state, records, { toLibrary = false, rejected = null } = {}) {
  let added = 0;
  if (rejected) rememberRejected(state, rejected);
  for (const r of records) {
    if (!state.videos[r.id]) added++;
    state.videos[r.id] = mergeVideo(state.videos[r.id], r);
    if (toLibrary || state.prefs.autoLibrary) addToLibrary(state, r.id);
  }
  trimIndex(state);
  return added;
}

// ---------------------------------------------------------------- saved searches

/** Remember a library search (text + filters) under a name. Re-saving a name replaces it. */
export function saveSearch(state, { name, q = '', area = '', len = '', tag = '', tab = 'mine' }) {
  const nm = String(name ?? '').trim().slice(0, 40);
  if (!nm || (!q.trim() && !area && !len && !tag)) return null;
  state.savedSearches = state.savedSearches.filter((x) => x.name.toLowerCase() !== nm.toLowerCase());
  const rec = { id: newId(), name: nm, q: q.slice(0, 200), area, len, tag, tab };
  state.savedSearches.push(rec);
  state.savedSearches = state.savedSearches.slice(-20);
  return rec;
}
export function deleteSavedSearch(state, id) { state.savedSearches = state.savedSearches.filter((x) => x.id !== id); }

// ---------------------------------------------------------------- following

export function followChannel(state, { channelId, name }) {
  if (!channelId || state.following.some((f) => f.channelId === channelId)) return false;
  state.following.push({ channelId, name, addedAt: Date.now(), lastChecked: null });
  return true;
}
export const MAX_TEACHER_CHANNELS = 400;
/** Remember which YouTube channel a teacher is (so their page finds their videos even if YouTube titles the channel differently). */
export function linkTeacherChannel(state, name, channelId) {
  const key = normName(name);
  if (!key || !/^UC[\w-]{22}$/.test(channelId ?? '')) return false;
  if (state.teacherChannels[key] === channelId) return false;
  if (!(key in state.teacherChannels) && Object.keys(state.teacherChannels).length >= MAX_TEACHER_CHANNELS) delete state.teacherChannels[Object.keys(state.teacherChannels)[0]];
  state.teacherChannels[key] = channelId;
  return true;
}
export function unfollowChannel(state, channelId) { state.following = state.following.filter((f) => f.channelId !== channelId); }

// ---------------------------------------------------------------- history

const newId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

const validDay = (d) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= localDate() ? d : null);

/**
 * Record a finished routine and what you thought of it. A routine you've done is
 * part of your practice, so it joins your library.
 */
function cleanWatch(w) {
  if (!isObj(w) || !(Number(w.sec) > 0)) return null;
  const f = Number(w.fraction);
  return { sec: Math.min(86400, Math.round(Number(w.sec))), ...(w.fraction != null && f >= 0 && f <= 1 ? { fraction: Math.round(f * 100) / 100 } : {}),
    ...(Array.isArray(w.skipped) && w.skipped.length ? { skipped: w.skipped.slice(0, 6).map((x) => String(x).slice(0, 60)) } : {}) };
}

export function logSession(state, entry, { library = true } = {}) {
  const v = state.videos[entry.videoId];
  const manual = !entry.videoId;                 // something you did that is not a video: a class, a walk, your own routine
  const minutes = Math.max(0, Math.min(600, Math.round(Number(entry.minutes) || 0)));
  const rec = {
    id: newId(),
    at: new Date().toISOString(),
    date: validDay(entry.date) ?? localDate(),   // a routine can be logged for an earlier day, never a future one
    videoId: entry.videoId ?? '',
    title: v?.title ?? (manual ? String(entry.title ?? '').trim().slice(0, 120) || 'Something I did' : undefined), channel: v?.channel,
    durationSec: v?.durationSec ?? (minutes ? minutes * 60 : null),   // kept so the minutes in your training log don't change if the video does
    ...(manual ? { kind: 'manual' } : {}),
    areas: entry.areas ?? [],
    ratings: entry.ratings ?? {},
    intensity: entry.intensity ?? null,
    repeat: entry.repeat ?? null,
    note: (entry.note ?? '').slice(0, 500),
    ...(cleanWatch(entry.watch) ? { watch: cleanWatch(entry.watch) } : {}),   // how much of the video was played, when you followed along in the app
  };
  state.history.push(rec);
  if (rec.note && !manual) refreshMine(state, rec.videoId);
  if (manual) return rec;
  if (rec.repeat === 'no') { blockVideo(state, rec.videoId); removeFromLibrary(state, rec.videoId); }
  else if (library) addToLibrary(state, rec.videoId);
  return rec;
}

/** Change an entry of your log afterwards (how it went, the day, the note). Same rules as when it was logged. */
export function updateSession(state, id, patch, { library = true } = {}) {
  const rec = state.history.find((x) => x.id === id);
  if (!rec) return null;
  const wasNo = rec.repeat === 'no';
  if ('date' in patch && validDay(patch.date)) rec.date = patch.date;
  if ('areas' in patch) rec.areas = patch.areas ?? [];
  if ('ratings' in patch) rec.ratings = patch.ratings ?? {};
  if ('intensity' in patch) rec.intensity = patch.intensity ?? null;
  if ('repeat' in patch) rec.repeat = patch.repeat ?? null;
  if ('note' in patch) rec.note = String(patch.note ?? '').slice(0, 500);
  if ('title' in patch && rec.kind === 'manual') rec.title = String(patch.title ?? '').trim().slice(0, 120) || rec.title;
  if ('minutes' in patch && rec.kind === 'manual') rec.durationSec = Math.max(0, Math.min(600, Math.round(Number(patch.minutes) || 0))) * 60 || null;
  if (rec.kind !== 'manual') {
    refreshMine(state, rec.videoId);
    if (rec.repeat === 'no') { if (!wasNo) { blockVideo(state, rec.videoId); removeFromLibrary(state, rec.videoId); } }
    else if (library) addToLibrary(state, rec.videoId);
  }
  return rec;
}

/** Put a removed entry back (the "Undo" after removing one), in its place. */
export function restoreSession(state, rec) {
  if (state.history.some((x) => x.id === rec.id)) return;
  state.history.push(rec);
  state.history.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  if (rec.videoId) refreshMine(state, rec.videoId);
}

export function blockVideo(state, id) { if (!state.blocked.includes(id)) state.blocked.push(id); }
export function unblockVideo(state, id) { state.blocked = state.blocked.filter((x) => x !== id); }

/** Never suggest anything from this video's channel again. Returns the entry, or null if the channel is unknown. */
export function blockChannel(state, video) {
  const key = channelKey(video);
  if (!key) return null;
  const entry = upsertChannel(state.blockedChannels, video, key);
  state.favoriteChannels = state.favoriteChannels.filter(notChannel(video)); // a blocked channel can't also be a favourite
  return entry;
}
/** The list's entry for this video's channel, added if missing (a name-only entry learns the channel id once it is known). */
function upsertChannel(list, video, key) {
  const is = (c) => channelMatcher([c])(video);
  let entry = list.find(is);
  if (!entry) { entry = { key, name: video.channel || key, ...(video.channelId ? { channelId: video.channelId } : {}) }; list.push(entry); }
  else if (video.channelId && !entry.channelId) entry.channelId = video.channelId;
  return entry;
}
/** keeps the list entries that are NOT this video's channel */
const notChannel = (video) => (entry) => !channelMatcher([entry])(video);
export function unblockChannel(state, key) { state.blockedChannels = state.blockedChannels.filter((c) => c.key !== key); }

/**
 * Mark this video's channel as a favourite: its videos rank higher whenever they fit the request.
 * Returns the entry, or null if the channel is unknown. Un-blocks the channel if it was blocked.
 */
export function favoriteChannel(state, video) {
  const key = channelKey(video);
  if (!key) return null;
  const entry = upsertChannel(state.favoriteChannels, video, key);
  state.blockedChannels = state.blockedChannels.filter(notChannel(video));
  return entry;
}
export function unfavoriteChannel(state, key) { state.favoriteChannels = state.favoriteChannels.filter((c) => c.key !== key); }
export const isFavoriteChannel = (state, video) => channelMatcher(state.favoriteChannels)(video);

export const MAX_TEACHER_MARKS = 500;
/**
 * Tell the app who teaches on this video's channel: 'female', 'male' or 'mixed' (both, or several teachers).
 * `null` takes the mark away again. It applies to the whole channel. Returns the entry, or null when there is none.
 */
export function markTeacher(state, video, voice) {
  const key = channelKey(video);
  if (!key) return null;
  state.teacherVoices = state.teacherVoices.filter(notChannel(video));
  if (!VOICES.includes(voice)) return null;
  if (state.teacherVoices.length >= MAX_TEACHER_MARKS) state.teacherVoices.shift();
  const entry = { key, name: video.channel || key, ...(video.channelId ? { channelId: video.channelId } : {}), voice };
  state.teacherVoices.push(entry);
  return entry;
}
export function unmarkTeacher(state, key) { state.teacherVoices = state.teacherVoices.filter((c) => c.key !== key); }
/** What you told the app about this video's teacher: 'female' | 'male' | 'mixed' | null. */
export const markedVoice = (state, video) => state.teacherVoices.find((c) => channelMatcher([c])(video))?.voice ?? null;

/** Why a video is hidden from suggestions: 'video', 'channel', or null. */
export function hiddenReason(state, video) {
  if (state.blocked.includes(video.id)) return 'video';
  return channelBlocker(state.blockedChannels)(video) ? 'channel' : null;
}
export function deleteSession(state, sessionId) {
  const gone = state.history.find((h) => h.id === sessionId);
  state.history = state.history.filter((h) => h.id !== sessionId);
  if (gone) refreshMine(state, gone.videoId);
}

/** What the embedded player tells us once it has actually loaded the video. */
export function applyPlayerInfo(state, id, info) {
  const v = state.videos[id];
  if (!v) return null;
  let changed = false;
  if (info.duration > 0 && Math.abs((v.durationSec ?? 0) - info.duration) > 5) { v.durationSec = Math.round(info.duration); changed = true; }
  if (v.durationApprox && info.duration > 0) { v.durationApprox = false; changed = true; }
  if (info.title && v.title !== info.title) { v.title = info.title; changed = true; }
  if (info.author && !v.channel) { v.channel = info.author; changed = true; }
  if (changed) { state.videos[id] = reanalyze(v); snapshot(state, id); }
  return changed ? state.videos[id] : null;
}

// ---------------------------------------------------------------- backup / restore

/** A portable backup: everything except the API key. */
export const exportData = (state) => JSON.stringify({ app: 'unfurl', exportedAt: new Date().toISOString(), ...splitState(state) }, null, 2);

/** Merge a backup into the current state: nothing is lost, sessions are added once. */
export function mergeImport(state, incoming) {
  let { profile, index } = incoming.profile ? incoming : fromLegacyV1(incoming); // current or version-1 backups
  const inc = loadState({ profile, index }).state;
  for (const [id, v] of Object.entries(inc.videos)) state.videos[id] = mergeVideo(state.videos[id], v);
  Object.assign(state.channels, inc.channels);
  for (const [id, l] of Object.entries(inc.library)) {
    const cur = state.library[id];
    state.library[id] = cur ? { ...l, ...cur, tags: [...new Set([...(cur.tags ?? []), ...(l.tags ?? [])])] } : l;
  }
  const have = new Set(state.history.map((h) => h.id));
  for (const h of inc.history) if (!have.has(h.id)) state.history.push(h);
  state.history.sort((a, b) => (a.at < b.at ? -1 : 1));
  state.blocked = [...new Set([...state.blocked, ...inc.blocked])];
  for (const c of inc.blockedChannels ?? []) if (!state.blockedChannels.some((x) => x.key === c.key)) state.blockedChannels.push(c);
  for (const c of inc.favoriteChannels ?? []) if (!state.favoriteChannels.some((x) => x.key === c.key)) state.favoriteChannels.push(c);
  for (const c of inc.teacherVoices ?? []) if (!state.teacherVoices.some((x) => x.key === c.key) && state.teacherVoices.length < MAX_TEACHER_MARKS) state.teacherVoices.push(c);
  for (const [k, v] of Object.entries(inc.teacherChannels ?? {})) if (!(k in state.teacherChannels) && Object.keys(state.teacherChannels).length < MAX_TEACHER_CHANNELS) state.teacherChannels[k] = v;
  for (const t of inc.myTeachers ?? []) if (!state.myTeachers.some((x) => x.name.toLowerCase() === t.name.toLowerCase()) && state.myTeachers.length < 200) state.myTeachers.push(t);
  // blocking wins over a favourite if the two copies disagree
  const isBlocked = channelMatcher(state.blockedChannels);
  state.favoriteChannels = state.favoriteChannels.filter((c) => !isBlocked({ channelId: c.channelId, channel: c.name }) && !state.blockedChannels.some((b) => b.key === c.key));
  for (const c of inc.collections) {
    const mine = state.collections.find((x) => x.id === c.id || x.name.toLowerCase() === c.name.toLowerCase());
    if (mine) mine.videoIds = [...new Set([...mine.videoIds, ...c.videoIds.filter((id) => id in state.library)])];
    else if (state.collections.length < MAX_COLLECTIONS) state.collections.push({ ...c, videoIds: c.videoIds.filter((id) => id in state.library) });
  }
  for (const [id, fix] of Object.entries(inc.styleFixes)) if (!(id in state.styleFixes)) state.styleFixes[id] = fix;
  for (const f of inc.following) followChannel(state, f);
  for (const x of inc.savedSearches) if (!state.savedSearches.some((y) => y.name.toLowerCase() === x.name.toLowerCase())) state.savedSearches.push(x);
  for (const [k, q] of Object.entries(inc.queryLog)) if (!state.queryLog[k] || (q.count ?? 0) > (state.queryLog[k].count ?? 0)) state.queryLog[k] = q;
  for (const [id, r] of Object.entries(inc.rejected ?? {})) if (!(id in state.rejected) && !(id in state.videos)) state.rejected[id] = r;
  trimRejected(state);
  ensureStubs(state);
  refreshAllMine(state);   // notes that came with the backup count too
  return state;
}
