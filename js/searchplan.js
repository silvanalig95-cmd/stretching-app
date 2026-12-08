// How much of YouTube a search needs, given what has already been collected. The nightly sweep fills the collection over days and weeks,
// so a search starts from it: when it already holds plenty of strong fits for what was asked for, YouTube is not asked at all (no units
// spent); when it holds a few, one light search tops it up; only when it holds hardly anything is the full search run.
// Pure functions: no DOM, no network.

/** Is this ranked candidate a strong fit for the request? (the muscles it works, the length, and how well it is liked) */
export const isStrongFit = (r) => r.parts.match >= 0.65 && r.parts.fit >= 0.99 && r.parts.quality >= 0.45;

export const FEW = 3;   // fewer strong fits than this in the collection: search properly

/**
 * @param {{ranked:object[], effort:{strongFits:number, commentVideos:number, budget:number}, termsIgnored?:boolean, force?:boolean, hasKey?:boolean, smart?:boolean}} o
 *   ranked: the collection ranked for this request; effort: the chosen thoroughness; termsIgnored: words were typed that nothing collected mentions;
 *   force: the person asked to search YouTube anyway; smart: false = always search (the old behaviour)
 * @returns {{mode:'skip'|'light'|'full', strong:number, enough:number, opts:object|null, why:string}}
 */
export function searchPlan({ ranked, effort, termsIgnored = false, force = false, hasKey = true, smart = true }) {
  const strong = ranked.filter(isStrongFit).length;
  const enough = Math.max(6, (effort.strongFits || 1) * 3);
  if (!hasKey) return { mode: 'skip', strong, enough, opts: null, why: 'no YouTube key' };
  if (force || !smart) return { mode: 'full', strong, enough, opts: null, why: force ? 'you asked to search YouTube too' : 'smart search is off' };
  if (termsIgnored) return { mode: 'full', strong, enough, opts: null, why: 'nothing collected mentions what you typed' };
  if (strong >= enough) return { mode: 'skip', strong, enough, opts: null, why: `your collection already holds ${strong} strong fits` };
  if (strong >= FEW) return {
    mode: 'light', strong, enough, why: `your collection holds ${strong} strong fits, so one light search tops it up`,
    opts: { queries: 1, extraPages: 0, maxRounds: 1, commentVideos: Math.min(effort.commentVideos ?? 10, 10), budget: Math.min(effort.budget ?? 250, 250), strongFits: 0 },
  };
  return { mode: 'full', strong, enough, opts: null, why: strong ? `your collection holds only ${strong} strong fit${strong === 1 ? '' : 's'}` : 'your collection holds nothing that fits yet' };
}
