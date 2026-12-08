// The score of a video: is it really a routine of a wanted kind, and is it good? (js/score.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { relevance, scoreVideo, levelFor, SCORE_LEVELS, DEFAULT_KINDS, DEFAULT_MIN_SCORE, ROUTINE_KINDS, lengthFactor, isShort } from '../../js/score.js';
import { analyzeVideoText } from '../../js/analyze.js';

const vid = (title, { channel = 'Some Channel', description = '', min = 25, views = 50000, likes = 1500, extra = {} } = {}) => {   // (25 minutes: long enough that the length you prefer plays no part, except in its own test)
  const v = { id: 'x', title, channel, description, tags: [], durationSec: min * 60, views, likes, ...extra };
  return { ...v, profile: analyzeVideoText(v) };
};
const score = (title, o, s) => scoreVideo(vid(title, o), s).score;

test('real routines of a wanted kind score well, whatever the kind', () => {
  for (const [title, o] of [
    ['20 Min Yin Yoga for Hips | Deep Release', { description: 'a slow yin practice with long holds. pigeon pose, dragon', views: 120000, likes: 4200 }],
    ['Morning Yoga Flow - 15 Minute Vinyasa', { views: 800000, likes: 26000 }],
    ['15 Minute Full Body Stretch Routine for Flexibility', { views: 9000, likes: 260 }],
    ['Pilates for Beginners | 20 Minute Mat Workout', { views: 45000, likes: 1500 }],
    ['Hip Mobility Routine - 10 minutes', { description: 'joint mobility drills', views: 3000, likes: 90 }],
    ['Foam Rolling for Lower Back Pain', { description: 'foam roller myofascial release', views: 60000, likes: 2100 }],
    ['Strong Yoga Flow | Power Yoga Strength 30 min', { views: 150000, likes: 5200 }],
  ]) assert.ok(score(title, o) >= DEFAULT_MIN_SCORE + 5, `${title}: ${score(title, o)}`);
});

test('what is not a routine of that kind scores near nothing, however popular it is', () => {
  for (const [title, o] of [
    ['30 Min Full Body HIIT Workout - No Equipment', { description: 'burn calories cardio hiit', views: 2e6, likes: 60000 }],
    ['Dumbbell Chest Workout for Mass', { description: 'sets reps bodybuilding', views: 9e5, likes: 30000 }],
    ['How to Cook the Perfect Pasta', { description: 'italian cooking recipe', views: 5e6, likes: 2e5 }],
    ['My Morning Routine Vlog (productive day)', { description: 'come with me', views: 3e5, likes: 12000 }],
    ['Marathon Training Plan for Beginners', { description: 'running plan', views: 3e5, likes: 9000 }],
    ['Barre Workout At Home 30 min', { description: 'ballet barre burn', views: 7e5, likes: 21000 }],
    ['Guided Meditation for Anxiety 10 minutes', { description: 'mindfulness breathwork', views: 4e5, likes: 14000 }],
  ]) assert.ok(score(title, o) < 15, `${title}: ${score(title, o)}`);
  assert.ok(score('Relaxing Sleep Music for Deep Rest', { description: 'sleep music', views: 9e5, likes: 30000 }) < 30, 'music about sleep or relaxing is not a routine to follow');
  assert.ok(score('Top 10 Yoga Poses Ranking Reaction', { description: 'we react to yoga fails', views: 2e5, likes: 6000 }) < 30, 'a reaction video about yoga is not a routine either');
});

test('a poor yoga video scores low, a good one high, and little-seen but well liked is rescued', () => {
  const good = score('20 Min Yin Yoga for Hips', { views: 120000, likes: 4200 });
  const disliked = score('Yoga stretch for hips', { description: 'yoga stretch', views: 500000, likes: 2000 });
  const obscure = score('Quick yoga stretch', { description: 'yoga stretch', views: 600, likes: 6 });
  const gem = score('Gentle stretching for beginners', { description: 'gentle stretching', views: 2200, likes: 120 });
  assert.ok(good > 65, `good ${good}`);
  assert.ok(disliked < DEFAULT_MIN_SCORE && obscure < DEFAULT_MIN_SCORE, `disliked ${disliked}, obscure ${obscure}`);
  assert.ok(gem >= DEFAULT_MIN_SCORE, `a well-liked small channel's video is kept (${gem})`);
  assert.ok(good > gem && gem > obscure);
});

test('a favourite, trusted or well-known teacher lifts a routine, but never rescues something that is not one', () => {
  const v = vid('Quick yoga stretch', { description: 'yoga stretch', views: 600, likes: 6 });
  const base = scoreVideo(v), fav = scoreVideo(v, { favorite: true }), trusted = scoreVideo(v, { trust: 0.8 }), known = scoreVideo(v, { known: true });
  assert.ok(fav.score > trusted.score && trusted.score > known.score && known.score > base.score, JSON.stringify([base.score, known.score, trusted.score, fav.score]));
  assert.ok(base.score < DEFAULT_MIN_SCORE && fav.score >= DEFAULT_MIN_SCORE, 'a little-watched video from a favourite teacher is let in');
  assert.ok(fav.why.some((w) => /favourite/.test(w)));
  const hiit = vid('30 Min Full Body HIIT Workout', { description: 'burn calories cardio hiit', views: 2e6, likes: 6e4 });
  assert.ok(scoreVideo(hiit, { favorite: true }).score < 15, 'not even from a favourite');
});

test('which kinds count is yours to choose', () => {
  const barre = vid('Barre Workout At Home 30 min', { description: 'ballet barre burn', views: 7e5, likes: 21000 });
  const med = vid('Guided Meditation for Anxiety 10 minutes', { description: 'mindfulness breathwork', views: 4e5, likes: 14000 });
  const chest = vid('Dumbbell Chest Workout for Mass', { description: 'sets reps bodybuilding', views: 9e5, likes: 30000 });
  assert.ok(scoreVideo(barre).score < 15 && scoreVideo(barre, { wanted: [...DEFAULT_KINDS, 'barre'] }).score >= 55);
  assert.ok(scoreVideo(med).score < 15 && scoreVideo(med, { wanted: [...DEFAULT_KINDS, 'meditation'] }).score >= 55);
  assert.ok(scoreVideo(chest, { wanted: [...DEFAULT_KINDS, 'strength'] }).score >= 40, 'strength workouts when asked for');
  const yoga = vid('20 Min Yin Yoga', { views: 120000, likes: 4200 });
  assert.ok(scoreVideo(yoga, { wanted: ['strength'] }).score < 30, 'yoga is not wanted when only strength is');
});

test('it explains itself in plain words, and handles what it cannot read', () => {
  const r = scoreVideo(vid('20 Min Yin Yoga for Hips', { views: 120000, likes: 4200 }), { favorite: true });
  assert.ok(r.why.some((w) => /yoga routine/i.test(w)) && r.why.some((w) => /120K views/.test(w)) && r.why.some((w) => /favourite/.test(w)), r.why.join(' | '));
  assert.equal(r.kind, 'yoga');
  const unread = scoreVideo({ id: 'y', title: 'Yoga', channel: 'c', views: 10 });
  assert.equal(unread.score, 0); assert.match(unread.why[0], /not read yet/);
  assert.equal(relevance({ id: 'z', title: 'Hip stretch', profile: { styles: {}, areas: {}, poses: [] } }).value, 0, 'nothing in it points to a routine');
  for (const v of [vid('x', { views: null, likes: null })]) { const s = scoreVideo(v).score; assert.ok(Number.isInteger(s) && s >= 0 && s <= 100); }
});

test('the levels, and the kinds on offer', () => {
  assert.deepEqual(SCORE_LEVELS.map((l) => l.min), [65, 50, 35, 0]);
  assert.equal(levelFor(50).id, 'balanced'); assert.equal(levelFor(42), null);
  assert.ok(DEFAULT_KINDS.every((k) => ROUTINE_KINDS.some((x) => x.id === k)));
  assert.ok(!DEFAULT_KINDS.includes('strength') && !DEFAULT_KINDS.includes('barre'), 'workouts are not wanted unless you say so');
});

test('short videos count for less, long ones for what they are: the length you prefer is a standing wish, not a rule', () => {
  const mk = (min) => vid('20 Min Yin Yoga for Hips', { min, description: 'a slow yin practice with long holds. pigeon pose', views: 120000, likes: 4200 });
  const at = (min, o) => scoreVideo(mk(min), o).score;
  assert.ok(at(30) === at(20) && at(20) > at(15) && at(15) > at(8) && at(8) > at(3), `${[30, 20, 15, 8, 3].map((m) => at(m)).join(' > ')}`);
  assert.ok(at(30) - at(8) <= 20 && at(8) > 50, 'a good short video is still a good video: it just ranks lower');
  assert.equal(at(8, { preferMin: 0 }), at(30), 'with no preference length does not matter');
  assert.equal(at(12, { preferMin: 10 }), at(30), 'and a preference for 10 minutes or more has no complaint about 12');
  assert.ok(scoreVideo(mk(8)).why.some((w) => /short for you/.test(w)), 'it says why');
  assert.equal(lengthFactor(1800, 20), 1); assert.equal(lengthFactor(null, 20), 1); assert.ok(lengthFactor(0, 20) === 0.7);
  assert.ok(isShort({ durationSec: 600 }) && !isShort({ durationSec: 1200 }) && !isShort({ durationSec: 600 }, 0));
});

test('what Gemini saw when it watched the video outweighs the words around it, both ways', () => {
  const base = vid('Full Body Morning Stretch', { description: 'follow along', views: 80000, likes: 2400 });
  const plain = scoreVideo(base).score;
  const withAi = (ai) => scoreVideo({ ...base, ai: { v: 1, ...ai } });
  assert.ok(withAi({ isRoutine: true, kind: { id: 'stretch', confidence: 0.9, evidence: [] } }).score > plain, 'confirmed as a stretching routine');
  assert.ok(withAi({ isRoutine: false }).score < 10, 'a talk about stretching is not a routine, whatever the title says');
  assert.ok(withAi({ isRoutine: true, kind: { id: 'barre', confidence: 0.9, evidence: [] } }).score < 30, 'a routine, but of a kind you did not ask for');
  assert.ok(withAi({ isRoutine: true, kind: { id: 'barre', confidence: 0.9, evidence: [] } }).why.some((w) => /not a kind you want/.test(w)));
  assert.ok(scoreVideo({ ...base, ai: { v: 1, isRoutine: true, kind: { id: 'barre', confidence: 0.9, evidence: [] } } }, { wanted: [...DEFAULT_KINDS, 'barre'] }).score > 60, 'and fine when you do want it');
  assert.ok(withAi({ teaching: { clarity: 0.95 } }).score > plain && withAi({ teaching: { clarity: 0.1 } }).score < plain, 'how clearly the teacher guides counts toward quality');
  const hiit = vid('30 Min Full Body HIIT Workout', { description: 'burn calories cardio hiit', views: 2e6, likes: 6e4 });
  assert.ok(scoreVideo({ ...hiit, ai: { v: 1, isRoutine: true, kind: { id: 'yoga', confidence: 0.4, evidence: [] } } }).score < 15, 'an unsure reading does not rescue a workout');
  assert.equal(scoreVideo({ ...base, ai: { v: 2, isRoutine: false } }).score, plain, 'a reading in a format this version does not know is ignored');
});
