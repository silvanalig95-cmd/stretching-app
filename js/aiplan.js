// What to ask Gemini about, and how much of its day to use. Gemini's allowance is not YouTube's: it counts requests, and (for watching
// a video) the minutes of video, not quota units. Google's free tier covers about eight hours of YouTube video a day, so the budget for
// watching is kept in minutes and the best videos go first. Pure functions: no DOM, no network.

export const DEFAULT_WATCH_MINUTES = 420;   // seven of the eight free hours: an hour is kept back for what you ask for by hand
const MAX_WATCH_SEC = 90 * 60;              // a video longer than this is not worth the allowance (and may not be watched in full)

/** Today's Gemini use for this person: {day, calls, watchSec}. A new day (Pacific, like Google's) starts at zero. */
export function aiUseToday(state, day) {
  const u = state.aiUse;
  return u && u.day === day ? { day, calls: u.calls ?? 0, watchSec: u.watchSec ?? 0 } : { day, calls: 0, watchSec: 0 };
}
/** Write down what one Gemini request used. */
export function spendAi(state, { calls = 1, watchSec = 0 } = {}, day) {
  const u = aiUseToday(state, day);
  state.aiUse = { day, calls: u.calls + calls, watchSec: u.watchSec + Math.max(0, Math.round(watchSec)) };
}

const hasChapters = (v) => (v.profile?.chapters?.length ?? 0) >= 3;

/**
 * Which videos Gemini should watch next, best first, as many as fit in the minutes and requests that are left.
 * Your own library comes first; after it the discovered videos that score well (`minDiscoveredScore`): "especially the higher quality ones".
 * Within each group, the length you prefer (or longer) comes first, then videos with no chapter list (a timeline is the most it can add), then the highest score.
 * @param {{videos:object, library:object, blocked?:string[]}} state
 * @param {{scoreOf:(v:object)=>number, maxSec:number, maxCount:number, minDiscoveredScore?:number}} o
 * @returns {{ids:string[], seconds:number}}
 */
export function planWatch(state, { scoreOf, maxSec, maxCount, minDiscoveredScore = 65, preferSec = 0 }) {
  const blocked = new Set(state.blocked ?? []);
  const eligible = Object.values(state.videos).filter((v) => !v.ai && !v.broken && v.embeddable !== false && !blocked.has(v.id) && (v.durationSec ?? 0) > 0 && v.durationSec <= MAX_WATCH_SEC && v.profile);
  const isLong = (v) => (preferSec && v.durationSec >= preferSec ? 1 : 0);   // the length you prefer or longer first: that is where Gemini's reading is worth most
  const rows = eligible.map((v) => ({ v, mine: v.id in state.library, score: scoreOf(v) }))
    .filter((r) => r.mine || (r.score >= minDiscoveredScore && r.v.source !== 'suggestion'))
    .sort((a, b) => (b.mine - a.mine) || (isLong(b.v) - isLong(a.v)) || (hasChapters(a.v) - hasChapters(b.v)) || (b.score - a.score) || a.v.id.localeCompare(b.v.id));
  const ids = [];
  let seconds = 0;
  for (const { v } of rows) {
    if (ids.length >= maxCount) break;
    if (seconds + v.durationSec > maxSec) continue;   // too long for what is left: a shorter one further down may still fit
    ids.push(v.id); seconds += v.durationSec;
  }
  return { ids, seconds };
}

/** Which videos Gemini should read the text of (cheap, no timeline): the same order, any video that has something to read. */
export function planRead(state, { scoreOf, maxCount, minDiscoveredScore = 65 }) {
  const blocked = new Set(state.blocked ?? []);
  const rows = Object.values(state.videos).filter((v) => !v.ai && !v.broken && v.embeddable !== false && !blocked.has(v.id) && v.profile && !!(v.comments?.length || v.transcript || v.description))
    .map((v) => ({ v, mine: v.id in state.library, score: scoreOf(v) }))
    .filter((r) => r.mine || (r.score >= minDiscoveredScore && r.v.source !== 'suggestion'))
    .sort((a, b) => (b.mine - a.mine) || (b.score - a.score) || a.v.id.localeCompare(b.v.id));
  return rows.slice(0, maxCount).map((r) => r.v.id);
}
