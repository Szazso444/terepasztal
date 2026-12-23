import type { SoundEvent } from './audio';
import type { Synth } from './synth';
import { fromD5, jitter, payoutTier, streakFreq, streakHasFifth, type SfxOpts } from './soundMath';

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

/** A horn: what the locomotive sounds like, and how long (a departure's toot, an arrival's call). */
function horn(s: Synth, t: number, vIn: number, o: SfxOpts) {
  const kind = o.variant ?? 'steam';
  // each voice is trimmed to the same loudness: a saw chime is far hotter than a soft chirp
  const v = vIn * { steam: 0.17, diesel: 0.25, electric: 0.23, magnetic: 0.75 }[kind];
  const long = o.mode === 'arrive';
  if (kind === 'steam') {
    // a chime whistle: three tuned tubes (D F A, a minor chord), each a saw and a square through a
    // narrow bandpass, breath on top, a little vibrato once it is going
    const toots = long
      ? [[0, 0.62]]
      : [
          [0, 0.13],
          [0.2, 0.17],
        ];
    for (const [at, hold] of toots) {
      for (const f of [293.7, 349.2, 440]) {
        const ff = j(f, 0.004);
        s.tone(ff, 'sawtooth', t + at, 0, v * 0.55, {
          attack: long ? 0.07 : 0.035,
          hold,
          decay: long ? 0.28 : 0.1,
          bandpass: ff,
          q: 9,
          lowpass: 2600,
          vibrato: ff * 0.004,
          vibratoRate: 5.5,
          send: 0.2,
        });
        s.tone(ff, 'square', t + at, 0, v * 0.17, {
          attack: long ? 0.07 : 0.035,
          hold,
          decay: long ? 0.28 : 0.1,
          bandpass: ff,
          q: 9,
          send: 0.2,
        });
      }
      s.noise(t + at, hold + 0.1, v * 0.07, { bandpass: 2500, q: 5, attack: 0.05, send: 0.1 });
    }
  } else if (kind === 'diesel') {
    // a two-tone horn, the pair slightly apart so it beats
    const hold = long ? 0.75 : 0.32;
    for (const f of [311, 392]) {
      for (const cents of [-5, 5]) {
        s.tone(j(f, 0.003), 'square', t, 0, v * 0.2, {
          attack: 0.025,
          hold,
          decay: 0.12,
          detune: cents,
          lowpass: 1800,
          send: 0.08,
        });
      }
    }
  } else if (kind === 'electric') {
    // shorter and cleaner: two sines a major third apart with a third harmonic
    const hold = long ? 0.4 : 0.2;
    for (const f of [523, 659]) {
      s.tone(j(f, 0.003), 'sine', t, 0, v * 0.45, { attack: 0.015, hold, decay: 0.1, send: 0.1 });
      s.tone(f * 3, 'sine', t, 0, v * 0.09, { attack: 0.015, hold, decay: 0.1 });
    }
  } else {
    // magnetic: a soft rising chirp, nothing like a bell or a horn
    s.tone(j(660, 0.01), 'sine', t, long ? 0.45 : 0.25, v * 0.5, {
      attack: 0.04,
      slideTo: 990,
      decay: 0.2,
      lowpass: 2200,
      send: 0.2,
    });
    s.tone(j(1320, 0.01), 'sine', t + 0.03, long ? 0.4 : 0.2, v * 0.14, {
      attack: 0.04,
      slideTo: 1980,
      decay: 0.2,
      send: 0.2,
    });
  }
}

/** Coins of one delivery: a bell on the streak's rung, bigger payouts add voices. */
function cash(s: Synth, t: number, v: number, o: SfxOpts) {
  const streak = Math.max(1, o.streak ?? 1);
  const tier = payoutTier(o.amount ?? 0);
  const f = j(streakFreq(streak), 0.002);
  s.bell(f, t, v * 0.8, { dur: 0.6, index: 2.2, ratio: 3.5, send: tier > 0 ? 0.18 : 0.08 });
  // the strike: a bright 8 ms tick on the bell
  s.noise(t, 0.008, v * 0.18, { highpass: 6000 });
  if (streakHasFifth(streak)) s.bell(f * 1.5, t + 0.01, v * 0.4, { dur: 0.5, index: 1.6 });
  if (tier >= 1) {
    s.bell(f * 2, t, v * 0.3, { dur: 0.55, index: 1.4 });
    s.bell(f * 1.5, t + 0.09, v * 0.4, { dur: 0.6, index: 1.8, send: 0.18 });
  }
  if (tier >= 2) {
    // a full chord D A D F, low and round, with the room
    [D4, A4, fromD5(0), F5].forEach((c, i) =>
      s.tone(c, 'triangle', t + 0.02 * i, 0.8, v * 0.3, {
        attack: 0.02,
        decay: 0.6,
        lowpass: 2400,
        send: 0.25,
      }),
    );
  }
  if (tier >= 1 || streak >= 4) s.duck(0.55, 400, 600);
}

export const RECIPES: Record<SoundEvent, Recipe> = {
  'ui.click': (s, t, v) => {
    s.tone(j(2100, 0.04), 'triangle', t, 0.025, v * 0.5, { attack: 0.002, decay: 0.012 });
    s.noise(t, 0.012, v * 0.35, { bandpass: j(3500, 0.05), q: 1.2 });
  },
  'ui.tool': (s, t, v) => {
    // a soft wooden tick
    s.tone(j(1100, 0.04), 'sine', t, 0.02, v * 0.6, { attack: 0.002, decay: 0.02 });
    s.noise(t, 0.015, v * 0.35, { bandpass: 600, q: 1 });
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
    s.tone(j(110, 0.03) * p, 'sine', t, 0.12, v * 0.9, { slideTo: 60 * p, decay: 0.05 });
    s.noise(t, 0.05, v * 0.4, { bandpass: 1200 * p });
    // a woody knock so a long drag reads as sleepers going down rather than a hum
    s.tone(j(380, 0.04) * p, 'triangle', t, 0.025, v * 0.18, { attack: 0.002, decay: 0.02 });
  },
  'build.remove': (s, t, v) => {
    s.tone(j(320, 0.03), 'sawtooth', t, 0.16, v * 0.35, { slideTo: 90, lowpass: 900 });
    s.noise(t + 0.02, 0.12, v * 0.3, { bandpass: 700, sweepTo: 200 });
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
  },
  'train.whistle': horn,
  'train.arrive': (s, t, v, o) => {
    const steam = (o.variant ?? 'steam') === 'steam';
    // brakes: a squeal that sinks as the train slows, and a thump when it stands
    s.noise(t, 0.36, v * (steam ? 0.16 : 0.12), {
      bandpass: j(3200, 0.04),
      sweepTo: 2200,
      q: 8,
      attack: 0.09,
    });
    s.tone(j(62, 0.04), 'sine', t + 0.3, 0.09, v * 0.7, { decay: 0.05 });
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
  },
  'train.deliver': (s, t, v) => {
    // goods set down: two soft wooden plucks climbing A then D (the notes of the music), a sack's
    // thud under the first. Lighter and lower than the coin, which only ever means money
    s.tone(j(80, 0.05), 'sine', t, 0.06, v * 0.5, { decay: 0.03 });
    s.tone(j(A4, 0.003), 'triangle', t, 0.16, v * 0.6, {
      attack: 0.004,
      decay: 0.12,
      lowpass: 2600,
    });
    s.tone(j(fromD5(0), 0.003), 'triangle', t + 0.08, 0.22, v * 0.65, {
      attack: 0.004,
      decay: 0.16,
      lowpass: 2800,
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
    [fromD5(0), A5, D6].forEach((f, i) =>
      s.bell(j(f, 0.002), t + i * 0.12, v * 0.7, { dur: 0.5, index: 1.5, send: 0.2 }),
    );
    s.tone(D3, 'sine', t + 0.12, 0.5, v * 0.5, { attack: 0.02, decay: 0.2 });
    s.noise(t + 0.24, 0.4, v * 0.12, {
      highpass: 4000,
      sweepTo: 7000,
      q: 0.8,
      attack: 0.05,
      send: 0.2,
    });
    s.duck(0.55, 500, 600);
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
  'ui.click': 7.9,
  'ui.tool': 5.3,
  'ui.open': 2.5,
  'ui.close': -1.2,
  'ui.lowfunds': -6,
  'build.place': -2.2,
  'build.remove': 8.5,
  'build.invalid': -2.2,
  'station.upgrade': -5.5,
  'upgrade.done': -4,
  'train.dispatch': 3.3,
  'train.whistle': 0,
  'train.arrive': -0.5,
  'train.load': -0.6,
  'train.deliver': -3.9,
  'cash.earn': 1.1,
  'contract.accept': -1.3,
  'contract.done': -2.9,
  'contract.fail': -7.5,
  'gacha.pull': 3.7,
  'gacha.reveal': 1,
  'gacha.ssr': -5,
  'tier.up': -5.1,
  'land.buy': -2.3,
  'game.bankrupt': -8.2,
};
