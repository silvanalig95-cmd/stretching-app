// A score from 0 to 100 for every video: is it really a routine of a kind you want (yoga, stretching, Pilates, mobility ...), and is it good?
//   relevance  how sure the analysis is that it is that kind of routine (not a workout, a vlog, music, a recipe ...)
//   quality    likes against views, how many people watched, what viewers say, how far the teacher is trusted
//   score      100 x relevance x (0.25 + 0.75 x quality), plus a little for a favourite or well-known teacher or a hidden gem
// So a clear yoga video of middling quality lands around the middle, a loved one from a favourite teacher near the top, a poor one low,
// and anything that is not that kind of routine at all near zero, whatever its views. Pure functions: no DOM, no network, no state.

import { qualityScore, isHiddenGem, likeRatioScore } from './analyze.js';
import { STYLE_LIST } from './style.js';

/** What can count as "a routine I want", by discipline (the kinds the app tells apart). */
export const ROUTINE_KINDS = [
  { id: 'yoga', label: 'Yoga' },
  { id: 'stretch', label: 'Stretching & flexibility' },
  { id: 'pilates', label: 'Pilates' },
  { id: 'mobility', label: 'Mobility' },
  { id: 'rolling', label: 'Foam rolling & self-massage' },
  { id: 'rehab', label: 'Rehab & physio exercises' },
  { id: 'taichi', label: 'Tai chi & qigong' },
  { id: 'meditation', label: 'Meditation & breathwork' },
  { id: 'barre', label: 'Barre' },
  { id: 'strength', label: 'Strength & workouts' },
];
export const DEFAULT_KINDS = ['yoga', 'stretch', 'pilates', 'mobility', 'rolling', 'rehab'];

/** How picky: the lowest score a video may have to be added and shown. */
export const SCORE_LEVELS = [
  { id: 'strict', label: 'Strict', min: 65, blurb: 'only clearly good routines' },
  { id: 'balanced', label: 'Balanced', min: 50, blurb: 'good and decent routines' },
  { id: 'open', label: 'Open', min: 35, blurb: 'also so-so ones' },
  { id: 'off', label: 'Off', min: 0, blurb: 'everything usable' },
];
export const DEFAULT_MIN_SCORE = 50;
export const DEFAULT_PREFER_MIN = 20;   // minutes: shorter than this is rarely what you want (0 = no preference)
export const SHORT_BAR = 8;             // a video shorter than that has to score this many points more to be kept
export const levelFor = (min) => SCORE_LEVELS.find((l) => l.min === min) ?? null;

export const REJECT_DAYS = 21;   // a turned-away video is looked at again after this long (views and likes will have grown)
/** Was this video turned away recently and is it still below what you ask for? ([score, day number], the lowest score you accept, today's day number) */
export const rejectedRecently = (entry, min, day) => !!entry && entry[0] < min && day - entry[1] < REJECT_DAYS;

const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/** How much a video's length counts against it: 1 at or above the length you prefer, down to 0.7 for a very short one. */
export function lengthFactor(sec, preferMin = DEFAULT_PREFER_MIN) {
  if (!preferMin || sec == null) return 1;
  return clamp(0.7 + 0.3 * (sec / 60 / preferMin), 0.7, 1);
}
/** Is this video shorter than the length you prefer? */
export const isShort = (video, preferMin = DEFAULT_PREFER_MIN) => !!preferMin && video.durationSec != null && video.durationSec < preferMin * 60;
const DISCIPLINE_OF = Object.fromEntries(STYLE_LIST.map((s) => [s.id, s.discipline]));
const KIND_LABEL = Object.fromEntries(ROUTINE_KINDS.map((k) => [k.id, k.label]));

// Things that are about the topic but are not a routine to follow: music, vlogs, recipes, reactions ...
const NOT_A_ROUTINE = /\b(?:music|lofi|lo-fi|ambient|playlist|podcast|interview|vlog|haul|unboxing|reaction|reacts|react to|recipe|cooking|gameplay|let'?s play|review|asmr|lyrics|trailer|documentary|news|q&a|storytime|what i eat|day in (?:my|the) life|get ready with me|grwm)\b/i;

/**
 * How sure is it that this is a routine of a wanted kind?
 * @param {object} video   with its analysed profile
 * @param {string[]} [wanted]  discipline ids that count (ROUTINE_KINDS)
 * @returns {{value:number, kind:string|null, other:string|null, why:string[]}}
 */
export function relevance(video, wanted = DEFAULT_KINDS) {
  const p = video.profile;
  const out = { value: 0, kind: null, other: null, why: [] };
  if (!p) { out.why.push('not read yet'); return out; }
  const want = new Set(wanted);
  const by = {};   // discipline -> strongest style score
  for (const [style, score] of Object.entries(p.styles ?? {})) { const d = DISCIPLINE_OF[style]; if (d) by[d] = Math.max(by[d] ?? 0, score); }
  let w = 0, o = 0;
  for (const [d, s] of Object.entries(by)) {
    if (want.has(d)) { if (s > w) { w = s; out.kind = d; } } else if (s > o) { o = s; out.other = d; }
  }
  const area = Math.max(0, ...Object.entries(p.areas ?? {}).filter(([a]) => a !== 'full_body').map(([, s]) => s));
  const corroboration = clamp(area / 0.6 + (p.poses?.length ?? 0) / 4);   // muscles and poses named point the same way
  // The style words alone ("stretch", "release") are only hints; with a muscle area named as well ("Neck & Shoulder Stretch") they are a routine.
  let value = clamp(w + 0.3 * corroboration * Math.min(1, w / 0.4));
  // A hint with nothing pointing the other way is still most likely a routine ("Full Body Morning Stretch"), just less certain.
  if (w >= 0.4 && o < 0.25) value = Math.max(value, 0.55 + 0.45 * w);
  if (o > w + 0.15) { value *= 0.45; out.why.push(`looks more like ${KIND_LABEL[out.other]?.toLowerCase() ?? out.other} than what you want`); }
  else if (o > w) value *= 0.8;
  if (NOT_A_ROUTINE.test(`${video.title ?? ''} ${video.channel ?? ''}`)) { value *= 0.3; out.why.push('the title says it is not a routine to follow (music, vlog, reaction ...)'); }
  // Gemini watched it: that is better evidence than the words around the video, in either direction.
  const ai = video.ai;
  if (ai && ai.v === 1) {
    const aiKind = DISCIPLINE_OF[ai.kind?.id];
    if (ai.isRoutine === false) { value *= 0.1; out.why.push('Gemini watched it: not a follow-along routine'); }
    else if (ai.isRoutine === true && aiKind && ai.kind.confidence >= 0.5) {
      if (want.has(aiKind)) { if (value < 0.85) { value = 0.85; out.kind = aiKind; } out.why.push(`Gemini watched it: ${KIND_LABEL[aiKind]?.toLowerCase() ?? aiKind} routine`); }
      else { value = Math.min(value, 0.25); out.other = aiKind; out.why.push(`Gemini watched it: ${KIND_LABEL[aiKind]?.toLowerCase() ?? aiKind}, not a kind you want`); }
    }
  }
  out.value = value;
  if (out.kind && value >= 0.5) out.why.unshift(`${KIND_LABEL[out.kind]} routine`);
  else if (!out.why.length) out.why.push(w ? 'only weak hints of a routine you want' : 'no sign of a routine you want');
  return out;
}

/**
 * The score of one video.
 * @param {object} video
 * @param {{wanted?:string[], trust?:number, favorite?:boolean, known?:boolean}} [o]
 *   preferMin: the shortest length you usually want (minutes); shorter videos score a little less.
 *   trust: how far the teacher is trusted (0..1; your own ratings and your trusted list feed it); favorite: a channel you starred; known: a teacher from the app's list
 * @returns {{score:number, relevance:number, quality:number, kind:string|null, why:string[]}}
 */
export function scoreVideo(video, { wanted = DEFAULT_KINDS, trust = 0.5, favorite = false, known = false, preferMin = DEFAULT_PREFER_MIN } = {}) {
  const rel = relevance(video, wanted);
  let quality = clamp(qualityScore(video, { teacherTrust: favorite ? Math.max(trust, 0.9) : trust }));
  const why = [...rel.why];
  const clarity = video.ai?.v === 1 ? video.ai.teaching?.clarity : null;
  if (clarity != null) { quality = clamp(0.75 * quality + 0.25 * clarity); if (clarity >= 0.75) why.push('Gemini: the teacher explains clearly'); else if (clarity <= 0.35) why.push('Gemini: little guidance from the teacher'); }
  // Many people watched it and hardly any liked it: its views must not make up for that.
  if ((video.views ?? 0) >= 5000 && video.likes != null && likeRatioScore(video) < 0.15) { quality *= 0.7; why.push('many views but few likes'); }
  const len = lengthFactor(video.durationSec, preferMin);
  if (len < 1 && rel.value >= 0.4) why.push(`short for you (${Math.round(video.durationSec / 60)} min; you usually want ${preferMin} or more)`);
  let score = 100 * rel.value * (0.25 + 0.75 * quality) * len;
  const bonus = [];
  if (favorite) bonus.push(['★ a favourite teacher', 10]);
  else if (trust >= 0.7) bonus.push(['a teacher you trust', 6]);
  else if (known) bonus.push(['a teacher from the app’s list', 5]);
  if (isHiddenGem(video)) bonus.push(['a hidden gem: well liked by the few who found it', 8]);
  if (rel.value >= 0.4) for (const [text, pts] of bonus) { score += pts * rel.value; why.push(text); }   // a bonus never rescues something that is not a routine
  const views = video.views ?? 0;
  if (views >= 1000) why.push(`${views >= 1e6 ? `${(views / 1e6).toFixed(1)}M` : views >= 1e3 ? `${Math.round(views / 1e3)}K` : views} views${video.likes != null && views >= 200 ? `, ${(100 * video.likes / views).toFixed(1)}% likes` : ''}`);
  else why.push('few views so far');
  if (video.evidence?.n >= 5) why.push(`${video.evidence.n} comments read${video.evidence.sentiment > 0.25 ? ', mostly warm' : video.evidence.sentiment < -0.1 ? ', mixed' : ''}`);
  return { score: Math.round(clamp(score, 0, 100)), relevance: rel.value, quality, kind: rel.kind, why };
}
