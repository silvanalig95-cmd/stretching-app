// What gets into the index: channel imports, followed teachers' uploads and searches only keep videos that pass the quality filter (a good
// routine of a kind you want), never anything from a blocked channel, and remember what they turned away; things you pick yourself are
// never judged; the index forgets its lowest-scoring videos first; and the display filter hides what would not have been admitted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { YouTubeClient, importSource, refreshFollowed, discover } from '../../js/youtube.js';
import {
  freshState, emptyState, importRecords, applyDiscovery, addToLibrary, followChannel, blockChannel, blockVideo, favoriteChannel, trimIndex, tidyIndex, purgeChannelVideos,
  rememberRejected, isRejected, MAX_REJECTED, splitState, loadState, mergeImport,
} from '../../js/state.js';
import { rankCandidates, buildModel, scoring } from '../../js/model.js';
import { analyzeVideoText } from '../../js/analyze.js';
import { fakeFetch, fault, VIDEOS, chId } from '../helpers/fake-youtube.js';
import { mulberry32 } from '../../js/model.js';

const reset = () => { fault.quota = false; fault.commentsOff = new Set(); fault.calls.length = 0; fault.pageSize = 5; };
const BIG = 'Big Channel Yoga';
const bigVids = VIDEOS.filter((v) => v.channel === BIG);

/** The fake YouTube, with some of the videos it returns made into something else (a workout, a vlog, a barely-watched upload). */
const disguise = (changes) => async (url, ...rest) => {
  const res = await fakeFetch(url, ...rest);
  if (!/\/videos\?/.test(String(url))) return res;
  const body = await res.json();
  for (const it of body.items ?? []) {
    const c = changes[it.id];
    if (!c) continue;
    if (c.title) it.snippet.title = c.title;
    if (c.desc !== undefined) it.snippet.description = c.desc;
    if (c.stats) it.statistics = { ...it.statistics, ...c.stats };
  }
  return { ok: res.ok, status: res.status, json: async () => body };
};
const client = (fetchFn = fakeFetch) => new YouTubeClient({ key: 'k', base: 'http://fake.local/youtube/v3', fetchFn });

const ids = bigVids.slice(0, 6).map((v) => v.id);
const [hiit, vlog, music, obscure, good1, good2] = ids;
const CHANGES = {
  [hiit]: { title: '30 Min Full Body HIIT Workout - No Equipment', desc: 'burn calories cardio hiit', stats: { viewCount: '2000000', likeCount: '60000' } },
  [vlog]: { title: 'My Morning Routine Vlog (productive day)', desc: 'come with me', stats: { viewCount: '300000', likeCount: '12000' } },
  [music]: { title: 'Relaxing Sleep Music for Deep Rest', desc: 'sleep music', stats: { viewCount: '900000', likeCount: '30000' } },
  [obscure]: { title: 'Quick yoga stretch', desc: 'yoga stretch', stats: { viewCount: '600', likeCount: '6' } },
  [good1]: { title: '20 Min Yin Yoga for Hips | Deep Release', desc: 'a slow yin practice with long holds. pigeon pose, dragon', stats: { viewCount: '120000', likeCount: '4200' } },
  [good2]: { title: 'Morning Yoga Flow - 15 Minute Vinyasa', desc: 'wake up your body', stats: { viewCount: '800000', likeCount: '26000' } },
};

test('a channel import keeps the routines and turns away workouts, vlogs, music and barely-watched uploads, and says what it turned away', async () => {
  reset();
  const state = freshState();
  const res = await importSource({ client: client(disguise(CHANGES)), input: chId(BIG), state });
  const kept = new Set(res.records.map((r) => r.id));
  assert.ok(kept.has(good1) && kept.has(good2), 'good routines are kept');
  for (const id of [hiit, vlog, music, obscure]) assert.ok(!kept.has(id), `${CHANGES[id].title} is turned away`);
  assert.ok(res.filtered >= 4);
  assert.deepEqual(Object.keys(res.rejected).sort().filter((id) => ids.includes(id)), [hiit, music, obscure, vlog].sort(), 'what was turned away for its score is remembered with the score');
  assert.ok(res.rejected[hiit] < 35 && res.rejected[obscure] < 50, JSON.stringify(res.rejected));   // (a channel with "yoga" in its name lifts even its workouts a little, not past the line)
  importRecords(state, res.records, { rejected: res.rejected });
  assert.ok(!state.videos[hiit] && state.rejected[hiit]?.[0] < 35, 'not stored, but not forgotten');
  assert.ok(isRejected(state, hiit) && !isRejected(state, good1));
  assert.ok(!isRejected(state, obscure, 20), 'asking for less lets it back in');
});

test('what you pick yourself is never judged: a playlist or a pasted link keeps everything', async () => {
  reset();
  const state = freshState();
  const one = await importSource({ client: client(disguise(CHANGES)), input: hiit, state });
  assert.equal(one.records.length, 1, 'a video you pasted is taken as it is');
  assert.equal(one.filtered ?? 0, 0);
  state.prefs.minScore = 100;   // even the strictest filter does not touch a library video
  addToLibrary(state, hiit); state.videos[hiit] = one.records[0];
  assert.ok(scoring(state).verdict(state.videos[hiit]).ok);
});

test('videos from a blocked channel are never admitted, and neither are videos you hid; a favourite teacher is let in more easily', async () => {
  reset();
  const state = freshState();
  blockChannel(state, { channel: BIG, channelId: chId(BIG) });
  const res = await importSource({ client: client(disguise(CHANGES)), input: chId(BIG), state });
  assert.equal(res.records.length, 0, 'nothing from a blocked channel');
  assert.deepEqual(res.rejected, {}, 'and it is not "turned away for its score": that would hide the reason');
  const state2 = freshState();
  blockVideo(state2, good1);
  const r2 = await importSource({ client: client(disguise(CHANGES)), input: chId(BIG), state: state2 });
  assert.ok(!r2.records.some((r) => r.id === good1) && r2.records.some((r) => r.id === good2), 'a hidden video stays hidden, its neighbours do not');
  const quiet = { [obscure]: { title: 'Quick yoga stretch', desc: 'yoga stretch', stats: { viewCount: '600', likeCount: '6' } } };
  const plainState = freshState(); plainState.prefs.preferMin = 0;   // (these two are about favourites, not about length)
  const plain = await importSource({ client: client(disguise(quiet)), input: chId(BIG), state: plainState });
  const state3 = freshState(); state3.prefs.preferMin = 0; favoriteChannel(state3, { channel: BIG, channelId: chId(BIG) });
  const fav = await importSource({ client: client(disguise(quiet)), input: chId(BIG), state: state3 });
  assert.ok(!plain.records.some((r) => r.id === obscure) && fav.records.some((r) => r.id === obscure), 'a brand-new upload from a favourite teacher is let in');
});

test('followed teachers’ new uploads go through the same filter', async () => {
  reset();
  const state = freshState();
  followChannel(state, { channelId: chId(BIG), name: BIG });
  const res = await refreshFollowed({ client: client(disguise(CHANGES)), state, perChannel: 30 });
  assert.ok(res.records.some((r) => r.id === good1));
  assert.ok(!res.records.some((r) => [hiit, vlog, music].includes(r.id)));
  assert.ok(res.filtered >= 3 && res.rejected[hiit] != null);
});

test('a search keeps the routines, skips blocked channels before even looking them up, and does not look at the same rejects again', async () => {
  reset();
  const state = freshState();
  const filters = { areas: [{ id: 'hip_flexors', mode: 'tight' }], minMin: 3, maxMin: 60, styles: [], hints: [], terms: [], source: 'all', voice: '' };
  const run = (st) => discover({ client: client(disguise(Object.fromEntries(VIDEOS.slice(0, 40).map((v) => [v.id, { title: `${v.id}: 30 Min HIIT Workout`, desc: 'burn calories cardio hiit', stats: { viewCount: '900000', likeCount: '30000' } }])))), filters, state: st, rng: mulberry32(7), opts: { queries: 2, commentVideos: 0, extraPages: 1, maxRounds: 1, budget: 800 } });
  const first = await run(state);
  assert.ok(first.report.filtered > 0, 'workouts that came up in the search were turned away');
  assert.ok(first.records.every((r) => !r.title.includes('HIIT')), 'and none of them is in the result');
  assert.ok(Object.keys(first.rejected).length > 0 && Object.values(first.rejected).every((s) => s < 35));
  applyDiscovery(state, first);
  const idsAfter = new Set(first.records.map((r) => r.id));
  assert.ok(Object.keys(first.rejected).every((id) => state.rejected[id] && !state.videos[id] && !idsAfter.has(id)));
  // again: the rejects are not fetched a second time
  fault.calls.length = 0;
  await run(state);
  const asked = fault.calls.filter((c) => c.endpoint === 'videos').flatMap((c) => c.params.id.split(','));
  assert.ok(Object.keys(first.rejected).every((id) => !asked.includes(id)), 'no units spent looking at them again');
  // a blocked channel is skipped from the search results onward
  const blocked = freshState();
  blockChannel(blocked, { channel: BIG, channelId: chId(BIG) });
  fault.calls.length = 0;
  const res = await discover({ client: client(), filters, state: blocked, rng: mulberry32(7), opts: { queries: 2, commentVideos: 0, extraPages: 1, maxRounds: 1, budget: 800 } });
  assert.ok(res.records.every((r) => r.channel !== BIG), 'nothing from the blocked channel');
  assert.ok(!fault.calls.filter((c) => c.endpoint === 'videos').flatMap((c) => c.params.id.split(',')).some((id) => bigVids.some((v) => v.id === id)), 'and its videos were not even fetched');
});

// ---------------------------------------------------------------- the index

const rec = (id, o = {}) => { const v = { id, title: 'Yin yoga for hips', channel: 'Some Channel', channelId: 'UC' + 'z'.repeat(22), description: 'yin yoga', tags: [], durationSec: 900, views: 50000, likes: 1500, source: 'search', ...o }; return { ...v, profile: analyzeVideoText(v) }; };

test('what was turned away is remembered in the index (not the profile), capped, and forgotten after a while', () => {
  const s = freshState();
  rememberRejected(s, { AAAAAAAAAAA: 12, BBBBBBBBBBB: 40 });
  assert.deepEqual(Object.keys(s.rejected), ['AAAAAAAAAAA', 'BBBBBBBBBBB']);
  const { profile, index } = splitState(s);
  assert.ok(!('rejected' in profile) && index.rejected.AAAAAAAAAAA[0] === 12);
  const back = loadState({ profile: JSON.parse(JSON.stringify(profile)), index: JSON.parse(JSON.stringify(index)) }).state;
  assert.ok(isRejected(back, 'AAAAAAAAAAA'));
  const dirty = loadState({ profile, index: { ...JSON.parse(JSON.stringify(index)), rejected: { AAAAAAAAAAA: [10, 5], bad: [1, 1], BBBBBBBBBBB: 'x', CCCCCCCCCCC: [NaN, 1] } } }).state;
  assert.deepEqual(Object.keys(dirty.rejected), ['AAAAAAAAAAA'], 'junk is dropped on load');
  s.rejected.AAAAAAAAAAA = [12, Math.floor(Date.now() / 864e5) - 30];
  assert.ok(!isRejected(s, 'AAAAAAAAAAA'), 'after three weeks it may be looked at again (it will have more views by then)');
  const big = freshState();
  rememberRejected(big, Object.fromEntries(Array.from({ length: MAX_REJECTED + 50 }, (_, i) => [`id${String(i).padStart(9, '0')}`, 10])));
  assert.equal(Object.keys(big.rejected).length, MAX_REJECTED); assert.ok(!('id000000000' in big.rejected), 'the oldest go first');
  const other = freshState(); other.videos.CCCCCCCCCCC = rec('CCCCCCCCCCC');
  mergeImport(other, { profile: JSON.parse(JSON.stringify(splitState(s).profile)), index: { ...JSON.parse(JSON.stringify(splitState(s).index)), rejected: { BBBBBBBBBBB: [40, 1], CCCCCCCCCCC: [5, 1] } } });
  assert.ok('BBBBBBBBBBB' in other.rejected && !('CCCCCCCCCCC' in other.rejected), 'a backup brings its rejects, but not for a video you have');
});

test('past the cap the lowest scores are forgotten first, never the library, what you did, hand-picked links or the starter shelf', () => {
  const s = emptyState();
  for (let i = 0; i < 12; i++) s.videos[`GOOD${String(i).padStart(7, '0')}`] = rec(`GOOD${String(i).padStart(7, '0')}`, { views: 100000 + i, likes: 4000 });
  for (let i = 0; i < 6; i++) s.videos[`POOR${String(i).padStart(7, '0')}`] = rec(`POOR${String(i).padStart(7, '0')}`, { views: 300, likes: 1 });
  for (let i = 0; i < 4; i++) s.videos[`WORK${String(i).padStart(7, '0')}`] = rec(`WORK${String(i).padStart(7, '0')}`, { title: '30 Min HIIT Workout', description: 'burn calories cardio hiit', views: 3e6, likes: 1e5 });
  s.videos.MINE0000000 = rec('MINE0000000', { views: 5, likes: 0, title: 'Hip workout hiit', description: 'hiit' }); addToLibrary(s, 'MINE0000000');
  s.videos.DONE0000000 = rec('DONE0000000', { views: 5, likes: 0, title: 'Hip workout hiit', description: 'hiit' }); s.history.push({ videoId: 'DONE0000000' });
  s.videos.PASTED00000 = rec('PASTED00000', { views: 5, likes: 0, source: 'manual', title: 'Hip workout hiit', description: 'hiit' });
  s.videos.STARTER0000 = rec('STARTER0000', { views: 5, likes: 0, source: 'suggestion' });
  trimIndex(s, 20);
  const left = Object.keys(s.videos);
  assert.equal(left.length, 20);
  for (const id of ['MINE0000000', 'DONE0000000', 'PASTED00000', 'STARTER0000']) assert.ok(left.includes(id), `${id} is kept`);
  assert.equal(left.filter((i) => i.startsWith('WORK')).length, 0, 'the workouts go first, however many views they have');
  assert.equal(left.filter((i) => i.startsWith('POOR')).length, 4, 'then the poorest (2 of the 6, which is all that had to go)');
  assert.equal(left.filter((i) => i.startsWith('GOOD')).length, 12, 'every good routine is kept');
});

test('tidying removes what no longer passes (or is blocked), and keeps everything that is yours', () => {
  const s = emptyState();
  s.videos.GOODGOOD001 = rec('GOODGOOD001', { views: 100000, likes: 4000 });
  s.videos.HIITHIIT001 = rec('HIITHIIT001', { title: '30 Min HIIT Workout', description: 'burn calories cardio hiit', views: 3e6, likes: 1e5 });
  s.videos.BLOCKED0001 = rec('BLOCKED0001', { channel: 'Blocked Co', channelId: 'UC' + 'b'.repeat(22), views: 100000, likes: 4000 });
  s.videos.LIBRARY0001 = rec('LIBRARY0001', { title: '30 Min HIIT Workout', description: 'hiit' }); addToLibrary(s, 'LIBRARY0001');
  blockChannel(s, { channel: 'Blocked Co', channelId: 'UC' + 'b'.repeat(22) });
  const out = tidyIndex(s);
  assert.deepEqual([out.removed, out.blocked, out.lowScore], [2, 1, 1]);
  assert.deepEqual(Object.keys(s.videos).sort(), ['GOODGOOD001', 'LIBRARY0001']);
  assert.ok(s.rejected.HIITHIIT001 && !s.rejected.BLOCKED0001, 'a low score is remembered, a blocked channel is not a score');
  s.videos.POOL00000001 = rec('POOL00000001', { channel: 'Blocked Co', channelId: 'UC' + 'b'.repeat(22) });
  assert.equal(purgeChannelVideos(s, s.blockedChannels[0]), 1, 'blocking a channel takes its stored videos with it'); assert.ok('LIBRARY0001' in s.videos);
  const open = emptyState(); open.prefs.minScore = 0;
  open.videos.HIITHIIT001 = rec('HIITHIIT001', { title: '30 Min HIIT Workout', description: 'burn calories cardio hiit' });
  assert.equal(tidyIndex(open).removed, 0, 'with the filter off nothing is removed for its score');
});

test('the display filter hides what would not have been admitted, unless it is yours; every offered video carries its score', () => {
  const s = emptyState();
  const good = rec('GOODGOOD001', { views: 100000, likes: 4000 }), hiit = rec('HIITHIIT001', { title: '30 Min HIIT Workout', description: 'burn calories cardio hiit', views: 3e6, likes: 1e5 });
  const mine = rec('LIBRARY0001', { title: '30 Min HIIT Workout', description: 'hiit' }); addToLibrary(s, 'LIBRARY0001');
  const model = buildModel([], {});
  const filters = { areas: [], minMin: 3, maxMin: 60, styles: [], hints: [], terms: [], source: 'all', voice: '' };
  const rank = (min) => rankCandidates({ videos: [good, hiit, mine], filters, model, libraryIds: new Set(['LIBRARY0001']), minScore: min }).map((r) => r.video.id).sort();
  assert.deepEqual(rank(50), ['GOODGOOD001', 'LIBRARY0001'], 'the workout from the search is not offered, your own is');
  assert.deepEqual(rank(0), ['GOODGOOD001', 'HIITHIIT001', 'LIBRARY0001'], 'with the filter off everything is');
  const withScore = rankCandidates({ videos: [good], filters, model, minScore: 50 });
  assert.ok(Number.isInteger(withScore[0].vscore) && withScore[0].vscore > 60);
});
