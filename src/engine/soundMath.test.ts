import { describe, expect, it } from 'vitest';
import { SOUND_EVENTS } from './audio';
import { EVENT_GROUP, SOUND_GROUPS } from './audioGroups';
import { RECIPES, SYNTH_TRIM_DB } from './sfxRecipes';
import {
  chuffRate,
  pickStinger,
  clackRate,
  clockFeel,
  dragPitch,
  HornGate,
  HORN_GLOBAL_MS,
  crowdGain,
  HORN_PER_TRAIN_S,
  panFromScreen,
  payoutTier,
  pickNearest,
  planVoices,
  PRIORITY,
  REWARD_EVENTS,
  renderChuff,
  renderClack,
  renderImpulse,
  renderPink,
  ROUTINE_CEILING_DB,
  spatialize,
  streakAfter,
  streakFreq,
  streakStep,
  STREAK_STEPS,
  STREAK_WINDOW_S,
  TARGET_RMS_DB,
  VoiceBudget,
  VOICE_CAP,
  VOICE_SPECS,
  zoomFactor,
  type Streak,
  underground,
  BELOW_GAIN,
  BELOW_CUTOFF,
} from './soundMath';
import { Rng } from './rng';

const view = { w: 1280, h: 720, zoom: 2 };

describe('the tables cover every event', () => {
  it('has a recipe, a trim, a level, a voice spec and a group for each', () => {
    for (const name of SOUND_EVENTS) {
      expect(RECIPES[name], name).toBeTypeOf('function');
      expect(SYNTH_TRIM_DB[name], name).toBeTypeOf('number');
      expect(TARGET_RMS_DB[name], name).toBeTypeOf('number');
      expect(VOICE_SPECS[name], name).toBeDefined();
      expect(SOUND_GROUPS, name).toContain(EVENT_GROUP[name]);
    }
  });

  it('keeps every routine sound at or under the ceiling, and no reward under a routine one', () => {
    const routine = SOUND_EVENTS.filter((n) => !REWARD_EVENTS.includes(n) && n !== 'contract.fail');
    const loudestRoutine = Math.max(...routine.map((n) => TARGET_RMS_DB[n]));
    for (const n of routine) expect(TARGET_RMS_DB[n], n).toBeLessThanOrEqual(ROUTINE_CEILING_DB);
    for (const n of REWARD_EVENTS) expect(TARGET_RMS_DB[n], n).toBeGreaterThan(loudestRoutine);
    // the most repeated sound, a track tile, is quieter than a delivery
    expect(TARGET_RMS_DB['build.place']).toBeLessThan(TARGET_RMS_DB['cash.earn']);
  });
});

describe('the delivery streak', () => {
  const run = (times: number[]): Streak =>
    times.reduce<Streak>((s, t) => streakAfter(s, t), { count: 0, at: -1e9 });

  it('counts deliveries inside the window and starts again after it', () => {
    expect(run([0]).count).toBe(1);
    expect(run([0, 5, 12]).count).toBe(3);
    expect(run([0, STREAK_WINDOW_S]).count).toBe(2);
    expect(run([0, STREAK_WINDOW_S + 0.1]).count).toBe(1);
  });

  it('climbs the ladder one rung a delivery and stops at the top', () => {
    let last = 0;
    for (let n = 1; n <= STREAK_STEPS.length; n++) {
      expect(streakFreq(n)).toBeGreaterThan(last);
      last = streakFreq(n);
    }
    expect(streakFreq(50)).toBe(streakFreq(STREAK_STEPS.length));
    expect(streakStep(1)).toBe(0);
  });

  it('stays in D Dorian: every rung is a degree of D F A C E or D E F A C', () => {
    const allowed = new Set([0, 2, 3, 7, 10, 12]);
    for (const s of STREAK_STEPS) expect(allowed.has(s)).toBe(true);
  });

  it('sizes the payout in three tiers that never go down with the amount', () => {
    expect(payoutTier(0)).toBe(0);
    expect(payoutTier(499)).toBe(0);
    expect(payoutTier(500)).toBe(1);
    expect(payoutTier(4999)).toBe(1);
    expect(payoutTier(5000)).toBe(2);
    let prev = 0;
    for (const a of [0, 10, 100, 499, 500, 1000, 4999, 5000, 1e6]) {
      expect(payoutTier(a)).toBeGreaterThanOrEqual(prev);
      prev = payoutTier(a);
    }
  });

  it('eases a crowd of payouts down to a floor and never silences or boosts one', () => {
    expect(crowdGain(0)).toBe(1);
    let prev = 1;
    for (let n = 0; n <= 40; n++) {
      const g = crowdGain(n);
      expect(g).toBeLessThanOrEqual(prev);
      expect(g).toBeGreaterThanOrEqual(0.4);
      prev = g;
    }
    expect(crowdGain(1000)).toBe(0.4);
  });
});

describe('the voice budget', () => {
  const spec = (category: string, priority: 1 | 2 | 3 | 4, gapMs = 0, lengthMs = 1000) => ({
    category,
    priority,
    gapMs,
    lengthMs,
  });

  it('never lets more than its cap ring at once, whatever arrives', () => {
    const rng = new Rng(7);
    const b = new VoiceBudget(VOICE_CAP);
    let now = 0;
    for (let i = 0; i < 2000; i++) {
      now += rng.next() * 40;
      b.request(
        now,
        spec(`c${i % 17}`, ((i % 4) + 1) as 1 | 2 | 3 | 4, 0, 200 + rng.next() * 1500),
      );
      expect(b.count(now)).toBeLessThanOrEqual(VOICE_CAP);
    }
    expect(b.peak).toBeLessThanOrEqual(VOICE_CAP);
  });

  it('spaces a category by its gap and lets another through', () => {
    const b = new VoiceBudget();
    expect(b.request(0, spec('place', 2, 90))).toBe(true);
    expect(b.request(50, spec('place', 2, 90))).toBe(false);
    expect(b.request(50, spec('whistle', 1, 400))).toBe(true);
    expect(b.request(90, spec('place', 2, 90))).toBe(true);
  });

  it('turns a drag into at most one tile sound per 90 ms', () => {
    const b = new VoiceBudget();
    let played = 0;
    for (let t = 0; t < 1000; t += 10) if (b.request(t, VOICE_SPECS['build.place'])) played++;
    expect(played).toBeLessThanOrEqual(Math.ceil(1000 / 90));
  });

  it('gives a full budget to a higher priority and refuses an equal or lower one', () => {
    const b = new VoiceBudget(3);
    for (let i = 0; i < 3; i++) expect(b.request(0, spec(`t${i}`, PRIORITY.train))).toBe(true);
    expect(b.request(1, spec('another train', PRIORITY.train))).toBe(false);
    expect(b.request(1, spec('a click', PRIORITY.ui))).toBe(true);
    expect(b.count(1)).toBe(3);
  });

  it('frees a voice when its sound ends', () => {
    const b = new VoiceBudget(1);
    expect(b.request(0, spec('a', 1, 0, 100))).toBe(true);
    expect(b.request(50, spec('b', 1, 0, 100))).toBe(false);
    expect(b.request(120, spec('b', 1, 0, 100))).toBe(true);
  });

  it('ranks the UI over rewards, rewards over building, building over trains', () => {
    expect(PRIORITY.ui).toBeGreaterThan(PRIORITY.reward);
    expect(PRIORITY.reward).toBeGreaterThan(PRIORITY.build);
    expect(PRIORITY.build).toBeGreaterThan(PRIORITY.train);
  });
});

describe('position, zoom and distance', () => {
  it('pans from left to right and never past 0.7', () => {
    expect(panFromScreen(0, 1000)).toBeCloseTo(-0.7);
    expect(panFromScreen(500, 1000)).toBeCloseTo(0);
    expect(panFromScreen(1000, 1000)).toBeCloseTo(0.7);
    expect(panFromScreen(5000, 1000)).toBe(0.7);
    expect(panFromScreen(-5000, 1000)).toBe(-0.7);
  });

  it('is quieter further out and quieter zoomed out', () => {
    const centre = spatialize(640, 360, view);
    const edge = spatialize(1100, 360, view);
    const beyond = spatialize(2200, 360, view);
    expect(centre.gain).toBeGreaterThan(edge.gain);
    expect(edge.gain).toBeGreaterThan(beyond.gain);
    expect(spatialize(640, 360, { ...view, zoom: 0.5 }).gain).toBeLessThan(centre.gain);
    expect(zoomFactor(0.5)).toBeLessThan(zoomFactor(2));
    expect(zoomFactor(4)).toBeLessThanOrEqual(1);
  });

  it('muffles a sound beyond the screen and mutes a sound far past it', () => {
    expect(spatialize(640, 360, view).muffle).toBe(0);
    expect(spatialize(2400, 360, view).muffle).toBe(900);
    const far = spatialize(40000, 360, view);
    expect(far.audible).toBe(false);
    expect(far.gain).toBe(0);
  });

  it('keeps a gain between 0 and 1 for any position', () => {
    const rng = new Rng(3);
    for (let i = 0; i < 500; i++) {
      const sp = spatialize(rng.next() * 6000 - 2000, rng.next() * 4000 - 1500, {
        ...view,
        zoom: 0.5 + rng.next() * 3.5,
      });
      expect(sp.gain).toBeGreaterThanOrEqual(0);
      expect(sp.gain).toBeLessThanOrEqual(1);
      expect(Math.abs(sp.pan)).toBeLessThanOrEqual(0.7);
    }
  });
});

describe('drag-laying', () => {
  it('rises 2 % a tile up to 30 %, never down', () => {
    expect(dragPitch(0)).toBe(1);
    expect(dragPitch(5)).toBeCloseTo(1.1);
    expect(dragPitch(1000)).toBeCloseTo(1.3);
    for (let n = 1; n < 40; n++) expect(dragPitch(n)).toBeGreaterThanOrEqual(dragPitch(n - 1));
  });
});

describe('the rhythm of trains', () => {
  it('chuffs faster with speed, and 3x is brisker but not a machine gun', () => {
    expect(chuffRate(0, 1)).toBe(0);
    expect(chuffRate(1.5, 1)).toBeGreaterThan(chuffRate(0.5, 1));
    expect(chuffRate(1.5, 3)).toBeGreaterThan(chuffRate(1.5, 1));
    expect(chuffRate(1.5, 3)).toBeLessThan(chuffRate(1.5, 1) * 2);
    expect(chuffRate(50, 3)).toBeLessThanOrEqual(7);
    expect(clockFeel(10)).toBe(clockFeel(3));
  });

  it('is silent when the clock stands, whatever the train does', () => {
    expect(chuffRate(2, 0)).toBe(0);
    expect(clackRate(2, 0)).toBe(0);
  });

  it('clacks with speed and never past 8 a second', () => {
    expect(clackRate(2, 1)).toBeGreaterThan(clackRate(1, 1));
    expect(clackRate(100, 3)).toBeLessThanOrEqual(8);
  });

  it('gives voices to the nearest and ignores those out of range', () => {
    const picked = pickNearest(
      [
        { id: 1, d: 5 },
        { id: 2, d: 1 },
        { id: 3, d: Infinity },
        { id: 4, d: 3 },
        { id: 5, d: 2 },
      ],
      3,
    );
    expect(picked.map((p) => p.id)).toEqual([2, 5, 4]);
  });

  it('keeps a voice with its train and never goes over the cap', () => {
    const rng = new Rng(11);
    let current: number[] = [];
    for (let i = 0; i < 300; i++) {
      const wanted = Array.from({ length: 1 + Math.floor(rng.next() * 12) }, () =>
        Math.floor(rng.next() * 20),
      ).filter((v, k, a) => a.indexOf(v) === k);
      const plan = planVoices(current, wanted, 6);
      const after = [...plan.keep, ...plan.add];
      expect(after.length).toBeLessThanOrEqual(6);
      expect(new Set(after).size).toBe(after.length);
      for (const id of current.filter((c) => wanted.slice(0, 6).includes(c)))
        expect(after).toContain(id);
      current = after;
    }
  });
});

describe('the horn rules', () => {
  const audible = { focused: false, audible: true };

  it('sounds a train once per 8 s and the map once per 400 ms', () => {
    const g = new HornGate();
    expect(g.allow(1, 'depart', 0, audible)).toBe(true);
    expect(g.allow(1, 'depart', 5000, audible)).toBe(false);
    expect(g.allow(1, 'depart', HORN_PER_TRAIN_S * 1000, audible)).toBe(true);
    expect(g.allow(2, 'depart', HORN_PER_TRAIN_S * 1000 + HORN_GLOBAL_MS - 1, audible)).toBe(false);
    expect(g.allow(2, 'depart', HORN_PER_TRAIN_S * 1000 + HORN_GLOBAL_MS, audible)).toBe(true);
  });

  it('lets ten trains leaving together whistle one at a time', () => {
    const g = new HornGate();
    let sounded = 0;
    for (let i = 0; i < 10; i++) if (g.allow(i, 'depart', i * 50, audible)) sounded++;
    expect(sounded).toBeLessThanOrEqual(2);
  });

  it('calls in only the train the player follows, and only where it is heard', () => {
    const g = new HornGate();
    expect(g.allow(1, 'arrive', 0, audible)).toBe(false);
    expect(g.allow(1, 'arrive', 1000, { focused: true, audible: false })).toBe(false);
    expect(g.allow(1, 'arrive', 2000, { focused: true, audible: true })).toBe(true);
  });
});

describe('the pre-rendered samples', () => {
  const sr = 44100;

  it('makes a chuff that is finite, loud enough, quiet enough and gone by its end', () => {
    const rng = new Rng(1);
    const c = renderChuff(sr, () => rng.next());
    let peak = 0;
    for (const x of c) {
      expect(Number.isFinite(x)).toBe(true);
      peak = Math.max(peak, Math.abs(x));
    }
    expect(peak).toBeGreaterThan(0.5);
    expect(peak).toBeLessThanOrEqual(0.81);
    const tail = c.subarray(Math.floor(c.length * 0.9));
    expect(Math.max(...tail.map(Math.abs))).toBeLessThan(0.1 * peak);
  });

  it('never repeats a chuff or a clack exactly', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    expect(renderChuff(sr, () => a.next())).not.toEqual(renderChuff(sr, () => b.next()));
    expect(renderClack(sr, () => a.next())).not.toEqual(renderClack(sr, () => b.next()));
  });

  it('keeps the clack short and bounded', () => {
    const c = renderClack(sr, Math.random);
    expect(Math.max(...c.map(Math.abs))).toBeLessThanOrEqual(0.81);
    expect(c.length / sr).toBeLessThan(0.1);
  });

  it('makes a reverb impulse that dies away', () => {
    const [l, r] = renderImpulse(sr, Math.random, 1.4);
    expect(l.length).toBe(r.length);
    const energy = (x: Float32Array, from: number, to: number) => {
      let e = 0;
      for (let i = Math.floor(x.length * from); i < Math.floor(x.length * to); i++)
        e += x[i] * x[i];
      return e;
    };
    expect(energy(l, 0, 0.3)).toBeGreaterThan(energy(l, 0.7, 1) * 10);
    expect(l).not.toEqual(r);
  });

  it('makes pink noise that is finite and has more low than high', () => {
    const p = renderPink(sr, Math.random);
    let lowE = 0;
    let highE = 0;
    for (let i = 1; i < p.length; i++) {
      expect(Number.isFinite(p[i])).toBe(true);
      const d = p[i] - p[i - 1];
      highE += d * d;
      lowE += p[i] * p[i];
    }
    expect(lowE).toBeGreaterThan(highE);
  });
});

describe('pickStinger', () => {
  it('plays exactly one of the stingers that land together: the biggest', () => {
    // the first payout: first money, 1,000 earned and the first contract land in one moment
    expect(pickStinger([1, 6, 2])).toBe(2);
    expect(pickStinger([1, 2])).toBe(2);
    // a later payout that crosses a round number: that number, not the contract's
    expect(pickStinger([2, 7])).toBe(7);
    expect(pickStinger([9, 7])).toBe(7);
    expect(pickStinger([6, 7, 8])).toBe(8);
    expect(pickStinger([6, 9])).toBe(9);
    expect(pickStinger([1, 6])).toBe(6);
  });
  it('is quiet when nothing landed, and takes any order', () => {
    expect(pickStinger([])).toBeNull();
    expect(pickStinger([2, 1])).toBe(pickStinger([1, 2]));
    expect(pickStinger([3])).toBeNull();
  });
});

describe('a sound from under the ground', () => {
  it('is quieter and dull, and keeps its side', () => {
    const near = { pan: 0.3, gain: 0.8, muffle: 0, audible: true };
    expect(underground(near)).toEqual({
      pan: 0.3,
      gain: 0.8 * BELOW_GAIN,
      muffle: BELOW_CUTOFF,
      audible: true,
    });
    expect(underground({ ...near, muffle: 400 }).muffle).toBe(400);
  });
});
