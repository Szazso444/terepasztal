import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// imported for real, with no vi.mock: loading the audio modules must not need a browser
import { audio, MUSIC_FADE_MS, sfx, SOUND_EVENTS } from './audio';
import { Ambience } from './ambience';
import { Synth } from './synth';
import {
  AGE_MUSIC,
  MUSIC_TRACKS,
  GENERAL_TRACKS,
  STEAM_TRACKS,
  musicForAge,
  trackTitle,
} from './musicPlaylist';
import { Rng } from './rng';
import { forAll, shrinkArray } from '../testing/property';

type Listener = () => void;

/** An event target that records its listeners by type. */
function target() {
  const listeners = new Map<string, Listener[]>();
  const addEventListener = vi.fn((type: string, fn: Listener) => {
    listeners.set(type, [...(listeners.get(type) ?? []), fn]);
  });
  const fire = (type: string) => (listeners.get(type) ?? []).forEach((fn) => fn());
  return { addEventListener, fire, types: () => addEventListener.mock.calls.map((c) => c[0]) };
}

/** Just enough of an AudioContext for the synth's master bus and the ambience beds. */
function fakeContext() {
  const gains: {
    gain: { setTargetAtTime: ReturnType<typeof vi.fn> };
    connect: ReturnType<typeof vi.fn>;
  }[] = [];
  const param = () => ({
    value: 0,
    setTargetAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    gain: param(),
    frequency: param(),
    Q: param(),
    pan: param(),
    detune: param(),
    playbackRate: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    reduction: 0,
    type: '',
    buffer: null,
    loop: false,
    onended: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  });
  const ctx = {
    state: 'running',
    currentTime: 1,
    sampleRate: 16,
    destination: {},
    resume: () => Promise.resolve(),
    createGain: () => {
      const gain = node();
      gains.push(gain);
      return gain;
    },
    createBiquadFilter: node,
    createBufferSource: node,
    createOscillator: node,
    createStereoPanner: node,
    createDynamicsCompressor: node,
    createConvolver: node,
    createBuffer: (_channels: number, length: number) => ({
      length,
      getChannelData: () => new Float32Array(length),
    }),
  };
  return { ctx: ctx as unknown as AudioContext, gains };
}

/**
 * A music element that loads and plays without a network. It counts as playing from its `play()`
 * call to its next `pause()`; a `play()` while another element is playing is recorded as an overlap.
 */
class FakeAudio {
  static made: FakeAudio[] = [];
  static overlaps = 0;
  /** an element says it is playing as soon as it is asked to; a test can hold that back */
  static autoPlaying = true;
  loop = true;
  preload = '';
  volume = 1;
  playing = false;
  ended = false;
  /** An element is paused until its `play()` and again after its next `pause()`. */
  get paused() {
    return !this.playing;
  }
  addEventListener = vi.fn();
  load = vi.fn();
  removeAttribute = vi.fn();
  pause = vi.fn(() => {
    this.playing = false;
  });
  play = vi.fn(() => {
    if (FakeAudio.made.some((el) => el !== this && el.playing)) FakeAudio.overlaps++;
    this.playing = true;
    if (FakeAudio.autoPlaying) fire(this, 'playing');
    return Promise.resolve();
  });
  constructor(readonly src: string) {
    FakeAudio.made.push(this);
  }
}

/** A tab's `sessionStorage`. Node has one too, which would carry one test's track to the next. */
function fakeSession() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  };
}

/** Fire the listeners a fake element registered for an event. */
function fire(el: FakeAudio, type: string) {
  for (const [t, fn] of el.addEventListener.mock.calls as [string, Listener][])
    if (t === type) fn();
}

beforeEach(() => vi.stubGlobal('sessionStorage', fakeSession()));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
  FakeAudio.made = [];
  FakeAudio.overlaps = 0;
  FakeAudio.autoPlaying = true;
});

describe('audio outside a browser', () => {
  it('plays every event, applies the music and updates the ambience without a window', () => {
    // the point of the test: none of these exist under Node
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
    expect(typeof Audio).toBe('undefined');
    expect(() => sfx('train.arrive')).not.toThrow();
    for (const name of SOUND_EVENTS) expect(() => sfx(name)).not.toThrow();
    expect(() => audio.applyMusic()).not.toThrow();
    expect(() => audio.updateAmbience(0, 0)).not.toThrow();
    expect(() => audio.updateAmbience(1, 1)).not.toThrow();
  });

  it('holds, preloads and starts the music without a window or Audio', async () => {
    vi.resetModules();
    const fresh = await import('./audio');
    expect(() => {
      fresh.audio.hold();
      fresh.audio.preload();
      fresh.audio.startMusic();
      fresh.audio.applyMusic();
    }).not.toThrow();
  });

  it('runs the ambience beds against a context with no document', () => {
    const { ctx, gains } = fakeContext();
    const ambience = new Ambience();
    expect(() => ambience.update(ctx, 0.5, 0.25, 0, 0)).not.toThrow();
    // the beds rise to their volumes: nothing counts as hidden without a document
    expect(gains[0].gain.setTargetAtTime).toHaveBeenLastCalledWith(1, 1, 0.2);
    expect(gains[1].gain.setTargetAtTime).toHaveBeenLastCalledWith(0.5, 1, 0.2);
    expect(gains[2].gain.setTargetAtTime).toHaveBeenLastCalledWith(0.25, 1, 0.2);
  });

  it('keeps the rain a soft wash that follows the weather: dry is silent, a downpour is capped', () => {
    const { ctx, gains } = fakeContext();
    const ambience = new Ambience();
    ambience.update(ctx, 0.5, 0.5, 0, 0);
    const rainBed = gains[5];
    expect(rainBed.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 1, 0.8);
    ambience.update(ctx, 0.5, 0.5, 1, 0);
    const [level] = rainBed.gain.setTargetAtTime.mock.lastCall as number[];
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThanOrEqual(0.1);
    // it is Weather's, so Weather at 0 silences it
    expect(rainBed.connect).toHaveBeenCalledWith(gains[1]);
  });

  it('blows the wind up in a storm and gives it two bands that breathe', () => {
    const { ctx, gains } = fakeContext();
    const lfos = vi.spyOn(ctx, 'createOscillator');
    const ambience = new Ambience();
    ambience.update(ctx, 0.5, 0, 0, 0, 0);
    expect(lfos).toHaveBeenCalledTimes(2);
    const calm = gains[3].gain.setTargetAtTime.mock.lastCall![0] as number;
    ambience.update(ctx, 0.5, 0, 0, 0, 1);
    expect(gains[3].gain.setTargetAtTime.mock.lastCall![0] as number).toBeGreaterThan(calm);
  });

  it('sends the wind through Weather and the calls through Environment, each alone', () => {
    const { ctx, gains } = fakeContext();
    const calls = vi.spyOn(ctx, 'createOscillator');
    const ambience = new Ambience();
    ambience.update(ctx, 0.5, 0, 0, 0);
    // Environment off: no call is made (the two oscillators are the wind's slow breathing)
    expect(calls).toHaveBeenCalledTimes(2);
    const [out, weather, environment, wind] = gains;
    expect(weather.connect).toHaveBeenCalledWith(out);
    expect(environment.connect).toHaveBeenCalledWith(out);
    expect(wind.connect).toHaveBeenCalledWith(weather);
    ambience.update(ctx, 0, 0.5, 0, 0);
    expect(calls.mock.calls.length).toBeGreaterThan(2);
    expect(weather.gain.setTargetAtTime).toHaveBeenLastCalledWith(0, 1, 0.2);
  });

  it('plays nothing inside `silently`, and plays again after it', async () => {
    vi.resetModules();
    const fresh = await import('./audio');
    const { Synth: FreshSynth } = await import('./synth');
    const play = vi.spyOn(FreshSynth.prototype, 'play').mockImplementation(() => {});
    expect(fresh.silently(() => (fresh.sfx('build.place'), 7))).toBe(7);
    expect(() =>
      fresh.silently(() => {
        throw new Error('laying failed');
      }),
    ).toThrow();
    expect(play).not.toHaveBeenCalled();
    fresh.sfx('build.place');
    expect(play).toHaveBeenCalledOnce();
  });
});

describe('audio in a browser', () => {
  it('adds the gesture listeners once, on first use rather than at import', async () => {
    const win = target();
    vi.stubGlobal('window', { addEventListener: win.addEventListener });
    vi.resetModules();
    const fresh = await import('./audio');
    expect(win.addEventListener).not.toHaveBeenCalled();
    fresh.audio.applyMusic();
    expect(win.types()).toEqual(['pointerdown', 'keydown']);
    fresh.audio.applyMusic();
    fresh.audio.updateAmbience(0, 0);
    fresh.sfx('ui.click');
    expect(win.types()).toEqual(['pointerdown', 'keydown']);
  });

  it.each(['pointerdown', 'keydown'])(
    'the first %s after boot unlocks the bus and starts the music',
    async (gesture) => {
      const win = target();
      const { ctx } = fakeContext();
      vi.stubGlobal('window', {
        addEventListener: win.addEventListener,
        AudioContext: function () {
          return ctx;
        },
      });
      vi.stubGlobal('Audio', FakeAudio);
      vi.resetModules();
      const fresh = await import('./audio');
      fresh.audio.applyMusic(); // what boot does
      expect(FakeAudio.made).toHaveLength(0);
      win.fire(gesture);
      expect(FakeAudio.made.map((el) => el.src)).toEqual([STEAM_TRACKS[0]]);
      expect(FakeAudio.made[0].play).toHaveBeenCalled();
    },
  );

  /** The bus after a fresh import, with `sets` as the ages' own sets and a fake music element. */
  async function musicBus(sets: Record<string, string[]>) {
    const win = target();
    const { ctx } = fakeContext();
    const setInterval = vi.fn(() => 1); // the synth loop's scheduler, when every file has failed
    vi.stubGlobal('window', {
      addEventListener: win.addEventListener,
      setInterval,
      AudioContext: function () {
        return ctx;
      },
    });
    vi.stubGlobal('Audio', FakeAudio);
    vi.useFakeTimers();
    // the playlist shuffles its rounds with Math.random: a fixed stream gives the same order on
    // every run (afterEach restores it)
    const shuffle = new Rng(285);
    vi.spyOn(Math, 'random').mockImplementation(() => shuffle.next());
    vi.resetModules();
    const playlist = await import('./musicPlaylist');
    const fresh = await import('./audio');
    Object.assign(playlist.AGE_MUSIC, sets);
    return {
      win,
      ctx,
      setInterval,
      playlist,
      bus: fresh.audio,
      sfx: fresh.sfx,
      srcs: () => FakeAudio.made.map((el) => el.src),
      playing: () => FakeAudio.made.filter((el) => el.playing),
      /** The music elements, which the sound-effect probes made through `Audio` are not. */
      music: () => FakeAudio.made.filter((el) => el.src.includes('/music/')),
    };
  }

  const steam = ['/assets/audio/music/steam/a.mp3', '/assets/audio/music/steam/b.mp3'];
  const diesel = ['/assets/audio/music/diesel/a.mp3', '/assets/audio/music/diesel/b.mp3'];
  const electric = ['/assets/audio/music/electric/a.mp3'];

  /** A bus that has been unlocked and plays the first steam track at the default volumes. */
  async function steamPlaying() {
    const rig = await musicBus({ steam, diesel, electric });
    rig.bus.applyMusic(); // what boot does
    rig.bus.setAge('steam'); // what applySave does
    rig.win.fire('pointerdown');
    expect(rig.srcs()).toEqual([steam[0]]);
    return { ...rig, old: FakeAudio.made[0] };
  }

  /** Move the clock on in `step` ms timer steps, running `check` after each one. */
  function run(ms: number, check: (elapsed: number) => void, step = 10) {
    for (let elapsed = step; elapsed <= ms; elapsed += step) {
      vi.advanceTimersByTime(step);
      check(elapsed);
    }
  }

  it('selects the age before the gesture and plays the same set on when it is chosen again', async () => {
    const { bus, win, srcs } = await musicBus({ steam, diesel });
    bus.applyMusic(); // what boot does
    bus.setAge('steam'); // what applySave does
    expect(FakeAudio.made).toHaveLength(0);
    win.fire('pointerdown');
    expect(srcs()).toEqual([steam[0]]);
    bus.setAge('steam');
    expect(srcs()).toEqual([steam[0]]);
    vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
    expect(srcs()).toEqual([steam[0]]);
    expect(FakeAudio.made[0].pause).not.toHaveBeenCalled();
  });

  it('keeps the fade between three and five seconds', () => {
    expect(MUSIC_FADE_MS).toBeGreaterThanOrEqual(3000);
    expect(MUSIC_FADE_MS).toBeLessThanOrEqual(5000);
  });

  /** The level an element is set to, as a share of the level the music has at rest. */
  const share = (el: FakeAudio, level: number) => el.volume / level;

  it('crossfades into the new set: both play, the old one falling and the new one rising at equal power', async () => {
    const { bus, old, srcs, playing } = await steamPlaying();
    const level = old.volume;
    expect(level).toBe(bus.master * bus.music);

    bus.setAge('diesel');
    // the new set's first track starts at once, and is heard from nothing
    expect(srcs()).toEqual([steam[0], diesel[0]]);
    const next = FakeAudio.made[1];
    expect(playing()).toEqual([old, next]);
    expect(FakeAudio.overlaps).toBe(1);
    expect(bus.playlist.tracks).toEqual(diesel);
    expect(bus.playlist.current).toBe(0);

    let earlier = { out: 1, in: 0 };
    run(MUSIC_FADE_MS - 50, () => {
      const out = share(old, level);
      const into = share(next, level);
      // the power is constant all along: no dip, no doubling
      expect(out ** 2 + into ** 2).toBeCloseTo(1, 5);
      expect(out).toBeLessThanOrEqual(earlier.out + 1e-9);
      expect(into).toBeGreaterThanOrEqual(earlier.in - 1e-9);
      earlier = { out, in: into };
      expect(playing()).toEqual([old, next]);
      expect(old.pause).not.toHaveBeenCalled();
    });
    expect(earlier.out).toBeLessThan(0.1);
    expect(earlier.in).toBeGreaterThan(0.99);
    vi.advanceTimersByTime(100);
    // over: the old track stopped and gave up its file, the new one is at the full level
    expect(old.pause).toHaveBeenCalledTimes(1);
    expect(old.removeAttribute).toHaveBeenCalledWith('src');
    expect(playing()).toEqual([next]);
    expect(next.volume).toBe(level);
    expect(srcs()).toEqual([steam[0], diesel[0]]);
  });

  it('shows the title of the track that is heard: the old one until the new one starts', async () => {
    const { bus, old } = await steamPlaying();
    expect(bus.view.title).toBe(null); // the fake sets have no titles: the real ones follow
    FakeAudio.autoPlaying = false;
    const before = bus.view;
    bus.setAge('diesel');
    expect(bus.view.title).toBe(before.title);
    FakeAudio.autoPlaying = true;
    fire(FakeAudio.made[1], 'playing');
    expect(old.playing).toBe(true);
    vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
    expect(bus.view.title).toBe(null);
  });

  it('shows the real titles across an age change on the real sets', async () => {
    const { bus, win, playlist } = await musicBus({});
    bus.applyMusic();
    win.fire('pointerdown');
    expect(bus.view.title).toBe('Whisper Wheel');
    FakeAudio.autoPlaying = false;
    bus.setAge('diesel');
    expect(bus.view.title).toBe('Whisper Wheel'); // still the one heard
    FakeAudio.autoPlaying = true;
    fire(FakeAudio.made[1], 'playing');
    expect(bus.view.title).toBe('Pastoral Pulse');
    expect(FakeAudio.made[1].src).toBe(playlist.GENERAL_TRACKS[0]);
    vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
    expect(bus.view.title).toBe('Pastoral Pulse');
  });

  it('takes the middle of the fade at a level each, so neither track is silent there', async () => {
    const { bus, old } = await steamPlaying();
    const level = old.volume;
    bus.setAge('diesel');
    vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
    expect(share(old, level)).toBeCloseTo(Math.SQRT1_2, 1);
    expect(share(FakeAudio.made[1], level)).toBeCloseTo(Math.SQRT1_2, 1);
  });

  it('keeps the old track at its full level until the new one is heard', async () => {
    const { bus, old, playing } = await steamPlaying();
    const level = old.volume;
    FakeAudio.autoPlaying = false; // a file that is slow to start
    bus.setAge('diesel');
    const next = FakeAudio.made[1];
    vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
    expect(old.volume).toBe(level);
    expect(next.volume).toBe(0);
    expect(old.playing).toBe(true);
    FakeAudio.autoPlaying = true;
    fire(next, 'playing');
    vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
    expect(old.volume).toBeLessThan(level);
    expect(next.volume).toBeGreaterThan(0);
    vi.advanceTimersByTime(MUSIC_FADE_MS);
    expect(playing()).toEqual([next]);
    expect(next.volume).toBe(level);
  });

  it('puts the duck of a reward over both tracks of the fade, the age-up sound being one', async () => {
    const { bus, old } = await steamPlaying();
    const level = old.volume;
    bus.setAge('diesel');
    const next = FakeAudio.made[1];
    vi.advanceTimersByTime(MUSIC_FADE_MS / 4);
    bus.duck(0.5, 400, 200);
    vi.advanceTimersByTime(100); // held at the depth
    const duck = 0.5;
    expect(old.volume ** 2 + next.volume ** 2).toBeCloseTo((level * duck) ** 2, 4);
    vi.advanceTimersByTime(2000); // the duck has let go, the fade goes on
    const out = share(old, level);
    const into = share(next, level);
    expect(out ** 2 + into ** 2).toBeCloseTo(1, 4);
  });

  describe('the nodes of a music element in the bus', () => {
    /** A steam track playing through a context that can take an element into the bus. */
    async function routed() {
      const rig = await musicBus({ steam, diesel, electric });
      const sources: { el: unknown; connect: unknown; disconnect: ReturnType<typeof vi.fn> }[] = [];
      const gains: { disconnect: ReturnType<typeof vi.fn> }[] = [];
      Object.assign(rig.ctx, {
        createMediaElementSource: (el: unknown) => {
          const source = {
            el,
            connect: vi.fn((gain: { disconnect: ReturnType<typeof vi.fn> }) => {
              // the bus reads the clock off the gain it ramps
              gains.push(Object.assign(gain, { context: rig.ctx }));
            }),
            disconnect: vi.fn(),
          };
          sources.push(source);
          return source;
        },
      });
      rig.bus.applyMusic();
      rig.bus.setAge('steam');
      rig.win.fire('pointerdown');
      expect(sources.map((s) => s.el)).toEqual([FakeAudio.made[0]]);
      /** which of the elements' node pairs are still connected */
      const attached = () =>
        sources
          .filter(
            (s, i) => !s.disconnect.mock.calls.length || !gains[i].disconnect.mock.calls.length,
          )
          .map((s) => s.el);
      return { ...rig, sources, attached };
    }

    it('are disconnected when a track is let go, so only the one playing stays', async () => {
      const { bus, sources, attached, music } = await routed();
      bus.forward();
      bus.forward();
      fire(music()[2], 'ended');
      expect(sources).toHaveLength(4);
      expect(attached()).toEqual([music()[3]]);
    });

    it('stay on both tracks of a crossfade, and leave with the old one', async () => {
      const { bus, attached, music } = await routed();
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
      expect(attached()).toEqual(music());
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(attached()).toEqual([music()[1]]);
    });
  });

  describe('during the crossfade', () => {
    it('follows the volume sliders on both tracks', async () => {
      const { bus, old } = await steamPlaying();
      bus.setAge('diesel');
      const next = FakeAudio.made[1];
      vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
      bus.music = 0.2;
      bus.applyMusic();
      const level = bus.master * 0.2;
      expect(old.volume ** 2 + next.volume ** 2).toBeCloseTo(level ** 2, 4);
      bus.unlock();
      fire(next, 'canplay');
      expect(FakeAudio.made).toHaveLength(2);
    });

    it('ends on a pause: one track is left, at the full level, and it resumes alone', async () => {
      const { bus, old, playing } = await steamPlaying();
      const level = old.volume;
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS / 4);
      bus.togglePause();
      const next = FakeAudio.made[1];
      expect(playing()).toEqual([]);
      expect(old.removeAttribute).toHaveBeenCalledWith('src');
      expect(next.volume).toBe(level);
      vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
      expect(playing()).toEqual([]);
      expect(next.volume).toBe(level);
      bus.togglePause();
      expect(playing()).toEqual([next]);
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(playing()).toEqual([next]);
      expect(next.volume).toBe(level);
    });

    it.each(['master', 'music'] as const)(
      'ends on %s at 0, and plays on alone when it returns',
      async (knob) => {
        const { bus, old, playing } = await steamPlaying();
        bus.setAge('diesel');
        vi.advanceTimersByTime(MUSIC_FADE_MS / 4);
        bus[knob] = 0;
        bus.applyMusic();
        expect(playing()).toEqual([]);
        expect(old.removeAttribute).toHaveBeenCalledWith('src');
        vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
        bus[knob] = 0.5;
        bus.applyMusic();
        expect(playing()).toEqual([FakeAudio.made[1]]);
        expect(FakeAudio.made[1].volume).toBe(bus.master * bus.music);
      },
    );

    it("ends on a skip or a step back: the one track played is the new set's, at the full level", async () => {
      const { bus, old, playing } = await steamPlaying();
      const level = old.volume;
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS / 4);
      bus.forward();
      expect(playing()).toEqual([FakeAudio.made[2]]);
      expect(old.playing).toBe(false);
      expect(FakeAudio.made[2].src).toBe(diesel[1]);
      expect(bus.playlist.tracks).toContain(FakeAudio.made[2].src);
      vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
      expect(playing()).toEqual([FakeAudio.made[2]]);
      expect(FakeAudio.made[2].volume).toBe(level);
    });

    it('fades the track the first change brought in when a second change comes', async () => {
      const { bus, old, srcs, playing } = await steamPlaying();
      const level = old.volume;
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
      bus.setAge('electric');
      expect(srcs()).toEqual([steam[0], diesel[0], electric[0]]);
      expect(old.playing).toBe(false); // the first old track is not carried over
      expect(playing()).toEqual([FakeAudio.made[1], FakeAudio.made[2]]);
      vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
      expect(playing()).toEqual([FakeAudio.made[2]]);
      expect(FakeAudio.made[2].volume).toBe(level);
      expect(bus.playlist.tracks).toEqual(electric);
    });

    it('does nothing when the set already playing is chosen again', async () => {
      const { bus, srcs } = await steamPlaying();
      bus.setAge('diesel');
      vi.advanceTimersByTime(500);
      bus.setAge('diesel');
      bus.setAge('diesel');
      bus.preload();
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      expect(FakeAudio.overlaps).toBe(1);
    });

    it("ignores the faded track's own events, and a new set that was chosen back", async () => {
      const { bus, old, srcs } = await steamPlaying();
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS / 2);
      fire(old, 'ended');
      fire(old, 'error');
      fire(old, 'pause');
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      fire(old, 'ended');
      fire(old, 'error');
      fire(old, 'canplay');
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      expect(bus.playlist.tracks).toEqual(diesel);
      expect(bus.playlist.current).toBe(0);
      fire(FakeAudio.made[1], 'ended');
      expect(srcs()).toEqual([steam[0], diesel[0], diesel[1]]);
    });

    it('falls back to the general set when every file of the new set fails, and leaves one track', async () => {
      const { bus, srcs, playlist, playing } = await steamPlaying();
      bus.setAge('electric');
      fire(FakeAudio.made[1], 'error');
      expect(srcs().slice(0, 2)).toEqual([steam[0], electric[0]]);
      expect(srcs()).toHaveLength(3);
      expect(playlist.GENERAL_TRACKS).toContain(srcs()[2]);
      vi.advanceTimersByTime(MUSIC_FADE_MS * 2);
      expect(playing()).toEqual([FakeAudio.made[2]]);
    });
  });

  describe('with nothing audible to wait for', () => {
    it.each(['master', 'music'] as const)(
      'starts the new set at once when %s is 0',
      async (knob) => {
        const { bus, old, srcs, playing } = await steamPlaying();
        bus[knob] = 0;
        bus.applyMusic(); // what applySettings does
        expect(old.pause).toHaveBeenCalled();
        bus.setAge('diesel');
        expect(srcs()).toEqual([steam[0], diesel[0]]);
        expect(old.playing).toBe(false);
        // volume back up: the new track plays, the old one does not come back
        bus[knob] = 0.5;
        bus.applyMusic();
        expect(playing()).toEqual([FakeAudio.made[1]]);
        expect(FakeAudio.overlaps).toBe(0);
      },
    );

    it('starts the new set at once when every file has failed and only the synth plays', async () => {
      const { bus, srcs, win } = await musicBus({ steam, diesel });
      bus.applyMusic();
      win.fire('pointerdown');
      // the default set: every file fails, so there is no music element left
      const tracks = MUSIC_TRACKS.length;
      for (let i = 0; i < tracks; i++) fire(FakeAudio.made[FakeAudio.made.length - 1], 'error');
      expect(srcs()).toHaveLength(tracks);
      bus.setAge('diesel');
      expect(srcs()).toHaveLength(tracks + 1);
      expect(srcs()[tracks]).toBe(diesel[0]);
      expect(FakeAudio.made[tracks].play).toHaveBeenCalled();
    });
  });

  describe('held, preloaded and started music', () => {
    const first = STEAM_TRACKS[0];
    const last = <T>(list: T[]) => list[list.length - 1];

    it('stays silent on a gesture while held, whatever the settings do, and leaves the effects alone', async () => {
      const { bus, win, ctx, music, srcs, sfx, setInterval } = await musicBus({});
      bus.hold();
      bus.applyMusic(); // what boot does
      for (const gesture of ['pointerdown', 'keydown']) win.fire(gesture);
      bus.music = 0.9; // a slider on the title screen
      bus.applyMusic();
      expect(srcs()).toEqual([]);
      expect(setInterval).not.toHaveBeenCalled();
      // the gesture unlocked the effects all the same
      const voices = vi.spyOn(ctx, 'createOscillator');
      sfx('ui.click');
      await Promise.resolve();
      expect(voices).toHaveBeenCalled();
      expect(music()).toHaveLength(0);
    });

    it('fetches the first track without playing it, once, before any gesture', async () => {
      const { bus, music } = await musicBus({});
      bus.preload();
      bus.preload();
      expect(music().map((el) => el.src)).toEqual([first]);
      expect(music()[0].load).toHaveBeenCalledTimes(1);
      expect(music()[0].play).not.toHaveBeenCalled();
    });

    it('starts Pastoral Pulse first, from the file fetched ahead, exactly once', async () => {
      const { bus, win, music, playing } = await musicBus({});
      bus.hold();
      bus.preload();
      win.fire('pointerdown'); // the player clicks on the title screen
      expect(music()[0].play).not.toHaveBeenCalled();
      bus.startMusic();
      bus.startMusic();
      expect(music().map((el) => el.src)).toEqual([first]);
      expect(music()[0].load).toHaveBeenCalledTimes(1);
      expect(music()[0].play).toHaveBeenCalledTimes(1);
      expect(playing()).toEqual([music()[0]]);
      expect(FakeAudio.overlaps).toBe(0);
    });

    it('starts Pastoral Pulse first when nothing was fetched ahead', async () => {
      const { bus, win, music, playing } = await musicBus({});
      bus.hold();
      win.fire('pointerdown');
      expect(music()).toHaveLength(0);
      bus.startMusic();
      expect(music().map((el) => el.src)).toEqual([first]);
      expect(playing()).toEqual([music()[0]]);
    });

    it.each(['pointerdown', 'keydown'])(
      'called before any gesture, plays on the first %s and not before',
      async (gesture) => {
        const { bus, win, music, playing } = await musicBus({});
        bus.hold();
        bus.preload();
        bus.startMusic();
        expect(music()[0].play).not.toHaveBeenCalled();
        expect(playing()).toEqual([]);
        win.fire(gesture);
        expect(music().map((el) => el.src)).toEqual([first]);
        expect(music()[0].play).toHaveBeenCalledTimes(1);
        expect(playing()).toEqual([music()[0]]);
      },
    );

    it('called without a hold, changes nothing: the first gesture starts the music as before', async () => {
      const { bus, win, music, playing } = await musicBus({});
      bus.startMusic();
      expect(music()).toHaveLength(0);
      expect(win.types()).toEqual(['pointerdown', 'keydown']);
      win.fire('pointerdown');
      expect(music().map((el) => el.src)).toEqual([first]);
      expect(playing()).toEqual([music()[0]]);
    });

    describe('tryUnlock, as loading finishes on a page a click led to', () => {
      /** The browser refuses the element's next play: this page has had no gesture of its own. */
      const refuse = (el: FakeAudio) =>
        el.play.mockImplementationOnce(() =>
          Promise.reject(new DOMException('no gesture', 'NotAllowedError')),
        );

      it('plays at once where the browser lets the page play, and unlocks the bus', async () => {
        const { bus, ctx, music, playing } = await musicBus({});
        const beds = vi.spyOn(ctx, 'createBufferSource');
        bus.hold();
        bus.preload();
        bus.startMusic();
        bus.tryUnlock();
        await vi.advanceTimersByTimeAsync(0);
        expect(music().map((el) => el.src)).toEqual([first]);
        expect(playing()).toEqual([music()[0]]);
        expect(FakeAudio.overlaps).toBe(0);
        // unlocked as a gesture would: the ambience starts and the settings reach the track
        bus.updateAmbience(0, 0);
        expect(beds).toHaveBeenCalled();
        bus.music = 0;
        bus.applyMusic();
        expect(playing()).toEqual([]);
      });

      it('plays the track at the volumes the settings set after it was fetched', async () => {
        const { bus, music } = await musicBus({});
        bus.hold();
        bus.preload(); // fetched at the bus's own volumes, before the boot reads the settings
        // Game.init applies the settings while the bus is still locked, so they reach no track
        bus.master = 0.5;
        bus.music = 0.4;
        bus.applyMusic();
        bus.startMusic();
        const el = music()[0];
        const heard: number[] = [];
        const play = el.play.getMockImplementation()!;
        el.play.mockImplementation(() => {
          heard.push(el.volume);
          return play();
        });
        bus.tryUnlock();
        await vi.advanceTimersByTimeAsync(0);
        expect(heard.length).toBeGreaterThan(0);
        for (const volume of heard) expect(volume).toBeCloseTo(0.2, 12);
      });

      it('changes nothing where the browser refuses: the first gesture starts the music', async () => {
        const { bus, win, ctx, music, playing } = await musicBus({});
        const beds = vi.spyOn(ctx, 'createBufferSource');
        bus.hold();
        bus.preload();
        bus.startMusic();
        refuse(music()[0]);
        bus.tryUnlock();
        await vi.advanceTimersByTimeAsync(0);
        expect(playing()).toEqual([]);
        bus.updateAmbience(0, 0);
        expect(beds).not.toHaveBeenCalled();
        // the refused track is kept for the gesture, not skipped as a failed file
        win.fire('pointerdown');
        expect(music().map((el) => el.src)).toEqual([first]);
        expect(playing()).toEqual([music()[0]]);
      });

      it('tries nothing while the music is held, at no music volume, or once unlocked', async () => {
        const { bus, win, music } = await musicBus({});
        bus.hold();
        bus.preload();
        bus.tryUnlock(); // the title: the music stays back
        expect(music()[0].play).not.toHaveBeenCalled();
        bus.startMusic();
        bus.music = 0;
        bus.tryUnlock(); // nothing to hear, so nothing to try
        expect(music()[0].play).not.toHaveBeenCalled();
        bus.music = 0.5;
        win.fire('pointerdown');
        const plays = music()[0].play.mock.calls.length;
        bus.tryUnlock(); // a gesture unlocked it already
        expect(music()[0].play).toHaveBeenCalledTimes(plays);
      });
    });

    it('keeps the volumes: the track follows master and music, and music 0 pauses it', async () => {
      const { bus, win, music, playing } = await musicBus({});
      bus.hold();
      bus.preload();
      win.fire('pointerdown');
      bus.startMusic();
      expect(music()[0].volume).toBe(bus.master * bus.music);
      bus.music = 0.2;
      bus.applyMusic();
      expect(music()[0].volume).toBe(bus.master * 0.2);
      bus.music = 0;
      bus.applyMusic();
      expect(playing()).toEqual([]);
      bus.music = 0.5;
      bus.applyMusic();
      expect(playing()).toEqual([music()[0]]);
    });

    it('skips a track that fails, whether it fails while fetched ahead or while playing', async () => {
      const { bus, win, music, playing } = await musicBus({});
      bus.hold();
      bus.preload();
      fire(music()[0], 'error'); // the first file is missing: the next one is fetched in its place
      expect(music()).toHaveLength(2);
      expect(music()[1].src).not.toBe(first);
      win.fire('pointerdown');
      bus.startMusic();
      expect(music()[0].play).not.toHaveBeenCalled();
      expect(playing()).toEqual([music()[1]]);
      // a track that fails while playing is skipped too, and neither failure comes back
      fire(music()[1], 'error');
      for (let i = 0; i < 12; i++) fire(last(music()), 'ended');
      const srcs = music().map((el) => el.src);
      expect(srcs.slice(1)).not.toContain(first);
      expect(srcs.slice(2)).not.toContain(srcs[1]);
      expect(playing()).toEqual([last(music())]);
      expect(FakeAudio.overlaps).toBe(0);
    });

    it('lets the synth loop take over only when every file has failed', async () => {
      const { bus, win, music, playing, setInterval } = await musicBus({});
      bus.hold();
      bus.preload();
      win.fire('pointerdown');
      bus.startMusic();
      // all but the last file fail, one after the other: a file is always left to play
      for (let i = 0; i < MUSIC_TRACKS.length - 1; i++) {
        expect(playing()).toEqual([last(music())]);
        fire(last(music()), 'error');
        expect(setInterval).not.toHaveBeenCalled();
      }
      expect(music()).toHaveLength(MUSIC_TRACKS.length);
      expect(playing()).toEqual([last(music())]);
      expect(new Set(music().map((el) => el.src)).size).toBe(MUSIC_TRACKS.length);
      // the last one fails: now, and only now, the synth plays, and no file is tried again
      fire(last(music()), 'error');
      expect(setInterval).toHaveBeenCalledTimes(1);
      expect(playing()).toEqual([]);
      expect(music()).toHaveLength(MUSIC_TRACKS.length);
    });

    it('keeps the synth loop back while held, even when every file has failed', async () => {
      const { bus, win, music, playing, setInterval } = await musicBus({});
      bus.hold();
      bus.preload();
      win.fire('pointerdown');
      for (let i = 0; i < MUSIC_TRACKS.length; i++) fire(last(music()), 'error');
      expect(music()).toHaveLength(MUSIC_TRACKS.length);
      expect(setInterval).not.toHaveBeenCalled();
      bus.startMusic();
      expect(setInterval).toHaveBeenCalledTimes(1);
      expect(playing()).toEqual([]);
    });

    it('lets go of a file fetched ahead, without a fade, when the age brings another set', async () => {
      const { bus, win, music, playing } = await musicBus({ diesel });
      bus.hold();
      bus.preload(); // boot, before the save says which age it is
      bus.setAge('diesel'); // what applySave does
      // nothing was audible, so there is no fade to wait for: the new set's first track is fetched
      expect(music().map((el) => el.src)).toEqual([first, diesel[0]]);
      win.fire('pointerdown');
      bus.startMusic();
      expect(music()[0].play).not.toHaveBeenCalled();
      expect(playing()).toEqual([music()[1]]);
      expect(FakeAudio.overlaps).toBe(0);
    });

    it.each([0.2, 0])(
      'starts at the volume the sliders show when Play is pressed (music %s), not the one it was fetched at',
      async (level) => {
        const { bus, win, music, playing, setInterval } = await musicBus({});
        bus.hold();
        bus.preload();
        expect(music()[0].volume).toBe(bus.master * bus.music); // fetched at the default volume
        win.fire('pointerdown'); // the player clicks on the title screen
        bus.music = level; // and drags the music slider there
        bus.applyMusic();
        expect(playing()).toEqual([]);
        bus.startMusic();
        expect(music()[0].volume).toBe(bus.master * level);
        expect(playing()).toEqual(level > 0 ? [music()[0]] : []);
        expect(setInterval).not.toHaveBeenCalled(); // a muted file is not a failed one
        bus.music = 0.5;
        bus.applyMusic();
        expect(playing()).toEqual([music()[0]]);
        expect(music()).toHaveLength(1);
      },
    );

    it('lets the ambience beds start on a gesture while the music is held', async () => {
      const { bus, win, ctx, music } = await musicBus({});
      const beds = vi.spyOn(ctx, 'createBufferSource');
      bus.hold();
      bus.updateAmbience(0, 0);
      expect(beds).not.toHaveBeenCalled(); // nothing before a gesture, held or not
      win.fire('pointerdown');
      bus.updateAmbience(0, 0);
      expect(beds).toHaveBeenCalled();
      expect(music()).toHaveLength(0);
    });

    it.each(['hold', 'preload', 'startMusic'] as const)(
      'adds the gesture listeners once, however the calls come (%s first)',
      async (first) => {
        const { bus, win } = await musicBus({});
        expect(win.addEventListener).not.toHaveBeenCalled();
        bus[first]();
        // the call itself listens: nothing else is needed for a gesture to be heard
        expect(win.types()).toEqual(['pointerdown', 'keydown']);
        bus.hold();
        bus.preload();
        bus.startMusic();
        bus.hold();
        expect(win.types()).toEqual(['pointerdown', 'keydown']);
      },
    );
  });

  describe('Pastoral Pulse once a tab', () => {
    const first = STEAM_TRACKS[0];
    /** A page load on the tab the test stubbed: the title holds the music and fetches it ahead. */
    async function pageLoad() {
      FakeAudio.made = [];
      const rig = await musicBus({});
      rig.bus.hold();
      rig.bus.preload();
      return rig;
    }
    /** What plays once the player clicks and the title lets the music go. */
    const played = async (rig: Awaited<ReturnType<typeof pageLoad>>) => {
      rig.win.fire('pointerdown');
      rig.bus.startMusic();
      await vi.advanceTimersByTimeAsync(0);
      return rig.playing().map((el) => el.src);
    };

    it('opens on it, and not on any reload after', async () => {
      expect(await played(await pageLoad())).toEqual([first]);
      for (let load = 0; load < 8; load++) {
        const [src] = await played(await pageLoad());
        expect(MUSIC_TRACKS).toContain(src);
        expect(src, `reload ${load}`).not.toBe(first);
      }
    });

    it('never opens a later load on what played last', async () => {
      let last = (await played(await pageLoad()))[0];
      for (let load = 0; load < 12; load++) {
        const [src] = await played(await pageLoad());
        expect(src).not.toBe(last);
        last = src;
      }
    });

    it('is not used up by a title that held the music: its New game still opens on it', async () => {
      const title = await pageLoad();
      title.win.fire('pointerdown'); // clicks on the title, the music held, then New game reloads
      await vi.advanceTimersByTimeAsync(0);
      expect(await played(await pageLoad())).toEqual([first]);
    });

    it('is not used up by a play the browser refused', async () => {
      const { bus, music } = await pageLoad();
      music()[0].play.mockImplementationOnce(() =>
        Promise.reject(new DOMException('no gesture', 'NotAllowedError')),
      );
      bus.startMusic();
      bus.tryUnlock();
      await vi.advanceTimersByTimeAsync(0);
      expect(await played(await pageLoad())).toEqual([first]);
    });

    it('opens on it on every load where the storage is refused, and nothing throws', async () => {
      const refused = () => {
        throw new DOMException('refused', 'SecurityError');
      };
      vi.stubGlobal('sessionStorage', { getItem: refused, setItem: refused });
      expect(await played(await pageLoad())).toEqual([first]);
      expect(await played(await pageLoad())).toEqual([first]);
    });

    it('opens on it with no storage at all', async () => {
      vi.stubGlobal('sessionStorage', undefined);
      expect(await played(await pageLoad())).toEqual([first]);
    });
  });

  describe('the now-playing controls', () => {
    /** A bus playing its first track, the music started by a click. */
    async function playingBus() {
      const rig = await musicBus({});
      rig.bus.applyMusic();
      rig.win.fire('pointerdown');
      await vi.advanceTimersByTimeAsync(0);
      return { ...rig, first: rig.music()[0] };
    }

    it('pauses the music alone: no volume moves, and the same track plays on from there', async () => {
      const { bus, first, music, playing } = await playingBus();
      const volumes = [bus.master, bus.sfx, bus.music, { ...bus.groups }];
      bus.togglePause();
      expect(playing()).toEqual([]);
      expect(bus.view.paused).toBe(true);
      expect(first.volume).toBe(bus.master * bus.music);
      expect([bus.master, bus.sfx, bus.music, { ...bus.groups }]).toEqual(volumes);
      bus.togglePause();
      expect(playing()).toEqual([first]);
      expect(music()).toEqual([first]);
      expect(bus.view.paused).toBe(false);
    });

    it('stays paused whatever a slider, a gesture or a loaded file does', async () => {
      const { bus, win, first, playing } = await playingBus();
      bus.togglePause();
      bus.music = 0.9;
      bus.applyMusic();
      win.fire('pointerdown');
      fire(first, 'canplay');
      expect(playing()).toEqual([]);
      // the slider's level is the one it comes back at
      bus.togglePause();
      expect(first.volume).toBeCloseTo(bus.master * 0.9, 12);
      expect(playing()).toEqual([first]);
    });

    it('keeps sound effects playing while the music is paused', async () => {
      const { bus, sfx, ctx } = await playingBus();
      bus.togglePause();
      const voices = vi.spyOn(ctx, 'createOscillator');
      sfx('ui.click');
      await Promise.resolve();
      expect(voices).toHaveBeenCalled();
    });

    it('pauses the synth loop too, when it is all that is left', async () => {
      const { bus, music } = await playingBus();
      const setVolume = vi.spyOn(bus.synth, 'setMusicVolume');
      for (let i = 0; i < MUSIC_TRACKS.length; i++) fire(music()[music().length - 1], 'error');
      expect(bus.view).toMatchObject({ title: null, canGoBack: false, canGoForward: false });
      expect(setVolume).toHaveBeenLastCalledWith(bus.master * bus.music);
      bus.togglePause();
      expect(setVolume).toHaveBeenLastCalledWith(0);
      bus.togglePause();
      expect(setVolume).toHaveBeenLastCalledWith(bus.master * bus.music);
    });

    it('moves forward at once, with one track playing, and back to what played before', async () => {
      const { bus, first, music, playing } = await playingBus();
      expect(bus.view.canGoBack).toBe(false);
      expect(bus.view.title).toBe('Whisper Wheel');
      bus.forward();
      const second = music()[1];
      expect(first.playing).toBe(false);
      expect(playing()).toEqual([second]);
      expect(bus.view.title).toBe(trackTitle(second.src));
      expect(bus.view.canGoBack).toBe(true);
      bus.back();
      expect(music()[2].src).toBe(first.src);
      expect(playing()).toEqual([music()[2]]);
      expect(bus.view.canGoBack).toBe(false);
      bus.forward();
      expect(music()[3].src).toBe(second.src);
      expect(FakeAudio.overlaps).toBe(0);
    });

    it('changes nothing on Back with nothing to go back to', async () => {
      const { bus, first, music, playing } = await playingBus();
      bus.back();
      expect(music()).toEqual([first]);
      expect(playing()).toEqual([first]);
    });

    it('stays paused across a change of track, and plays the new one when let go', async () => {
      const { bus, music, playing } = await playingBus();
      bus.togglePause();
      bus.forward();
      expect(playing()).toEqual([]);
      expect(bus.view.paused).toBe(true);
      bus.togglePause();
      expect(playing()).toEqual([music()[1]]);
    });

    it('stays inside the new set when it skips during an age change', async () => {
      const { bus, old, srcs, playing } = await steamPlaying();
      bus.setAge('diesel');
      bus.forward();
      bus.back();
      expect(srcs()).toEqual([steam[0], diesel[0], diesel[1], diesel[0]]);
      expect(old.playing).toBe(false);
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(playing()).toEqual([FakeAudio.made[3]]);
    });

    it('opens the new set paused when an age changes during the pause', async () => {
      const { bus, srcs, playing } = await steamPlaying();
      bus.togglePause();
      bus.setAge('diesel');
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      expect(playing()).toEqual([]);
      bus.togglePause();
      expect(playing()).toEqual([FakeAudio.made[1]]);
    });

    it('does not count a track the bus let go of as the one played last', async () => {
      const { bus } = await playingBus();
      const session = fakeSession();
      vi.stubGlobal('sessionStorage', session);
      bus.forward();
      bus.forward();
      await vi.advanceTimersByTimeAsync(0);
      expect([...session.items.values()]).toEqual([FakeAudio.made[FakeAudio.made.length - 1].src]);
    });

    it.each(['music', 'master'] as const)(
      'says it is silent at %s 0, and a press leaves no track held for when it comes back',
      async (knob) => {
        const { bus, first, playing } = await playingBus();
        expect(bus.view.silent).toBe(false);
        const level = bus[knob];
        bus[knob] = 0; // a slider at 0, and a switch off through `heardVolumes`
        bus.applyMusic();
        fire(first, 'pause'); // the element's word on the bus's own stop
        expect(bus.view).toMatchObject({ silent: true, paused: false });
        expect(playing()).toEqual([]);
        bus.togglePause();
        bus.togglePause();
        bus.togglePause();
        expect(bus.view.paused).toBe(false);
        bus[knob] = level;
        bus.applyMusic();
        expect(bus.view.silent).toBe(false);
        expect(playing()).toEqual([first]);
      },
    );

    it('keeps a pause the player made before the silence', async () => {
      const { bus, first, playing } = await playingBus();
      bus.togglePause();
      bus.music = 0;
      bus.applyMusic();
      bus.music = 0.5;
      bus.applyMusic();
      expect(bus.view.paused).toBe(true);
      expect(playing()).toEqual([]);
      bus.togglePause();
      expect(playing()).toEqual([first]);
    });

    it('offers the skip all through an age change, and no step back into the old set', async () => {
      const { bus } = await steamPlaying();
      expect(bus.view.canGoForward).toBe(true);
      bus.setAge('diesel');
      expect(bus.view).toMatchObject({ canGoBack: false, canGoForward: true });
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(bus.view).toMatchObject({ canGoBack: false, canGoForward: true });
    });

    it('pauses at once during a crossfade, and the new set waits for the player', async () => {
      const { bus, old, srcs, playing } = await steamPlaying();
      bus.setAge('diesel');
      vi.advanceTimersByTime(200);
      bus.togglePause();
      expect(old.playing).toBe(false);
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(srcs()).toEqual([steam[0], diesel[0]]);
      expect(playing()).toEqual([]);
      bus.togglePause();
      expect(playing()).toEqual([FakeAudio.made[1]]);
      expect(FakeAudio.overlaps).toBe(1); // the crossfade's own, before the pause
    });

    it('lets a skipped element go: it stops, then gives up its file', async () => {
      const { bus, first } = await playingBus();
      const loads = first.load.mock.calls.length;
      bus.forward();
      expect(first.removeAttribute).toHaveBeenCalledWith('src');
      expect(first.load).toHaveBeenCalledTimes(loads + 1);
      const order = [first.pause, first.removeAttribute, first.load].map(
        (m) => m.mock.invocationCallOrder[m.mock.invocationCallOrder.length - 1],
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
    });

    it('lets go of a track that faded out, and of one that failed, the same way', async () => {
      const { bus, old, music } = await steamPlaying();
      bus.setAge('diesel');
      vi.advanceTimersByTime(MUSIC_FADE_MS);
      expect(old.removeAttribute).toHaveBeenCalledWith('src');
      const opened = music()[1];
      fire(opened, 'error');
      expect(opened.removeAttribute).toHaveBeenCalledWith('src');
    });

    it('takes no word from an element it let go of', async () => {
      const { bus, first, music, playing } = await playingBus();
      bus.forward();
      for (const event of ['pause', 'play', 'error', 'ended', 'canplay']) fire(first, event);
      expect(bus.view.paused).toBe(false);
      expect(music()).toHaveLength(2);
      expect(playing()).toEqual([music()[1]]);
    });

    it('follows a media key: what the element does is what the widget shows', async () => {
      const { bus, win, first, playing } = await playingBus();
      first.pause(); // the key works the element, and the bus hears of it by its event
      fire(first, 'pause');
      expect(bus.view.paused).toBe(true);
      win.fire('pointerdown'); // a gesture does not start it again behind the widget's back
      expect(playing()).toEqual([]);
      void first.play();
      fire(first, 'play');
      expect(bus.view.paused).toBe(false);
      expect(playing()).toEqual([first]);
    });

    it('does not take a track that ended for one that was paused', async () => {
      const { bus, first, music, playing } = await playingBus();
      first.ended = true;
      first.pause(); // the browser pauses it first, and says so before `ended`
      fire(first, 'pause');
      fire(first, 'ended');
      expect(bus.view.paused).toBe(false);
      expect(playing()).toEqual([music()[1]]);
    });

    it('does not take its own stop for a pause when the event comes late', async () => {
      const { bus, first, playing } = await playingBus();
      bus.music = 0;
      bus.applyMusic();
      bus.music = 0.5;
      bus.applyMusic();
      fire(first, 'pause'); // by now the element plays again
      expect(bus.view.paused).toBe(false);
      expect(playing()).toEqual([first]);
    });

    it('writes the track to the tab once, not at every gesture', async () => {
      const session = fakeSession();
      const write = vi.spyOn(session, 'setItem');
      vi.stubGlobal('sessionStorage', session);
      const { bus, win } = await musicBus({});
      bus.applyMusic();
      for (let i = 0; i < 6; i++) {
        win.fire(i % 2 ? 'pointerdown' : 'keydown');
        await vi.advanceTimersByTimeAsync(0);
      }
      expect(write).toHaveBeenCalledTimes(1);
    });

    it('says the music is held, for a widget under a title that holds it', async () => {
      const { bus } = await musicBus({});
      bus.hold();
      expect(bus.view.held).toBe(true);
      bus.startMusic();
      expect(bus.view.held).toBe(false);
    });

    it('tries no unlock while paused', async () => {
      const { bus, music } = await musicBus({});
      bus.preload();
      bus.togglePause();
      bus.tryUnlock();
      expect(music()[0].play).not.toHaveBeenCalled();
    });
  });

  describe('the volume groups', () => {
    it('plays an event at master × effects × its group', async () => {
      const { bus } = await musicBus({});
      const play = vi.spyOn(bus.synth, 'play').mockImplementation(() => {});
      bus.master = 0.5;
      bus.sfx = 0.5;
      bus.groups.trains = 0.5;
      bus.play('train.whistle');
      expect(play).toHaveBeenLastCalledWith('train.whistle', 0.125, {}, undefined);
      bus.play('ui.click');
      await Promise.resolve(); // a click waits for the end of its handler
      expect(play).toHaveBeenLastCalledWith('ui.click', 0.25, {}, undefined);
    });

    it('keeps the delivery chime out of a contract payout, and gives it back after', async () => {
      const { bus } = await musicBus({});
      const play = vi.spyOn(bus.synth, 'play').mockImplementation(() => {});
      bus.holdDelivery(60_000);
      bus.play('train.deliver');
      expect(play).not.toHaveBeenCalled();
      // the fanfare of the payout itself is not held
      bus.play('contract.done');
      expect(play).toHaveBeenCalledOnce();
      bus.holdDelivery(-1);
      bus.play('train.deliver');
      expect(play).toHaveBeenCalledTimes(2);
    });

    it('marks the tenth delivery only in a game that began with no income', async () => {
      const kinds = async (earnedNothing: boolean) => {
        const { bus } = await musicBus({});
        const play = vi.spyOn(bus, 'play');
        let earned = earnedNothing ? 0 : 5000;
        bus.noIncomeYet = () => earned === 0;
        for (let i = 0; i < 25; i++) {
          bus.play('train.deliver');
          earned += 100;
        }
        return play.mock.calls
          .filter(([name]) => name === 'milestone.first')
          .map(([, opts]) => opts?.kind);
      };
      // a new game: its first delivery, its tenth and its twenty-fifth
      expect(await kinds(true)).toEqual([0, 4, 5]);
      // a loaded game that had earned already: the tenth delivery of this page is not its tenth
      expect(await kinds(false)).toEqual([]);
    });

    it('plays nothing of a group at 0, and the other groups as ever', async () => {
      const { bus } = await musicBus({});
      const play = vi.spyOn(bus.synth, 'play').mockImplementation(() => {});
      bus.groups.building = 0;
      bus.play('build.place');
      expect(play).not.toHaveBeenCalled();
      bus.play('contract.done');
      expect(play).toHaveBeenCalledOnce();
    });

    it('gives the ambience its two volumes, under Effects', async () => {
      const { bus, win } = await musicBus({});
      bus.applyMusic();
      win.fire('pointerdown');
      // `musicBus` imported the bus afresh, with a copy of the class of its own
      const ambience = (bus as unknown as { ambience: Ambience }).ambience;
      const update = vi.spyOn(ambience, 'update').mockImplementation(() => {});
      bus.master = 0.5;
      bus.sfx = 0.5;
      bus.groups.weather = 0.5;
      bus.groups.environment = 1;
      bus.updateAmbience(0.2, 0.7);
      expect(update).toHaveBeenCalledWith(
        expect.anything(),
        0.125,
        0.25,
        0.2,
        0.7,
        0,
        expect.anything(),
      );
    });
  });

  describe('under any order of calls', () => {
    // forAll runs a synchronous property, and the module exports no way to make a second bus, so
    // each case builds its own from the singleton's constructor
    const Bus = audio.constructor as unknown as new () => typeof audio;
    const pristine = { ...AGE_MUSIC };
    /** the set an age plays; before any age is chosen it is the Steam set */
    const setOf = (id: string | null) => (id === null ? STEAM_TRACKS : musicForAge(id));
    const AGES = ['steam', 'diesel', 'electric', 'nuclear']; // nuclear lists no files: the default

    type Step =
      | { op: 'hold' | 'preload' | 'start' | 'apply' | 'sfx' | 'fail' | 'end' | 'canplay' }
      | { op: 'forward' | 'back' | 'toggle' }
      | { op: 'gesture'; on: 'pointerdown' | 'keydown' }
      | { op: 'volume'; master: number; music: number }
      | { op: 'age'; id: string }
      | { op: 'tick'; ms: number }
      | { op: 'stale'; event: 'error' | 'ended' | 'canplay' | 'pause' | 'play'; pick: number };
    /**
     * `ages` cases change the age and never fail or end the track playing (the age changes are what
     * they exercise); the rest never change the age, and fail and end the track playing.
     */
    interface Case {
      ages: boolean;
      shuffle: number;
      steps: Step[];
    }

    function genStep(rng: Rng, ages: boolean): Step {
      const level = () => (rng.chance(0.2) ? 0 : rng.pick([0.3, 0.6, 1]));
      const ops = [
        ...['gesture', 'gesture', 'gesture', 'start', 'start', 'start'],
        ...['hold', 'preload', 'apply', 'volume', 'volume', 'sfx', 'tick', 'tick', 'stale'],
        ...['forward', 'forward', 'back', 'toggle'],
        ...(ages ? ['age', 'age', 'age', 'age'] : ['fail', 'fail', 'end', 'end', 'end', 'canplay']),
      ] as Step['op'][];
      const op = rng.pick(ops);
      switch (op) {
        case 'gesture':
          return { op, on: rng.pick(['pointerdown', 'keydown'] as const) };
        case 'volume':
          return { op, master: level(), music: level() };
        case 'age':
          return { op, id: rng.pick(AGES) };
        case 'tick':
          return { op, ms: rng.pick([10, 50, 400, 1600]) };
        case 'stale':
          return {
            op,
            event: rng.pick(['error', 'ended', 'canplay', 'pause', 'play'] as const),
            pick: rng.int(0, 5),
          };
        default:
          return { op };
      }
    }

    function genCase(rng: Rng, ages: boolean): Case {
      const steps: Step[] = [];
      // most cases open as the boot does; the rest start from a bus nobody held
      if (rng.chance(0.8)) steps.push({ op: 'hold' });
      if (rng.chance(0.5)) steps.push({ op: 'preload' });
      for (let n = rng.int(1, 30); n > 0; n--) steps.push(genStep(rng, ages));
      return { ages, shuffle: rng.int(1, 1_000_000), steps };
    }

    function* shrinkCase(c: Case): Iterable<Case> {
      for (const steps of shrinkArray(c.steps)) yield { ...c, steps };
    }

    /** Runs the steps on a fresh bus and checks every property after each one. */
    function run(c: Case) {
      FakeAudio.made = [];
      FakeAudio.overlaps = 0;
      const win = target();
      const { ctx } = fakeContext();
      const setInterval = vi.fn(() => 1);
      vi.stubGlobal('window', {
        addEventListener: win.addEventListener,
        setInterval,
        AudioContext: function () {
          return ctx;
        },
      });
      vi.stubGlobal('Audio', FakeAudio);
      vi.stubGlobal('sessionStorage', fakeSession());
      vi.useFakeTimers();
      const shuffle = new Rng(c.shuffle);
      vi.spyOn(Math, 'random').mockImplementation(() => shuffle.next());
      Object.assign(AGE_MUSIC, { steam, diesel, electric });
      try {
        const bus = new Bus();
        const music = () => FakeAudio.made.filter((el) => el.src.includes('/music/'));
        const plays = () => music().reduce((n, el) => n + el.play.mock.calls.length, 0);
        const newest = () => music()[music().length - 1] as FakeAudio | undefined;
        // the model: what the calls so far should have done, written without the bus's internals
        let held = false;
        let unlocked = false;
        let now = 0;
        let settleAt = 0; // an age change may still be crossfading the old track out until then
        let crossfades = 0; // the age changes: each may overlap two tracks once
        let selected: string | null = null;
        let paused = false; // the player's pause
        let moved = false; // a skip since the set opened: its first file is no longer the one due
        const failed = new Set<string>();
        const letGo = new Map<FakeAudio, number>(); // plays an element had when a newer one came

        const step = (s: Step) => {
          const cur = newest();
          switch (s.op) {
            case 'hold':
              bus.hold();
              held = true;
              break;
            case 'preload':
              bus.preload();
              break;
            case 'start':
              bus.startMusic();
              held = false;
              break;
            case 'gesture': {
              // the first call of the bus adds the listeners: a gesture before that is nobody's
              const heard = win.addEventListener.mock.calls.length > 0;
              win.fire(s.on);
              if (heard) unlocked = true;
              break;
            }
            case 'apply':
              bus.applyMusic();
              break;
            case 'volume': // what applySettings does
              bus.master = s.master;
              bus.music = s.music;
              bus.applyMusic();
              break;
            case 'sfx':
              bus.play('ui.click');
              break;
            case 'forward':
              bus.forward();
              moved = true;
              break;
            case 'back':
              bus.back();
              moved = true;
              break;
            case 'toggle':
              bus.togglePause();
              // with nothing to hear a press does nothing
              if (bus.master * bus.music > 0) paused = !paused;
              break;
            case 'age':
              if (setOf(s.id) !== setOf(selected)) moved = false;
              bus.setAge(s.id);
              selected = s.id;
              settleAt = now + MUSIC_FADE_MS + 100;
              crossfades++;
              break;
            case 'tick':
              vi.advanceTimersByTime(s.ms);
              now += s.ms;
              break;
            case 'fail':
              // the newest element is the bus's own, unless every file has failed already
              if (cur) failed.add(cur.src);
              if (cur) fire(cur, 'error');
              break;
            case 'end':
              if (cur?.playing) fire(cur, 'ended');
              break;
            case 'canplay':
              if (cur) fire(cur, 'canplay');
              break;
            case 'stale': {
              // an element that is not the newest is one the bus let go of: its events do nothing
              const old = music().slice(0, -1);
              if (!old.length) break;
              const n = music().length;
              const p = plays();
              const loops = setInterval.mock.calls.length;
              fire(old[s.pick % old.length], s.event);
              expect(music().length, 'a let-go track moved the music on').toBe(n);
              expect(plays(), 'a let-go track started a track').toBe(p);
              expect(setInterval.mock.calls.length, 'a let-go track started the synth').toBe(loops);
              break;
            }
          }
        };

        const verify = (where: string, before: { n: number; plays: number; loops: number }) => {
          const els = music();
          const top = newest();
          const fresh = els.slice(before.n);
          const v = Math.min(1, bus.master * bus.music);
          const loops = setInterval.mock.calls.length;
          const say = (what: string) => `${where}: ${what}`;

          // the title is silent: while held, a call starts no track and no synth loop
          if (held) {
            expect(plays(), say('a held bus played a track')).toBe(before.plays);
            expect(loops, say('a held bus started the synth loop')).toBe(before.loops);
          }
          // browsers refuse audio before a gesture: until one is heard, nothing is started
          if (!unlocked) {
            expect(plays(), say('a track played before any gesture')).toBe(0);
            expect(loops, say('the synth loop started before any gesture')).toBe(0);
          }
          // the pause is the player's: nothing else moves it, and while it stands nothing plays
          expect(bus.view.paused, say('the pause moved by itself')).toBe(paused);
          if (paused)
            expect(
              els.filter((el) => el.playing),
              say('a paused bus plays'),
            ).toEqual([]);
          // two tracks play together only in the crossfade an age change starts, and never more
          expect(FakeAudio.overlaps, say('two tracks played together')).toBeLessThanOrEqual(
            crossfades,
          );
          expect(els.filter((el) => el.playing).length, say('three tracks play')).toBeLessThan(3);
          if (now >= settleAt)
            expect(els.filter((el) => el.playing).length, say('two tracks play')).toBeLessThan(2);
          // a track the bus has let go of is never played again
          for (const [el, n] of letGo)
            expect(el.play.mock.calls.length, say('a let-go track was played')).toBe(n);
          for (const el of els.slice(0, -1))
            if (!letGo.has(el)) letGo.set(el, el.play.mock.calls.length);
          // a call fetches at most one file, a file of the set that plays, never one that failed
          expect(fresh.length, say('a call fetched more than one file')).toBeLessThan(2);
          for (const el of fresh) {
            expect(failed.has(el.src), say(`a failed file was fetched again: ${el.src}`)).toBe(
              false,
            );
            if (moved)
              // a set whose every file has failed hands over to the general one
              expect(
                setOf(selected).every((t) => failed.has(t)) ? GENERAL_TRACKS : setOf(selected),
                say('a file of no set'),
              ).toContain(el.src);
            else if (c.ages)
              expect(el.src, say('not the first file of the age')).toBe(setOf(selected)[0]);
            else if (before.n === 0)
              expect(el.src, say('the first file is not first')).toBe(STEAM_TRACKS[0]);
            else expect(MUSIC_TRACKS, say('a file of no set')).toContain(el.src);
          }
          // the synth loop stands in only when every file has failed, and then it does
          const every = failed.size === MUSIC_TRACKS.length;
          if (loops > 0) expect(every, say('the synth loop took over with a file left')).toBe(true);
          if (every && unlocked && !held && v > 0 && !paused)
            expect(loops, say('every file failed and nothing plays')).toBeGreaterThan(0);
          // once a gesture has unlocked a released bus, it plays the newest file at the volumes
          if (unlocked && !held && now >= settleAt && !every) {
            expect(top, say('an unlocked, released bus has no track')).toBeDefined();
            expect(top!.volume, say('not at the volume of the sliders')).toBe(v);
            const playing = els.filter((el) => el.playing).map((el) => els.indexOf(el));
            const expected = v > 0 && !paused ? [els.length - 1] : [];
            expect(
              playing,
              say('playing tracks (by index) are not the newest, or not muted'),
            ).toEqual(expected);
            if (c.ages && !moved)
              expect(top!.src, say('not the first file of the age')).toBe(setOf(selected)[0]);
          }
        };

        c.steps.forEach((s, i) => {
          const before = {
            n: music().length,
            plays: plays(),
            loops: setInterval.mock.calls.length,
          };
          // These calls leave the music alone: a hold stops nothing that plays, a preload only
          // fetches (one file at most), and a start with no hold to end changes nothing.
          const inert = s.op === 'hold' || s.op === 'preload' || (s.op === 'start' && !held);
          const playingBefore = music().flatMap((el, at) => (el.playing ? [at] : []));
          step(s);
          const where = `step ${i + 1} ${JSON.stringify(s)}`;
          if (inert) {
            const playingNow = music().flatMap((el, at) => (el.playing ? [at] : []));
            expect(plays(), `${where}: it played a track`).toBe(before.plays);
            expect(playingNow, `${where}: it changed which tracks play`).toEqual(playingBefore);
            expect(setInterval.mock.calls.length, `${where}: it started the synth`).toBe(
              before.loops,
            );
            expect(music().length - before.n, `${where}: it fetched files`).toBeLessThanOrEqual(
              s.op === 'preload' ? 1 : 0,
            );
          }
          verify(where, before);
        });
        // let any fade run out, then check the end state once more
        const before = { n: music().length, plays: plays(), loops: setInterval.mock.calls.length };
        step({ op: 'tick', ms: MUSIC_FADE_MS + 100 });
        verify('after the last step and the fade', before);
      } finally {
        Object.assign(AGE_MUSIC, pristine);
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
      }
    }

    // slow because each seeded sequence of calls is played through a fake audio context: 0.44 s
    // alone, so a limit of 30 s
    it('keeps the title silent, one track playing and the synth for the last resort, whatever the calls', () => {
      forAll((rng) => genCase(rng, false), run, { shrink: shrinkCase });
    }, 30_000);

    // slow because each seeded sequence of calls, age changes among them, is played through a fake
    // audio context: 0.41 s alone, so a limit of 30 s
    it('keeps the same with age changes in the mix, and ends on the first file of the age selected last', () => {
      forAll((rng) => genCase(rng, true), run, { shrink: shrinkCase });
    }, 30_000);

    // slow because each seeded shuffle plays the playlist through three rounds: 0.33 s alone, so a
    // limit of 30 s
    it('opens a set on its first track, then each other track once, then whole rounds, whatever the shuffle', () => {
      const ROUNDS = 3; // after the first round of Pastoral Pulse and the variations
      const sorted = (list: readonly string[]) => [...list].sort();
      forAll(
        (rng) => rng.int(1, 1_000_000),
        (shuffle) => {
          FakeAudio.made = [];
          FakeAudio.overlaps = 0;
          const win = target();
          const { ctx } = fakeContext();
          vi.stubGlobal('window', {
            addEventListener: win.addEventListener,
            setInterval: vi.fn(() => 1),
            AudioContext: function () {
              return ctx;
            },
          });
          vi.stubGlobal('Audio', FakeAudio);
          vi.stubGlobal('sessionStorage', fakeSession());
          const stream = new Rng(shuffle);
          vi.spyOn(Math, 'random').mockImplementation(() => stream.next());
          try {
            const bus = new Bus();
            const music = () => FakeAudio.made.filter((el) => el.src.includes('/music/'));
            // what the game does: held and fetched ahead on the title, started with the first gesture
            bus.hold();
            bus.preload();
            win.fire('pointerdown');
            bus.startMusic();
            const tracks = STEAM_TRACKS.length;
            const total = tracks + ROUNDS * tracks;
            // each track plays to its end
            while (music().length < total) {
              const n = music().length;
              fire(music()[n - 1], 'ended');
              expect(music().length, 'a track ended and the next one did not start').toBe(n + 1);
            }
            const srcs = music().map((el) => el.src);
            expect(srcs[0], 'the first track is not first').toBe(STEAM_TRACKS[0]);
            expect(sorted(srcs.slice(1, tracks)), 'the first round misses a variation').toEqual(
              sorted(STEAM_TRACKS.slice(1)),
            );
            for (let round = 1; round <= ROUNDS; round++)
              expect(
                sorted(srcs.slice(round * tracks, (round + 1) * tracks)),
                `round ${round} is not every file once: ${srcs.join(' ')}`,
              ).toEqual(sorted(STEAM_TRACKS));
            for (let i = 1; i < srcs.length; i++)
              expect(srcs[i], `a file repeats at once at ${i}`).not.toBe(srcs[i - 1]);
            // one file plays at a time, the newest
            expect(FakeAudio.overlaps, 'two tracks played together').toBe(0);
            expect(music().filter((el) => el.playing)).toEqual([music()[music().length - 1]]);
          } finally {
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
          }
        },
      );
    }, 30_000);
  });

  it('mutes the ambience while the tab is hidden, with one visibility listener', () => {
    const doc = { hidden: false, ...target() };
    vi.stubGlobal('document', doc);
    const { ctx, gains } = fakeContext();
    const ambience = new Ambience();
    expect(doc.addEventListener).not.toHaveBeenCalled();
    ambience.update(ctx, 0.5, 0.5, 0, 0);
    ambience.update(ctx, 0.5, 0.5, 0, 0);
    expect(doc.types()).toEqual(['visibilitychange']);
    const all = gains[0].gain.setTargetAtTime;
    doc.hidden = true;
    doc.fire('visibilitychange');
    expect(all).toHaveBeenLastCalledWith(0, 1, 0.15);
    doc.hidden = false;
    doc.fire('visibilitychange');
    expect(all).toHaveBeenLastCalledWith(1, 1, 0.15);
  });
});

describe('the synthesizer', () => {
  it('gives every sound event a voice of its own', () => {
    const { ctx } = fakeContext();
    vi.stubGlobal('window', {
      AudioContext: function () {
        return ctx;
      },
    });
    const synth = new Synth();
    synth.markGesture();
    const voices = vi.spyOn(ctx, 'createOscillator');
    // an event the synth has no case for plays silence wherever it has no sound file
    for (const name of SOUND_EVENTS) {
      voices.mockClear();
      synth.play(name, 1);
      expect(voices, name).toHaveBeenCalled();
    }
  });
});
