// What Gemini is asked about, in what order, and within what budget (js/aiplan.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { aiUseToday, spendAi, planWatch, planRead, DEFAULT_WATCH_MINUTES } from '../../js/aiplan.js';

const v = (id, o = {}) => ({ id, durationSec: 600, profile: { chapters: [] }, source: 'search', embeddable: true, description: 'a stretch', ...o });
const state = (videos, library = []) => ({ videos: Object.fromEntries(videos.map((x) => [x.id, x])), library: Object.fromEntries(library.map((id) => [id, {}])), blocked: [] });
const score = (table) => (x) => table[x.id] ?? 0;

test('the day’s use is counted per day and starts again at zero', () => {
  const s = {};
  assert.deepEqual(aiUseToday(s, '2026-12-08'), { day: '2026-12-08', calls: 0, watchSec: 0 });
  spendAi(s, { calls: 1, watchSec: 600 }, '2026-12-08'); spendAi(s, { calls: 2, watchSec: 100.4 }, '2026-12-08');
  assert.deepEqual(aiUseToday(s, '2026-12-08'), { day: '2026-12-08', calls: 3, watchSec: 700 });
  assert.deepEqual(aiUseToday(s, '2026-12-09'), { day: '2026-12-09', calls: 0, watchSec: 0 }, 'tomorrow is a new day');
  spendAi(s, { calls: 1 }, '2026-12-09'); assert.equal(s.aiUse.day, '2026-12-09');
  assert.equal(DEFAULT_WATCH_MINUTES, 420);
});

test('what to watch: your library first, then the best-scoring discovered videos; no-chapter videos before the rest; as many as fit', () => {
  const st = state([
    v('LIB_CHAP'.padEnd(11, '0'), { profile: { chapters: [1, 2, 3] } }), v('LIB_PLAIN'.padEnd(11, '0')), v('LIB_PLAIN2'.padEnd(10, '0') + '1', { durationSec: 1200 }),
    v('DISC_HI'.padEnd(11, '0')), v('DISC_MID'.padEnd(11, '0')), v('DISC_LO'.padEnd(11, '0')), v('STARTER'.padEnd(11, '0'), { source: 'suggestion' }),
  ], ['LIB_CHAP'.padEnd(11, '0'), 'LIB_PLAIN'.padEnd(11, '0'), 'LIB_PLAIN2'.padEnd(10, '0') + '1']);
  const sc = score({ ['DISC_HI'.padEnd(11, '0')]: 90, ['DISC_MID'.padEnd(11, '0')]: 70, ['DISC_LO'.padEnd(11, '0')]: 55, ['STARTER'.padEnd(11, '0')]: 95, ['LIB_PLAIN'.padEnd(11, '0')]: 40, ['LIB_PLAIN2'.padEnd(10, '0') + '1']: 80 });
  const all = planWatch(st, { scoreOf: sc, maxSec: 99999, maxCount: 99 });
  assert.deepEqual(all.ids, ['LIB_PLAIN2'.padEnd(10, '0') + '1', 'LIB_PLAIN'.padEnd(11, '0'), 'LIB_CHAP'.padEnd(11, '0'), 'DISC_HI'.padEnd(11, '0'), 'DISC_MID'.padEnd(11, '0')],
    'library first (no chapters before chapters, then by score); then discovered at 65 or more, best first; a low score or a starter video never');
  assert.equal(all.seconds, 600 * 4 + 1200);
  const tight = planWatch(st, { scoreOf: sc, maxSec: 1500, maxCount: 99 });
  assert.deepEqual(tight.ids, ['LIB_PLAIN2'.padEnd(10, '0') + '1'], 'the 20-minute video fits; nothing else does in the 5 minutes that are left');
  assert.equal(planWatch(st, { scoreOf: sc, maxSec: 99999, maxCount: 2 }).ids.length, 2, 'a limit on how many requests');
  assert.deepEqual(planWatch(st, { scoreOf: sc, maxSec: 0, maxCount: 99 }).ids, [], 'no minutes left: nothing');
});

test('read and unreadable videos, blocked ones and over-long ones are left out; a short video may fit after a long one that does not', () => {
  const st = state([v('READ0000000', { ai: { v: 1 } }), v('BROKEN00000', { broken: true }), v('LONG0000000', { durationSec: 3 * 3600 }), v('NODUR000000', { durationSec: 0 }), v('BLOCKED0000', {}), v('OKAY0000000'), v('BIGONE00000', { durationSec: 3000 }), v('SMALL000000', { durationSec: 300 })],
    ['READ0000000', 'BROKEN00000', 'LONG0000000', 'NODUR000000', 'BLOCKED0000', 'OKAY0000000', 'BIGONE00000', 'SMALL000000']);
  st.blocked = ['BLOCKED0000'];
  const r = planWatch(st, { scoreOf: score({ BIGONE00000: 99, OKAY0000000: 50, SMALL000000: 10 }), maxSec: 1000, maxCount: 99 });
  assert.deepEqual([...r.ids].sort(), ['OKAY0000000', 'SMALL000000'], 'by score, the 50-minute one does not fit, the two shorter ones do');
  assert.ok(!r.ids.includes('BIGONE00000') && r.ids.includes('OKAY0000000') && r.ids.includes('SMALL000000'), 'the long one does not fit, the shorter ones further down do');
  for (const bad of ['READ0000000', 'BROKEN00000', 'LONG0000000', 'NODUR000000', 'BLOCKED0000']) assert.ok(!r.ids.includes(bad), bad);
});

test('what to read: anything with text, library first then the best discovered, within a count', () => {
  const st = state([v('NOTEXT00000', { description: '' }), v('LIB00000001'), v('DISC0000001'), v('DISC0000002'), v('LOW00000001')], ['LIB00000001', 'NOTEXT00000']);
  const ids = planRead(st, { scoreOf: score({ DISC0000001: 80, DISC0000002: 90, LOW00000001: 20, LIB00000001: 10 }), maxCount: 9 });
  assert.deepEqual(ids, ['LIB00000001', 'DISC0000002', 'DISC0000001']);
  assert.deepEqual(planRead(st, { scoreOf: score({}), maxCount: 1 }), ['LIB00000001']);
});
