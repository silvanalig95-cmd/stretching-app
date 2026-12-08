// Settings → Quality filter: every video gets a score from 0 to 100 (is it really a routine of a kind you want, and is it good?), and only
// videos at or above your minimum are stored and shown. Searches, teacher imports, followed uploads and the nightly sweep all go through it,
// so the library cannot slowly fill with workouts, vlogs and music; channels you block are never added again. See js/score.js.

import { h, fill } from '../dom.js';
import { ctx } from '../ctx.js';
import { scoring } from '../model.js';
import { MAX_VIDEOS, tidyIndex } from '../state.js';
import { ROUTINE_KINDS, SCORE_LEVELS, levelFor, DEFAULT_KINDS } from '../score.js';
import { toast } from '../modal.js';

const mb = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

export function qualityPanel() {
  const el = h('section', { class: 'panel', id: 'quality-panel' });
  const { state, store } = ctx;

  function draw() {
    const prefs = state.prefs;
    const min = prefs.minScore ?? 50;
    const wanted = new Set(prefs.wantedKinds?.length ? prefs.wantedKinds : DEFAULT_KINDS);
    const sc = scoring(state);
    const found = Object.entries(state.videos).filter(([id, v]) => !sc.exempt({ ...v, id }));
    const low = found.filter(([id, v]) => sc.verdict({ ...v, id }).reason === 'score');
    const blocked = found.filter(([id, v]) => ['channel', 'hidden'].includes(sc.verdict({ ...v, id }).reason));
    const removable = [...low, ...blocked];
    const bytes = (list) => list.reduce((a, [, v]) => a + JSON.stringify(v).length, 0);
    const total = Object.keys(state.videos).length;
    const level = levelFor(min);
    const set = (patch) => { Object.assign(prefs, patch); store.save(); draw(); };

    fill(el,
      h('h2', null, 'Quality filter'),
      h('p', null, 'Every video gets a score from 0 to 100: how sure Olympus is that it really is a routine of a kind you want (not a workout, a vlog, music or a recipe), and how good it is (likes against views, how many people watched, what viewers say, how far you trust the teacher). Searches, teacher imports, followed uploads and the nightly sweep only keep videos at or above your minimum. The rest is not stored, so the app can’t fill up with clutter, and is not shown. Videos you add or play yourself are never filtered, and a channel you block is never added again.'),
      h('label', { class: 'field' }, h('span', null, `Minimum score: ${min}${level ? ` · ${level.label}: ${level.blurb}` : ''}`),
        h('input', { type: 'range', id: 'q-min', min: 0, max: 90, step: 5, value: min, 'aria-label': 'Minimum score', oninput: (e) => { e.target.parentElement.firstChild.textContent = `Minimum score: ${e.target.value}${levelFor(Number(e.target.value)) ? ` · ${levelFor(Number(e.target.value)).label}: ${levelFor(Number(e.target.value)).blurb}` : ''}`; }, onchange: (e) => set({ minScore: Number(e.target.value) }) })),
      h('div', { class: 'chips', role: 'group', 'aria-label': 'Preset levels' }, SCORE_LEVELS.map((l) => h('button', { type: 'button', class: `chip${min === l.min ? ' on' : ''}`, 'data-level': l.id, 'aria-pressed': min === l.min, onclick: () => set({ minScore: l.min }) }, `${l.label} (${l.min})`))),
      h('fieldset', { class: 'kinds' }, h('legend', null, 'What counts as a routine for me'),
        ROUTINE_KINDS.map((k) => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: `q-kind-${k.id}`, checked: wanted.has(k.id), onchange: (e) => { const next = new Set(wanted); if (e.target.checked) next.add(k.id); else next.delete(k.id); if (!next.size) { toast('At least one kind has to count.', 'info'); draw(); return; } set({ wantedKinds: [...next] }); } }), ` ${k.label}`))),
      h('label', { class: 'field inline-field', id: 'q-prefer' }, h('span', null, 'Shortest video I usually want'),
        h('input', { type: 'number', id: 'prefer-min', min: 0, max: 60, step: 5, value: prefs.preferMin ?? 20, 'aria-label': 'Shortest length in minutes', onchange: (e) => set({ preferMin: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) }) }),
        h('span', { class: 'hint' }, 'minutes (0 = no preference). Shorter videos are never left out, but they rank lower, need a higher score to be kept, and the nightly sweep and Gemini look at them only after the longer ones.')),
      h('p', { class: 'hint', id: 'q-status' }, `${total.toLocaleString()} videos are stored (about ${mb(JSON.stringify(state.videos).length)}; the app keeps at most ${MAX_VIDEOS.toLocaleString()}, dropping the lowest-scoring ones that aren’t yours first). `,
        low.length ? `${low.length} of them score below ${min} and are hidden.` : 'None of them scores below your minimum.', blocked.length ? ` ${blocked.length} are from channels or videos you hid.` : '',
        ` ${Object.keys(state.rejected ?? {}).length.toLocaleString()} turned-away videos are remembered by id only, so they aren’t looked at again.`),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', type: 'button', id: 'q-tidy', disabled: !removable.length, onclick: () => {
          const r = tidyIndex(state); store.save();
          toast(`Removed ${r.removed} video${r.removed === 1 ? '' : 's'} (${r.lowScore} below your minimum, ${r.blocked} from blocked channels or hidden), freeing about ${mb(bytes(removable))}. Your library, what you did and what you added by hand are untouched.`, 'success', 8000);
          draw();
        } }, removable.length ? `Remove ${removable.length} hidden video${removable.length === 1 ? '' : 's'} from storage (about ${mb(bytes(removable))})` : 'Nothing to remove')));
  }
  draw();
  return el;
}
