// How much of YouTube a search needs, given the collection (js/searchplan.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { searchPlan, isStrongFit, FEW } from '../../js/searchplan.js';

const strongOne = () => ({ parts: { match: 0.8, fit: 1, quality: 0.6 } });
const weakOne = () => ({ parts: { match: 0.3, fit: 1, quality: 0.6 } });
const many = (n, make = strongOne) => Array.from({ length: n }, make);
const balanced = { strongFits: 4, commentVideos: 25, budget: 650 };
const thorough = { strongFits: 8, commentVideos: 40, budget: 1500 };

test('what counts as a strong fit: the muscles, the length and being liked, all three', () => {
  assert.ok(isStrongFit(strongOne()));
  assert.ok(!isStrongFit({ parts: { match: 0.64, fit: 1, quality: 0.6 } }) && !isStrongFit({ parts: { match: 0.8, fit: 0.5, quality: 0.6 } }) && !isStrongFit({ parts: { match: 0.8, fit: 1, quality: 0.3 } }));
});

test('a collection with plenty of strong fits is not searched for again: no YouTube units', () => {
  const p = searchPlan({ ranked: [...many(12), ...many(20, weakOne)], effort: balanced });
  assert.deepEqual([p.mode, p.strong, p.enough], ['skip', 12, 12]);
  assert.match(p.why, /already holds 12 strong fits/);
  assert.equal(searchPlan({ ranked: many(23), effort: thorough }).mode, 'light', 'thorough asks for more before it is satisfied');
  assert.equal(searchPlan({ ranked: many(24), effort: thorough }).mode, 'skip');
  assert.equal(searchPlan({ ranked: many(6), effort: { strongFits: 1, commentVideos: 12, budget: 250 } }).mode, 'skip', 'quick is satisfied with six');
});

test('a few strong fits get one light search to top up; hardly any get the full search', () => {
  const light = searchPlan({ ranked: many(FEW), effort: balanced });
  assert.equal(light.mode, 'light');
  assert.deepEqual(light.opts, { queries: 1, extraPages: 0, maxRounds: 1, commentVideos: 10, budget: 250, strongFits: 0 }, 'one search, no deeper pages, a few comments, a small budget');
  assert.equal(searchPlan({ ranked: many(11), effort: balanced }).mode, 'light');
  for (const n of [0, 1, FEW - 1]) assert.equal(searchPlan({ ranked: many(n), effort: balanced }).mode, 'full', `${n} strong fits`);
  assert.match(searchPlan({ ranked: [], effort: balanced }).why, /nothing that fits yet/);
  assert.match(searchPlan({ ranked: many(1), effort: balanced }).why, /only 1 strong fit\b/);
});

test('searching anyway, words nothing collected mentions, a missing key and turning the smart search off are all honoured', () => {
  const rich = many(40);
  assert.equal(searchPlan({ ranked: rich, effort: balanced, force: true }).mode, 'full', '"Search YouTube too"');
  assert.equal(searchPlan({ ranked: rich, effort: balanced, smart: false }).mode, 'full', 'the old always-search behaviour');
  assert.equal(searchPlan({ ranked: rich, effort: balanced, termsIgnored: true }).mode, 'full', 'a pose or teacher that is not in the collection needs a real search');
  const nokey = searchPlan({ ranked: rich, effort: balanced, hasKey: false });
  assert.deepEqual([nokey.mode, nokey.why], ['skip', 'no YouTube key']);
  assert.equal(searchPlan({ ranked: rich, effort: balanced, hasKey: false, force: true }).mode, 'skip', 'without a key even "search anyway" cannot');
});
