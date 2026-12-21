import type { SoundEvent } from './audio';
import type { Synth } from './synth';
import {
  AGE_READY_KIND,
  dbToGain,
  fromD5,
  jitter,
  payoutSize,
  ramp,
  streakFreq,
  streakHasFifth,
  type SfxOpts,
} from './soundMath';

/**
 * The sound of each event. A recipe layers a body, a transient and, where the thing rings, a bell
 * or a reverb send, and varies a little every time: pitch within a few per cent, noise from a
 * random place in the shared buffers. `t` is the start (seconds on the context clock) and `v` the
 * volume, already trimmed (`SYNTH_TRIM_DB`).
 *
 * The key is D Dorian, the key of the music: rewards use D F A C E, so a delivery never fights it.
 * Nothing is a bare oscillator: the plainest, the click, is a triangle with a noise tick on it.
 */
type Recipe = (s: Synth, t: number, v: number, o: SfxOpts) => void;

const j = (x: number, pct = 0.03) => jitter(Math.random, x, pct);

/** Semitones above D5 shortcuts. */
const D4 = fromD5(-12);
const A4 = fromD5(-5);
const F4 = fromD5(-9);
const C5 = fromD5(-2);
const E5 = fromD5(2);
const F5 = fromD5(3);
const A5 = fromD5(7);
const C6 = fromD5(10);
const D6 = fromD5(12);
const E6 = fromD5(14);
const D3 = fromD5(-24);
const A3 = fromD5(-17);
const F3 = fromD5(-21);

/**
 * A horn: what the locomotive sounds like, and how long (a departure's toot, an arrival's call).
 * Each age has its own: a chime whistle with breath and a scoop (steam), a two-tone air horn whose
 * pairs beat (diesel), a clean electric horn with its upper harmonics, a soft airy chirp (maglev).
 */
function horn(s: Synth, t: number, vIn: number, o: SfxOpts) {
  const kind = o.variant ?? 'steam';
  // each voice is trimmed to the same loudness (measured offline, `audio-fix2/render.mjs`)
  const long = o.mode === 'arrive';
  const v =
    vIn *
    { steam: long ? 0.128 : 0.16, diesel: long ? 0.26 : 0.33, electric: 0.21, magnetic: 0.95 }[
      kind
    ];
  if (kind === 'steam') {
    // a chime whistle: three tuned tubes (D F A, a minor chord), each a saw and a square through
    // a wide bandpass (so its harmonics live) with a little unfiltered saw for the reed, a scoop
    // up to pitch as the steam catches, breath on top, a chiff at the start and a vibrato later
    const toots = long
      ? [[0, 0.62]]
      : [
          [0, 0.13],
          [0.2, 0.17],
        ];
    for (const [at, hold] of toots) {
      const attack = long ? 0.07 : 0.035;
      const decay = long ? 0.28 : 0.1;
      for (const f of [293.7, 349.2, 440]) {
        const ff = j(f, 0.004);
        s.tone(ff, 'sawtooth', t + at, 0, v * 0.5, {
          attack,
          hold,
          decay,
          bandpass: ff * 1.4,
          q: 1.3,
          lowpass: 5200,
          vibrato: ff * 0.004,
          vibratoRate: j(5.5, 0.1),
          scoop: 0.06,
          scoopTime: 0.04,
          send: 0.2,
        });
        s.tone(ff, 'square', t + at, 0, v * 0.17, {
          attack,
          hold,
          decay,
          bandpass: ff,
          q: 2.5,
          scoop: 0.06,
          scoopTime: 0.04,
          send: 0.2,
        });
        s.tone(ff * 2, 'sawtooth', t + at, 0, v * 0.45, { attack, hold, decay, lowpass: 3600 });
        s.tone(ff * 3, 'sine', t + at, 0, v * 0.2, { attack, hold, decay });
      }
      // the chiff, the steam leaving the slot, and the breath that stays
      s.noise(t + at, 0.06, v * 0.4, { bandpass: 3200, q: 1.2, attack: 0.005, send: 0.1 });
      s.noise(t + at, hold + 0.1, v * 0.16, { bandpass: 2500, q: 2, attack: 0.05, send: 0.1 });
      s.noise(t + at, hold + 0.1, v * 0.06, { bandpass: 1100, q: 2, attack: 0.05 });
    }
  } else if (kind === 'diesel') {
    // a two-tone air horn: two pairs of reeds, each apart so it beats, with the blast of air in
    // front and the bright bite of a brass reed on top
    const hold = long ? 0.75 : 0.32;
    for (const f of [311, 392]) {
      for (const cents of [-7, -2, 3, 8]) {
        s.tone(j(f, 0.003), 'square', t, 0, v * 0.1, {
          attack: 0.025,
          hold,
          decay: 0.12,
          detune: cents,
          lowpass: 2600,
          scoop: 0.03,
          scoopTime: 0.03,
          send: 0.08,
        });
      }
      s.tone(f * 2, 'sawtooth', t, 0, v * 0.05, { attack: 0.03, hold, decay: 0.12, lowpass: 3200 });
    }
    s.noise(t, 0.09, v * 0.2, { bandpass: 3000, q: 0.9, attack: 0.008 });
  } else if (kind === 'electric') {
    // shorter and cleaner: two sines a major third apart, their third and fifth harmonics, and
    // the click of a contactor in front
    const hold = long ? 0.4 : 0.2;
    for (const f of [523, 659, 784]) {
      const ff = j(f, 0.003);
      // a pair of reeds a few cents apart, a saw's buzz behind, and an octave
      s.tone(ff, 'sine', t, 0, v * 0.3, { attack: 0.015, hold, decay: 0.1, detune: -6, send: 0.1 });
      s.tone(ff, 'sine', t, 0, v * 0.3, { attack: 0.015, hold, decay: 0.1, detune: 6, send: 0.1 });
      s.tone(ff, 'sawtooth', t, 0, v * 0.1, {
        attack: 0.02,
        hold,
        decay: 0.1,
        lowpass: 2800,
        scoop: 0.04,
        scoopTime: 0.03,
      });
      s.tone(ff * 2, 'sine', t, 0, v * 0.12, { attack: 0.015, hold, decay: 0.1 });
      s.tone(ff * 3, 'sine', t, 0, v * 0.25 * 0.4, { attack: 0.015, hold, decay: 0.1 });
      s.tone(ff * 5, 'sine', t, 0, v * 0.08 * 0.4, { attack: 0.015, hold, decay: 0.1 });
    }
    s.noise(t, 0.008, v * 0.25, { highpass: 2500 });
    s.noise(t, hold, v * 0.04, { bandpass: 4000, q: 1, attack: 0.03 });
  } else {
    // magnetic: a soft rising chirp, nothing like a bell or a horn, with a slow waver and air
    const dur = long ? 0.45 : 0.25;
    s.tone(j(660, 0.01), 'sine', t, dur, v * 0.5, {
      attack: 0.04,
      slideTo: 990,
      decay: 0.2,
      lowpass: 2200,
      vibrato: 2.3,
      vibratoRate: 2,
      send: 0.2,
    });
    s.tone(j(1320, 0.01), 'sine', t + 0.03, long ? 0.4 : 0.2, v * 0.14, {
      attack: 0.04,
      slideTo: 1980,
      decay: 0.2,
      send: 0.2,
    });
    s.tone(j(4000, 0.02), 'sine', t + 0.02, dur, v * 0.032, {
      attack: 0.05,
      slideTo: 6000,
      decay: 0.2,
    });
    s.noise(t, dur + 0.1, v * 0.03, { bandpass: 5000, q: 1, attack: 0.06 });
  }
}

/** A multiplier from a level in dB. */
const dbm = (db: number) => dbToGain(db);

/** A level within +-`db` of the one given: no two coins have the same balance of partials. */
const wob = (db: number) => dbm((Math.random() * 2 - 1) * db);

/**
 * The coin of a payout. How big the payout is (`size`, 0 to 1: its amount against what the player
 * has been earning, `payoutSize`) runs through every part of it continuously: level, length, how
 * many bells and which, the chord below, the shimmer over, the room, and how far the music steps
 * back. The smallest is a bell with four partials, never a bare sine; the biggest is the loudest
 * sound of the money.
 */
function cash(s: Synth, t: number, vIn: number, o: SfxOpts) {
  const streak = Math.max(1, o.streak ?? 1);
  const size = Math.max(0, Math.min(1, o.size ?? payoutSize(o.amount ?? 0, o.ref, o.payout)));
  // the layers a bigger payout adds bring their own level, so the first coin gets the lift
  // a streak climbs a little each step, so the third is heard above the first
  const v = vIn * dbm(2.5 * (1 - size) + (streak <= 6 ? 0.9 * (streak - 1) : 0));
  const f = j(streakFreq(streak), 0.002);
  const dur = 0.45 + 0.9 * size;
  const ring = {
    floor: 0.4,
    spread: 8,
    attack: 0.001 + Math.random() * 0.003,
  };
  s.bell(f, t, v * 0.7, {
    ...ring,
    dur,
    index: 2.2,
    ratio: 3.5,
    send: 0.08 + 0.17 * size,
    partials: [
      [2, 0.25 * wob(2), 0.65],
      [2.76, 0.18 * wob(2), 0.4],
      [5.4, 0.08 * wob(2), 0.2],
    ],
  });
  // the strike: a bright tick on the bell
  s.noise(t, 0.014, v * 0.22, { highpass: 6000 });
  const fifth = Math.max(ramp(size, 0.3, 0.6), streakHasFifth(streak) ? 1 : 0);
  const octave = ramp(size, 0.1, 0.4);
  // a streak builds: a high partial and a tick on the first few, a little more level each step
  if (streak <= 6) {
    s.tone(f * 5.4, 'sine', t, 0.18, v * 0.2, { attack: 0.001, decay: 0.12 });
    s.noise(t + 0.014, 0.014, v * 0.3, { highpass: 7000 });
  }
  const third = ramp(size, 0.4, 0.7);
  const chord = ramp(size, 0.65, 0.9);
  const shimmer = ramp(size, 0.3, 0.9);
  if (fifth > 0)
    s.bell(f * 1.5, t + 0.01, v * 0.4 * fifth, {
      dur: 0.5 + 0.3 * size,
      index: 1.6,
      spread: 6,
      partials: [[2, 0.2, 0.5]],
    });
  if (octave > 0)
    s.bell(f * 2, t, v * 0.3 * octave, { dur: 0.55 + 0.4 * size, index: 1.4, spread: 6 });
  if (third > 0)
    s.bell(f * 1.5, t + 0.09, v * 0.4 * third, { dur: 0.6 + 0.4 * size, index: 1.8, send: 0.18 });
  // the largest payouts get a floor under them
  const sub = ramp(size, 0.85, 1);
  if (sub > 0)
    s.tone(f / 2, 'sine', t, 0.9, v * 0.35 * sub, { attack: 0.01, decay: 0.7, send: 0.2 });
  if (chord > 0) {
    // a full chord D A D F, low and round, with the room
    [D4, A4, fromD5(0), F5].forEach((c, i) =>
      s.tone(c, 'triangle', t + 0.02 * i, 0.8, v * 0.3 * chord, {
        attack: 0.02,
        decay: 0.6,
        lowpass: 2400,
        send: 0.25,
      }),
    );
  }
  if (shimmer > 0)
    s.noise(t + 0.05, 0.3 + 0.5 * size, v * 0.12 * shimmer, {
      highpass: 5000,
      sweepTo: 8000,
      q: 0.8,
      attack: 0.04,
      send: 0.2,
    });
  if (size >= 0.4) s.duck(0.8 - 0.4 * size, 200 + 700 * size, 500 + 300 * size);
  else if (streak >= 4) s.duck(0.65, 300, 500);
}

const J = (n: number) => fromD5(n);

export const RECIPES: Record<SoundEvent, Recipe> = {
  'ui.click': (s, t, v) => {
    s.tone(j(2100, 0.04), 'triangle', t, 0.025, v * 0.5, { attack: 0.002, decay: 0.012 });
    s.noise(t, 0.012, v * 0.35, { bandpass: j(3500, 0.05), q: 1.2 });
    s.tone(j(3500, 0.04), 'sine', t, 0.012, v * 0.4, { attack: 0.001, decay: 0.008 });
    s.tone(j(900, 0.05), 'sine', t, 0.02, v * 0.25, { attack: 0.002, decay: 0.015 });
  },
  'ui.tool': (s, t, v) => {
    // a soft wooden tick
    s.tone(j(1100, 0.04), 'sine', t, 0.02, v * 0.6, { attack: 0.002, decay: 0.02 });
    s.tone(j(2400, 0.04), 'sine', t, 0.015, v * 0.4, { attack: 0.002, decay: 0.012 });
    s.noise(t, 0.015, v * 0.35, { bandpass: 600, q: 1 });
    s.noise(t, 0.012, v * 0.7, { bandpass: j(4200, 0.05), q: 1.4 });
    s.tone(j(4400, 0.03), 'sine', t, 0.015, v * 0.25, { attack: 0.001, decay: 0.01 });
    s.tone(j(550, 0.05), 'triangle', t, 0.02, v * 0.3, { attack: 0.002, decay: 0.015 });
  },
  'ui.open': (s, t, v) => {
    s.tone(j(450, 0.03), 'sine', t, 0.09, v * 0.5, {
      slideTo: 650,
      attack: 0.008,
      decay: 0.03,
      lowpass: 3000,
    });
    s.tone(j(900, 0.03), 'sine', t, 0.08, v * 0.12, { slideTo: 1300, attack: 0.008, decay: 0.03 });
    s.noise(t, 0.05, v * 0.1, { bandpass: 2400, q: 0.8 });
  },
  'ui.close': (s, t, v) => {
    s.tone(j(650, 0.03), 'sine', t, 0.09, v * 0.5, {
      slideTo: 450,
      attack: 0.008,
      decay: 0.03,
      lowpass: 3000,
    });
    s.tone(j(1300, 0.03), 'sine', t, 0.08, v * 0.1, { slideTo: 900, attack: 0.008, decay: 0.03 });
    s.noise(t, 0.05, v * 0.08, { bandpass: 1800, q: 0.8 });
  },
  'ui.lowfunds': (s, t, v) => {
    // two soft pings, the second a little lower: a word of warning, never an alarm
    s.bell(j(880, 0.01), t, v * 0.6, { dur: 0.3, index: 0.8, ratio: 2 });
    s.bell(j(830, 0.01), t + 0.12, v * 0.5, { dur: 0.3, index: 0.8, ratio: 2 });
  },
  'build.place': (s, t, v, o) => {
    const p = o.pitch ?? 1;
    const thud = [98, 110, 123][Math.floor(Math.random() * 3)];
    s.tone(j(thud, 0.04) * p, 'sine', t, 0.12, v * 0.9, {
      slideTo: 60 * p,
      decay: 0.04 + Math.random() * 0.03,
    });
    s.noise(t, 0.05, v * 0.4, { bandpass: j(1200, 0.1) * p });
    // a woody knock so a long drag reads as sleepers going down rather than a hum; its pitch is
    // one of three notes of the key each time, so no two are the same
    const knock = [293.7, 349.2, 440][Math.floor(Math.random() * 3)];
    s.tone(knock * p, 'triangle', t, 0.04, v * 0.5, { attack: 0.002, decay: 0.03 });
    s.noise(t, 0.02, v * 0.5 * wob(2), { bandpass: j(2300, 0.1) * p, q: 1.5 });
    s.noise(t, 0.012, v * 0.6, { bandpass: j(4800, 0.12), q: 1.2 });
    s.tone(knock * 2.01 * p, 'sine', t, 0.025, v * 0.15, { attack: 0.002, decay: 0.02 });
  },
  'build.remove': (s, t, v) => {
    s.tone(j(320, 0.03), 'sawtooth', t, 0.16, v * 0.35, { slideTo: 90, lowpass: 900 });
    s.noise(t + 0.02, 0.12, v * 0.3, { bandpass: 700, sweepTo: 200 });
    s.noise(t, 0.012, v * 0.4, { bandpass: j(3600, 0.08), q: 1.2 });
  },
  'build.invalid': (s, t, v) => {
    // a two-step bonk, 180 then 140 Hz, with its octave so a small speaker still gives it
    s.tone(j(180, 0.02), 'triangle', t, 0.055, v * 0.7, { lowpass: 1400, decay: 0.02 });
    s.tone(360, 'sine', t, 0.05, v * 0.25, { decay: 0.02 });
    s.tone(j(140, 0.02), 'triangle', t + 0.065, 0.055, v * 0.7, { lowpass: 1400, decay: 0.03 });
    s.tone(280, 'sine', t + 0.065, 0.05, v * 0.22, { decay: 0.03 });
  },
  'station.upgrade': (s, t, v) => {
    [fromD5(0), F5, A5, D6].forEach((f, i) =>
      s.bell(j(f, 0.003), t + i * 0.09, v * 0.6, { dur: 0.35, index: 1.6, send: 0.15 }),
    );
    s.noise(t, 0.25, v * 0.1, { bandpass: 2500, sweepTo: 600 });
  },
  'upgrade.done': (s, t, v) => {
    // two bells struck a fifth apart, each with the off-key partial a bell rings with
    [fromD5(0), A5].forEach((f, i) => {
      s.bell(j(f, 0.003), t + i * 0.08, v * 0.7, { dur: 0.75, index: 1.2, ratio: 2.76, send: 0.2 });
      s.bell(j(f * 2.01, 0.003), t + i * 0.08, v * 0.15, { dur: 0.3, index: 0.6, ratio: 2.76 });
    });
    s.noise(t, 0.2, v * 0.08, { bandpass: 6000, sweepTo: 3000, q: 3 });
    s.duck(0.55, 400, 600);
  },
  'train.dispatch': (s, t, v) => {
    // a coupling taking up the slack, and the first puff of steam
    s.tone(j(95, 0.04), 'sine', t, 0.1, v * 0.8, { slideTo: 58, decay: 0.04 });
    s.noise(t, 0.09, v * 0.5, { bandpass: 420, sweepTo: 200, q: 1.2 });
    s.noise(t + 0.06, 0.22, v * 0.2, { pink: true, bandpass: 900, q: 0.8, attack: 0.03 });
    s.noise(t, 0.012, v * 0.4, { bandpass: j(3000, 0.06), q: 1.2 });
    s.tone(j(1700, 0.05), 'triangle', t, 0.03, v * 0.2, { attack: 0.002, decay: 0.02 });
  },
  'train.whistle': horn,
  'train.arrive': (s, t, v, o) => {
    const steam = (o.variant ?? 'steam') === 'steam';
    // brakes: a squeal that sinks as the train slows, and a thump when it stands
    const squeal = j(3200, 0.15);
    s.noise(t, j(0.36, 0.2), v * (steam ? 0.16 : 0.12), {
      bandpass: squeal,
      sweepTo: squeal * (0.5 + Math.random() * 0.3),
      q: 5 + Math.random() * 5,
      attack: 0.05 + Math.random() * 0.08,
    });
    if (Math.random() < 0.5)
      s.noise(t + 0.05, 0.25, v * 0.05, {
        bandpass: j(1500, 0.2),
        sweepTo: 900,
        q: 6,
        attack: 0.08,
      });
    const stop = t + 0.26 + Math.random() * 0.1;
    s.tone(j(62, 0.15), 'sine', stop, 0.09, v * 0.7, { decay: 0.04 + Math.random() * 0.03 });
    s.noise(stop, 0.03, v * 0.15, { bandpass: j(300, 0.2), q: 1.2 });
    // and the steam let go
    // (through a lowpass too: the hiss is air, not glass)
    if (steam)
      s.noise(t + 0.25, 0.9, v * 0.2, { highpass: 2200, lowpass: 6000, attack: 0.05, q: 0.5 });
    else s.noise(t + 0.3, 0.35, v * 0.1, { highpass: 2200, lowpass: 6000, attack: 0.03 });
  },
  'train.load': (s, t, v) => {
    // a crate set down
    s.tone(j(80, 0.05), 'sine', t, 0.07, v * 0.9, { decay: 0.03 });
    s.noise(t, 0.05, v * 0.4, { bandpass: j(500, 0.08), q: 1 });
    // the crate's knock, and the second thump as it settles
    s.tone(j(250, 0.08), 'triangle', t, 0.03, v * 0.3, { attack: 0.002, decay: 0.02 });
    s.noise(t, 0.04, v * 0.4, { bandpass: j(500, 0.08), q: 1.8 });
    s.noise(t, 0.015, v * 0.5, { bandpass: j(1600, 0.08), q: 1.2 });
    s.noise(t, 0.01, v * 0.35, { bandpass: j(3800, 0.08), q: 1.2 });
    const again = t + 0.11 + Math.random() * 0.02;
    s.tone(j(95, 0.06), 'sine', again, 0.05, v * 0.55, { decay: 0.03 });
    s.noise(again, 0.03, v * 0.2, { bandpass: j(620, 0.1), q: 1.5 });
  },
  'train.deliver': (s, t, v) => {
    // goods set down: two soft wooden plucks climbing A then D (the notes of the music), a sack's
    // thud under the first. Lighter and lower than the coin, which only ever means money
    // one of three pairs of the key each time, a little off pitch, a little different in tone
    const [lo, hi] = [
      [A4, fromD5(0)],
      [C5, fromD5(0)],
      [A4, F5],
    ][Math.floor(Math.random() * 3)];
    s.tone(j(80, 0.08), 'sine', t, 0.06, v * 0.5, { decay: 0.03 });
    s.tone(j(lo, 0.025), 'triangle', t, 0.16, v * 0.6, {
      attack: 0.002 + Math.random() * 0.004,
      decay: 0.09 + Math.random() * 0.06,
      lowpass: j(2600, 0.2),
    });
    s.tone(j(lo, 0.025) * 2, 'sine', t, 0.08, v * 0.1 * Math.random(), { decay: 0.06 });
    s.tone(j(hi, 0.025), 'triangle', t + 0.07 + Math.random() * 0.03, 0.22, v * 0.65, {
      attack: 0.002 + Math.random() * 0.004,
      decay: 0.12 + Math.random() * 0.08,
      lowpass: j(2800, 0.2),
      send: 0.08,
    });
  },
  'cash.earn': cash,
  'contract.accept': (s, t, v) => {
    s.tone(j(150, 0.03), 'sine', t, 0.08, v * 0.8, { slideTo: 80 });
    s.noise(t + 0.01, 0.03, v * 0.3, { bandpass: 1200, q: 1 });
    s.bell(A5, t + 0.08, v * 0.4, { dur: 0.3, index: 1.2 });
  },
  'contract.done': (s, t, v) => {
    // D A D, a rising figure on a bell with a low note under it and a shimmer after
    // the biggest moment of the money: a fourth bell an octave up the figure (D A D A), a deeper
    // note under it, the room, and the music stepped well back
    [fromD5(0), A5, D6, fromD5(19)].forEach((f, i) =>
      s.bell(j(f, 0.002), t + i * 0.12, v * (i === 3 ? 0.55 : 0.7), {
        dur: i === 3 ? 0.9 : 0.55,
        index: 1.5,
        floor: 0.4,
        spread: 6,
        send: 0.22,
        partials: [
          [2, 0.2, 0.6],
          [2.76, 0.12, 0.35],
        ],
      }),
    );
    s.tone(D3, 'sine', t + 0.12, 0.8, v * 0.7, { attack: 0.02, decay: 0.3, send: 0.1 });
    s.noise(t + 0.24, 0.4, v * 0.12, {
      highpass: 4000,
      sweepTo: 7000,
      q: 0.8,
      attack: 0.05,
      send: 0.2,
    });
    s.duck(0.4, 1200, 700);
  },
  'contract.fail': (s, t, v) => {
    // two low soft notes, A then F: sad, not punishing
    [A3, F3].forEach((f, i) => {
      s.tone(f, 'sine', t + i * 0.18, 0.28, v * 0.55, { attack: 0.01, decay: 0.25, lowpass: 700 });
      s.tone(f, 'triangle', t + i * 0.18, 0.28, v * 0.25, {
        attack: 0.01,
        decay: 0.25,
        lowpass: 700,
        detune: 5,
      });
    });
  },
  'gacha.pull': (s, t, v) => {
    s.noise(t, 0.45, v * 0.5, { bandpass: 300, sweepTo: 3200, q: 2 });
    s.tone(220, 'sine', t, 0.45, v * 0.2, { slideTo: 880 });
  },
  'gacha.reveal': (s, t, v) => {
    s.bell(j(E6, 0.01), t, v * 0.5, { dur: 0.18, index: 1.2 });
    s.bell(j(E6 * 1.5, 0.01), t + 0.04, v * 0.3, { dur: 0.15, index: 1 });
    s.noise(t, 0.02, v * 0.15, { highpass: 5000 });
  },
  'gacha.ssr': (s, t, v) => {
    [fromD5(0), F5, A5, C6, E6].forEach((f, i) => {
      s.bell(j(f, 0.002), t + i * 0.08, v * 0.65, { dur: 0.55, index: 1.6, send: 0.25 });
      s.tone(f * 2, 'sine', t + i * 0.08, 0.3, v * 0.1, { decay: 0.3 });
    });
    s.noise(t + 0.3, 0.6, v * 0.18, { bandpass: 4000, sweepTo: 800, send: 0.2 });
    s.duck(0.55, 600, 700);
  },
  'tier.up': (s, t, v) => {
    // the age stinger: a pad that opens, a bell figure over it, a Dm9 held with the room, and a
    // low drum on the downbeat
    for (const cents of [-8, 8])
      s.tone(D3, 'sawtooth', t, 0, v * 0.2, {
        attack: 0.6,
        hold: 1.2,
        decay: 0.8,
        detune: cents,
        lowpass: 300,
        lowpassTo: 2400,
        send: 0.2,
      });
    s.tone(j(90, 0.02), 'sine', t, 0.35, v * 0.9, { slideTo: 55, decay: 0.1 });
    s.noise(t, 0.12, v * 0.2, { bandpass: 200, q: 0.8 });
    [fromD5(0), F5, A5, C6, D6].forEach((f, i) =>
      s.bell(f, t + 0.2 + i * 0.14, v * 0.55, { dur: 0.7, index: 1.5, send: 0.3 }),
    );
    [D4, F4, A4, C5, E5].forEach((f) =>
      s.tone(f, 'triangle', t + 0.9, 0, v * 0.22, {
        attack: 0.12,
        hold: 1.4,
        decay: 0.7,
        lowpass: 2200,
        send: 0.3,
      }),
    );
    s.duck(0.4, 2500, 800);
  },
  'land.buy': (s, t, v) => {
    // a short motif of its own: A then D, on a bell, with a deed-stamp under the first
    s.tone(j(120, 0.03), 'sine', t, 0.07, v * 0.6, { slideTo: 70 });
    s.bell(A4, t, v * 0.6, { dur: 0.4, index: 1.6, send: 0.2 });
    s.bell(fromD5(0), t + 0.14, v * 0.7, { dur: 0.7, index: 1.6, send: 0.25 });
    s.duck(0.55, 400, 600);
  },
  'contract.offer': (s, t, v) => {
    // two quiet rising bells, A then D: something is waiting, nothing is wrong
    s.bell(j(A5, 0.003), t, v * 0.5, {
      dur: 0.35,
      index: 1.2,
      send: 0.15,
      partials: [[2, 0.2, 0.5]],
    });
    s.bell(j(D6, 0.003), t + 0.13, v * 0.55, {
      dur: 0.5,
      index: 1.2,
      send: 0.2,
      partials: [[2, 0.2, 0.5]],
    });
  },
  'train.stuck': (s, t, v) => {
    // a soft low two-tone, A then F, sinking: a train that cannot go on, never an alarm
    [A3, F3].forEach((f, i) => {
      s.tone(j(f, 0.01), 'triangle', t + i * 0.2, 0.2, v * 0.6, {
        attack: 0.01,
        decay: 0.2,
        lowpass: 900,
      });
      s.tone(f * 2, 'sine', t + i * 0.2, 0.15, v * 0.12, { attack: 0.01, decay: 0.15 });
    });
  },
  'day.break': (s, t, v) => {
    // a wind chime at dawn: D A E over a long tail, each a little off the beat
    [fromD5(0), A5, E6].forEach((f, i) =>
      s.bell(j(f, 0.003), t + i * (0.32 + Math.random() * 0.12), v * (0.5 - 0.08 * i), {
        dur: 1.6,
        index: 0.9,
        send: 0.35,
        spread: 6,
        partials: [
          [2.76, 0.15, 0.5],
          [5.4, 0.06, 0.25],
        ],
      }),
    );
  },
  'milestone.first': (s, t, v, o) => {
    // a short bell figure of the key, once in a save: each first has its own
    const figures = [
      [0, 3, 7],
      [0, 7, 12],
      [0, 7, 12, 19],
      [-5, 0, 7],
      // 4, 5: stock up, ten and twenty-five deliveries in; 6-8: a thousand, ten, a hundred thousand earned
      [0, 4, 7],
      [0, 4, 7, 12],
      [0, 7, 9],
      [0, 7, 9, 12, 16],
      [-5, 0, 7, 12, 16, 19],
      // 9: five contracts done
      [0, 3, 7, 12, 15],
      // 10: an age is ready (kinds from AGE_READY_KIND up, one for each age): an open rising fifth and fourth
      [0, 7, 12, 17, 19],
    ];
    const kind = (o.kind ?? 0) >= AGE_READY_KIND ? 10 : Math.max(0, Math.min(9, o.kind ?? 0));
    figures[kind].forEach((n, i) =>
      s.bell(j(J(n), 0.002), t + i * 0.13, v * 0.7, {
        dur: 0.6 + 0.1 * i,
        index: 1.5,
        floor: 0.4,
        spread: 6,
        send: 0.22,
        partials: [
          [2, 0.2, 0.6],
          [2.76, 0.12, 0.35],
        ],
      }),
    );
    s.noise(t + 0.2, 0.5, v * 0.1, {
      highpass: 5000,
      sweepTo: 8000,
      q: 0.8,
      attack: 0.04,
      send: 0.2,
    });
    s.duck(0.6, 600, 600);
  },
  'train.goods': (s, t, v) => {
    // goods waiting: two soft wooden taps, the second a fourth higher
    s.tone(j(J(7), 0.003), 'triangle', t, 0.1, v * 0.7, { attack: 0.003, decay: 0.07, send: 0.1 });
    s.noise(t, 0.012, v * 0.2, { bandpass: 2200, q: 1.5 });
    s.tone(j(J(12), 0.003), 'triangle', t + 0.16, 0.12, v * 0.6, {
      attack: 0.003,
      decay: 0.08,
      send: 0.1,
    });
  },
  'game.bankrupt': (s, t, v) => {
    // three sinking notes, A F D, left to ring in the room
    [A3, F3, D3].forEach((f, i) =>
      s.tone(f, 'sine', t + i * 0.5, 0.7, v * 0.7, { attack: 0.03, decay: 0.7, send: 0.5 }),
    );
    s.tone(D3 / 2, 'sine', t + 1, 1.2, v * 0.4, { attack: 0.1, decay: 0.8, send: 0.4 });
  },
};

/**
 * The trim of each recipe in dB, so its measured RMS at the default volume lands on its row of
 * `TARGET_RMS_DB`. Set from the offline render (`audio-fix/render.mjs`); a recipe that changes
 * is rendered again and its row follows.
 */
export const SYNTH_TRIM_DB: Record<SoundEvent, number> = {
  'ui.click': 11.0,
  'ui.tool': 11.4,
  'ui.open': 6,
  'ui.close': 4.8,
  'ui.lowfunds': -6,
  'build.place': 1.0,
  'build.remove': 12.5,
  'build.invalid': -2.2,
  'station.upgrade': -5.5,
  'upgrade.done': -4,
  'train.dispatch': 7.5,
  'train.whistle': 0,
  'train.arrive': -0.5,
  'train.load': -2.2,
  'train.goods': 0,
  'train.deliver': -3.9,
  'cash.earn': 1.1,
  'contract.accept': -1.3,
  'contract.done': -2.9,
  'contract.fail': -7.5,
  'gacha.pull': 3.7,
  'gacha.reveal': 1,
  'gacha.ssr': -5,
  'tier.up': -2.6,
  'land.buy': -2.3,
  'game.bankrupt': -8.2,
  'contract.offer': -4.3,
  'train.stuck': -5,
  'day.break': -6.4,
  'milestone.first': -3,
};
