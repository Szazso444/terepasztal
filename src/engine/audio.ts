import { Synth } from './synth';
import { Ambience } from './ambience';
import { DEFAULT_VOLUMES, EVENT_GROUP, groupGain, musicGain, type SoundGroup } from './audioGroups';
import { MusicSelection, rememberPlayed, trackTitle, type MusicPlaylist } from './musicPlaylist';
import {
  CROWD_WINDOW_S,
  crowdGain,
  DRAG_GAP_MS,
  ARRIVE_WHISTLE_DELAY_S,
  dragPitch,
  HornGate,
  nextPayoutRef,
  payoutSize,
  spatialize,
  streakAfter,
  VoiceBudget,
  VOICE_SPECS,
  type SfxOpts,
  type Streak,
} from './soundMath';
import { TrainVoices, type VoiceTrain, type VoiceView } from './trainVoices';

/**
 * Sound bus. Every game event calls `sfx(name)`. If `/assets/audio/<name>.ogg` exists it is
 * played; otherwise the procedural synthesizer renders the event. Music plays the current age's
 * set (`setAge`, `musicForAge`), every age the eight tracks of the default set for now: Pastoral
 * Pulse once on opening the game, then shuffled rounds. When an age change switches the set, the
 * track playing fades out first and the new set's first track starts only once it has stopped, so
 * two music files never play together. If every file of the age's set fails, the default set
 * plays; if those fail too, the synthesized loop takes over. Volumes come from settings
 * (`audioGroups.ts`). The Web Audio context and the music element are both unlocked on the first
 * user gesture.
 *
 * Music can be held back: `hold()` keeps a gesture from starting it (sound effects still unlock),
 * `preload()` fetches the first track ahead so it can start at once, and `startMusic()` lets the
 * hold go. The title screen holds it, so nothing plays there until the player starts.
 *
 * The now-playing widget reads `view` and works `togglePause`, `back` and `forward`. Its pause is
 * the music's alone: it changes no volume and no setting, and ends with the page.
 */
export const SOUND_EVENTS = [
  'ui.click',
  'ui.open',
  'ui.close',
  'ui.tool',
  'ui.lowfunds',
  'build.place',
  'build.remove',
  'build.invalid',
  'station.upgrade',
  'upgrade.done',
  'train.dispatch',
  'train.whistle',
  'train.arrive',
  'train.load',
  'train.deliver',
  'cash.earn',
  'contract.accept',
  'contract.done',
  'contract.fail',
  'gacha.pull',
  'gacha.reveal',
  'gacha.ssr',
  'tier.up',
  'land.buy',
  'game.bankrupt',
  'contract.offer',
  'train.stuck',
  'day.break',
  'milestone.first',
  'train.goods',
] as const;
export type SoundEvent = (typeof SOUND_EVENTS)[number];

/**
 * How far the music steps back for a routine sound: depth (1 is untouched), hold and release in ms.
 * Rewards and stingers duck it themselves (`Synth.duck`, from their recipe).
 */
const MUSIC_DUCK: Partial<Record<SoundEvent, readonly [number, number, number]>> = {
  'ui.click': [0.7, 40, 140],
  'ui.tool': [0.6, 40, 140],
  'ui.open': [0.6, 80, 200],
  'ui.close': [0.65, 80, 200],
  'build.place': [0.7, 50, 160],
  'build.remove': [0.65, 80, 200],
  'train.dispatch': [0.7, 80, 200],
  'train.load': [0.72, 40, 140],
};

/** Seconds a train that cannot go on waits before it says so again. */
const STUCK_SPACING_S = 60;

/** The gain of the running trains: the player's Trains volume times this (it was 0.5). */
const TRAIN_VOICE_LEVEL = 0.95;

type FileState = { el: HTMLAudioElement; status: 'probing' | 'ready' | 'missing' };

/**
 * How long the track playing takes to fade out when the set changes. The new set's first track
 * starts when it is over, so this is how long the player waits for the new music; keep it at 2 s
 * or less.
 */
export const MUSIC_FADE_MS = 1500;

/** What the now-playing widget shows. */
export interface MusicView {
  /** the title of the track; null when no file is left and the synthesized loop plays */
  title: string | null;
  /** the player paused the music */
  paused: boolean;
  /** nothing can be heard: Music is off or at 0, or Master is */
  silent: boolean;
  /** `hold()` is in force: nothing has started, and nothing can be heard */
  held: boolean;
  /** there is a track to go back to, and no age change is fading the music out */
  canGoBack: boolean;
  /** there is a track to go on to, and no age change is fading the music out */
  canGoForward: boolean;
}

class AudioBus {
  master = DEFAULT_VOLUMES.master;
  sfx = DEFAULT_VOLUMES.sfx;
  music = DEFAULT_VOLUMES.music;
  groups: Record<SoundGroup, number> = { ...DEFAULT_VOLUMES.soundGroups };
  private ambience = new Ambience();
  updateAmbience(rain: number, night: number, gust = 0) {
    this.listen();
    if (!this.unlocked) return;
    const ctx = this.synth.ensure();
    if (!ctx) return;
    const weather = groupGain(this, 'weather');
    this.ambience.update(
      ctx,
      weather,
      groupGain(this, 'environment'),
      rain,
      night,
      gust,
      this.synth.busInput ?? undefined,
    );
  }
  debugLog = false;
  /** `silently` is running: no sound effect plays. */
  silent = false;
  readonly synth = new Synth();
  private files = new Map<string, FileState>();
  private unlocked = false;
  private musicEl: HTMLAudioElement | null = null;
  /**
   * The old track, while an age change waits for it to fade out. The new set is already selected,
   * but `applyMusic` starts nothing until the fade has stopped this one and ended the wait.
   */
  private fading: HTMLAudioElement | null = null;
  /** `hold()` is in force: no music starts, whatever gesture unlocks the bus. */
  private held = false;
  /** The player paused the music: it stands still, and every volume stays as it is. */
  private paused = false;
  /** Which set plays and which file; a null track means none is left and the synth loop plays. */
  private readonly musicSets = new MusicSelection();
  /** The playlist of the set playing now. */
  get playlist(): MusicPlaylist {
    return this.musicSets.playlist;
  }
  /** The global voice budget: bursts (drag-laying, a convoy leaving) never stack past it. */
  readonly budget = new VoiceBudget();
  private readonly horns = new HornGate();
  /** the firsts already celebrated this session (`milestone.first` kinds), and a stuck train's last call */
  private readonly firsts = new Set<number>();
  private readonly stuckAt = new Map<number, number>();
  /** the game says whether nothing has been earned yet: a first delivery is then a first */
  private deliveries = 0;
  noIncomeYet: (() => boolean) | null = null;
  private streak: Streak = { count: 0, at: -1e9 };
  private readonly cashTimes: number[] = [];
  /** the player's recent income, for how big a payout sounds; null before the first */
  private payoutRef: number | null = null;
  /** the music elements that play through the bus, and the level each is set to */
  private readonly elGain = new WeakMap<HTMLAudioElement, GainNode>();
  private readonly elLevel = new WeakMap<HTMLAudioElement, number>();
  private placeChain = { n: 0, at: -1e9 };
  /** where the camera looks, for positional sounds; null before the game gives it */
  private listener: VoiceView | null = null;
  /** the train the player follows or has selected: the one that whistles in */
  focusTrain: number | null = null;
  private trainVoices: TrainVoices | null = null;
  /** the music steps back for a reward: 1 is untouched */
  private duckLevel = 1;
  private duckTimer = 0;
  private listening = false;

  /** Where the camera looks. Called every frame by the game; nothing is allocated. */
  setView(view: VoiceView | null) {
    this.listener = view;
  }

  /** The trains running: their voices follow speed and position. `paused` silences them. */
  updateTrains(dt: number, trains: readonly VoiceTrain[], clockSpeed: number, paused: boolean) {
    if (!this.unlocked || this.silent) return;
    const ctx = this.synth.ensure();
    const bus = this.synth.busInput;
    if (!ctx || !bus) return;
    this.trainVoices ??= new TrainVoices(ctx, bus);
    this.trainVoices.update(
      dt,
      trains,
      this.listener,
      clockSpeed,
      paused || ctx.state !== 'running',
      groupGain(this, 'trains') * TRAIN_VOICE_LEVEL,
    );
  }

  /** Counters for the capture scripts and the debug panel. */
  get stats() {
    return {
      peakVoices: this.budget.peak,
      denied: this.budget.denied,
      trainVoices: this.trainVoices?.voices ?? 0,
      peakTrainVoices: this.trainVoices?.peak ?? 0,
      ...this.synth.reduction,
    };
  }

  /** Step the music back to `depth` of its level for `holdMs`, then bring it back over `releaseMs`. */
  duck(depth: number, holdMs: number, releaseMs: number) {
    const started = performance.now();
    const from = this.duckLevel;
    const target = Math.min(depth, from);
    if (this.duckTimer) clearTimeout(this.duckTimer);
    const step = () => {
      const t = performance.now() - started;
      let level: number;
      if (t < 60) level = from + (target - from) * (t / 60);
      else if (t < 60 + holdMs) level = target;
      else if (t < 60 + holdMs + releaseMs)
        level = target + (1 - target) * ((t - 60 - holdMs) / releaseMs);
      else level = 1;
      this.duckLevel = level;
      this.applyDuck();
      // run until the whole envelope has passed, not until the level is back at 1: the first step
      // happens at t = 0 (a coarse clock) where the level is still 1
      const over = t >= 60 + holdMs + releaseMs;
      this.duckTimer = over ? 0 : (globalThis.setTimeout(step, 30) as unknown as number);
    };
    step();
  }

  /** The element's level follows the duck. */
  private applyDuck() {
    const el = this.musicEl;
    if (el && !this.fading && this.musicLevel > 0) this.setLevel(el, this.musicOut);
  }

  /**
   * An element's level: its own volume, or the gain of its place in the bus once the context runs
   * (the sound of the music then goes through the same master, compressor and limiter as the
   * effects, and a duck is a gain ramp, not a timer's steps on the element).
   */
  private setLevel(el: HTMLAudioElement, v: number) {
    this.elLevel.set(el, v);
    const g = this.elGain.get(el);
    if (g) {
      if (el.volume !== 1) el.volume = 1;
      g.gain.setTargetAtTime(v, g.context.currentTime, 0.02);
    } else el.volume = v;
  }

  private levelOf(el: HTMLAudioElement): number {
    return this.elLevel.get(el) ?? el.volume;
  }

  /** Once the context runs, a playing or waiting music element joins the bus; it does so only once. */
  private route(el: HTMLAudioElement) {
    if (this.elGain.has(el) || typeof window === 'undefined') return;
    const g = this.synth.routeElement(el);
    if (!g) return;
    this.elGain.set(el, g);
    this.setLevel(el, this.elLevel.get(el) ?? el.volume);
  }

  /**
   * Unlock on the first user gesture. The listeners are added by the first call that needs
   * them (the boot's applyMusic) rather than at import, so the module loads without a window.
   */
  private listen() {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    const unlock = () => this.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
  }

  unlock() {
    const ctx = this.synth.ensure();
    if (!ctx) return;
    this.synth.markGesture();
    if (!this.unlocked) {
      this.unlocked = true;
      for (const f of this.onUnlock.splice(0)) f();
    }
    this.applyMusic();
  }

  private onUnlock: (() => void)[] = [];
  /** Run `fn` at once if sound can play, else at the first gesture that unlocks it. */
  whenUnlocked(fn: () => void) {
    this.listen();
    if (this.unlocked) fn();
    else this.onUnlock.push(fn);
  }

  /** The element of the file playing now, created on first use. */
  private musicTrack(src: string): HTMLAudioElement {
    if (this.musicEl) return this.musicEl;
    const el = new Audio(src);
    el.loop = false;
    el.preload = 'auto';
    this.setLevel(el, this.musicOut);
    el.addEventListener('canplay', () => {
      if (this.musicEl !== el) return;
      // a synth loop may have been covering while the file loaded
      this.synth.stopMusic();
      this.applyMusic();
    });
    el.addEventListener('error', () => {
      if (this.musicEl === el) this.advanceMusic(true);
    });
    el.addEventListener('ended', () => {
      if (this.musicEl === el) this.advanceMusic();
    });
    // a media key or a headset works the element and not the bus, and the widget stays true to it
    const follow = () => this.followElement(el);
    el.addEventListener('pause', follow);
    el.addEventListener('play', follow);
    this.musicEl = el;
    el.load();
    return el;
  }

  /**
   * The element paused or played. The bus's own stops do not count: a track it let go of, one that
   * came to its end (the browser pauses it first), and silence, which must not leave the track
   * paused for when Music comes back. Read from the element, as its event comes after the call.
   */
  private followElement(el: HTMLAudioElement) {
    if (this.musicEl === el && !el.ended && this.musicLevel > 0) this.paused = el.paused;
  }

  /** The element's level: an element refuses anything over 1. */
  private get musicLevel() {
    return Math.min(1, musicGain(this));
  }

  /** What the element is set to: its level under the duck a reward may have put on it. */
  private get musicOut() {
    return this.musicLevel * this.duckLevel;
  }

  /** A track the bus is done with stops, and gives up the file the browser would hold on to. */
  private release(el: HTMLAudioElement) {
    el.pause();
    el.removeAttribute('src');
    el.load();
  }

  /** The file selected has changed: the old one stops, and the new one plays as the rest allows. */
  private changeTrack() {
    const old = this.musicEl;
    this.musicEl = null; // first: nothing the old element does from here on moves the music
    if (old) this.release(old);
    this.applyMusic();
    this.preload(); // a bus that cannot play yet still fetches the file that comes next
  }

  private advanceMusic(failed = false) {
    this.musicSets.next(failed);
    this.changeTrack();
  }

  /** On to the next track, as if this one had ended. An age change fading out comes first. */
  forward() {
    if (this.fading || this.musicSets.track === null) return;
    this.advanceMusic();
  }

  /** Back to the track played before this one; with none, nothing changes. */
  back() {
    if (this.fading || this.musicSets.back() === null) return;
    this.changeTrack();
  }

  /**
   * Pause the music, or let it play on from where it stood. No volume or setting changes. With
   * nothing to hear it does nothing: a pause no one could hear would hold the track back later.
   */
  togglePause() {
    if (this.musicLevel <= 0) return;
    this.paused = !this.paused;
    // at once, whatever keeps `applyMusic` back: a track fading out is the one to hear now
    if (this.paused) (this.fading ?? this.musicEl)?.pause();
    this.applyMusic();
  }

  /** What the now-playing widget shows. */
  get view(): MusicView {
    const track = this.musicSets.track;
    return {
      title: trackTitle(track),
      paused: this.paused,
      silent: this.musicLevel <= 0,
      held: this.held,
      canGoBack: !this.fading && this.musicSets.canGoBack,
      canGoForward: !this.fading && track !== null,
    };
  }

  /**
   * Keep the music from starting until `startMusic()`: a gesture still unlocks the sound effects
   * but starts no track and no synth loop, and `applyMusic` changes nothing. For the title screen,
   * before any music has started; music already playing is not stopped.
   */
  hold() {
    this.listen();
    this.held = true;
  }

  /**
   * Fetch the first track of the playlist now, without playing it, so it starts at once when the
   * music does. It needs no gesture. A track that fails is skipped and the next one is fetched in
   * its place. Does nothing outside a browser, with the music element already there, while an age
   * change fades the old track out (the end of the fade fetches the set selected last), or once
   * every file has failed.
   */
  preload() {
    this.listen();
    if (typeof Audio === 'undefined' || this.fading) return;
    const src = this.musicSets.track;
    if (src !== null) this.musicTrack(src);
  }

  /**
   * Let the music begin: end the `hold()`. It plays the first track at once when a gesture has
   * unlocked the bus, and on the first gesture otherwise (browsers refuse audio before one). With
   * no hold it changes nothing, so a second call neither restarts nor doubles the track.
   */
  startMusic() {
    this.listen();
    if (!this.held) return;
    this.held = false;
    this.applyMusic();
  }

  /**
   * Play the music without waiting for a gesture, where the browser lets this page play already:
   * Chrome does when a click on the page before this one, on the same site, led here (a menu, a
   * save slot or the world's growth reloads the page). The track is tried; if it plays, the bus
   * unlocks as a gesture would, and if the browser refuses, nothing changes and the first gesture
   * starts it. Does nothing while the music is held, at no music volume or with no file to try.
   */
  tryUnlock() {
    this.listen();
    if (this.unlocked || this.held || this.paused) return;
    if (this.fading || typeof Audio === 'undefined') return;
    const v = this.musicLevel;
    const src = this.musicSets.track;
    if (src === null || v <= 0) return;
    const el = this.musicTrack(src);
    this.setLevel(el, this.musicOut);
    // refused (no click to carry over), or the file failed: its own error event moves it on
    void el.play().then(
      () => {
        this.started(el, src);
        this.unlock();
      },
      () => {},
    );
  }

  /** A file is playing: this tab now remembers it, unless the bus has already let go of it. */
  private started(el: HTMLAudioElement, src: string) {
    if (this.musicEl === el) rememberPlayed(src);
  }

  /**
   * The player is in this age (an id of `src/data/ages.json`). When its set differs from the one
   * playing, the current track fades out over `MUSIC_FADE_MS` and the new set starts with its first
   * track in the step that stops the old one, never before. Nothing audible means no wait: before
   * the first gesture this only selects the set, and with no track or no music volume the new set
   * starts at once. A further change during the wait only selects again; the one start that
   * follows the fade is the set selected last.
   */
  setAge(id: string) {
    if (!this.musicSets.setAge(id)) return;
    if (this.fading) return;
    const old = this.musicEl;
    this.musicEl = null; // the old track's own events no longer move the music on
    if (!old || old.paused) {
      // nothing audible to fade out: a file fetched ahead is let go for the new set's first track
      if (old) {
        this.release(old);
        this.preload();
      }
      this.applyMusic();
      return;
    }
    this.fading = old;
    this.fadeOut(old, () => {
      this.fading = null;
      this.applyMusic();
    });
  }

  /**
   * Lower a track the bus has let go of to silence, then stop it and call `done`. Nothing to fade
   * (no music volume) stops it and calls `done` at once.
   */
  private fadeOut(el: HTMLAudioElement, done: () => void) {
    const from = this.musicLevel > 0 ? this.levelOf(el) : 0;
    const start = performance.now();
    const step = () => {
      const left = 1 - (performance.now() - start) / MUSIC_FADE_MS;
      if (left <= 0 || from <= 0) {
        this.release(el);
        done();
        return;
      }
      this.setLevel(el, from * left);
      setTimeout(step, 50);
    };
    step();
  }

  /**
   * Start, stop or re-level the music for the current master and music volumes and the pause. It
   * does nothing before the first gesture, while the music is held, or while an age change waits
   * for the old track to fade out: the handover ends with its own call.
   */
  applyMusic() {
    this.listen();
    if (!this.unlocked || this.held || this.fading) return;
    const v = this.musicLevel;
    const src = this.musicSets.track;
    if (src !== null) {
      const el = this.musicTrack(src);
      this.route(el);
      this.setLevel(el, this.musicOut);
      if (v <= 0 || this.paused) el.pause();
      // every gesture comes through here: a track that plays already is left alone
      else if (el.paused) {
        // autoplay is allowed here: applyMusic only runs after a gesture unlocked the bus
        void el.play().then(
          () => this.started(el, src),
          (error: DOMException) => {
            // playback refused (no gesture yet, or an undecodable file): keep the synth loop
            if (
              this.musicEl !== el ||
              error.name === 'NotAllowedError' ||
              error.name === 'AbortError'
            )
              return;
            this.advanceMusic(true);
          },
        );
      }
      this.synth.setMusicVolume(0);
      return;
    }
    if (v > 0 && !this.paused) {
      this.synth.startMusic();
      this.synth.setMusicVolume(v);
    } else this.synth.setMusicVolume(0);
  }

  /** The event's sound file, or null outside a browser (no `Audio`), where the synth plays it. */
  private probe(name: string): FileState | null {
    let f = this.files.get(name);
    if (f) return f;
    if (typeof Audio === 'undefined') return null;
    const el = new Audio(`/assets/audio/${name}.ogg`);
    f = { el, status: 'probing' };
    el.addEventListener('canplaythrough', () => (f!.status = 'ready'), { once: true });
    el.addEventListener('error', () => (f!.status = 'missing'), { once: true });
    el.load();
    this.files.set(name, f);
    return f;
  }

  constructor() {
    this.synth.onDuck = (depth, hold, release) => this.duck(depth, hold, release);
  }

  /** a click is waiting for the end of its handler, in case the handler opens or closes a screen */
  private clickPending = false;

  play(name: SoundEvent, given: SfxOpts = {}) {
    if (name === 'ui.open' || name === 'ui.close') this.clickPending = false;
    else if (name === 'ui.click' && typeof queueMicrotask === 'function' && !this.silent) {
      // a button that opens a screen sounds the screen, not the button too: the click waits for
      // its handler to finish, and the screen change, if there is one, takes its place
      this.clickPending = true;
      queueMicrotask(() => {
        if (!this.clickPending) return;
        this.clickPending = false;
        this.playNow(name, given);
      });
      return;
    }
    this.playNow(name, given);
  }

  private playNow(name: SoundEvent, given: SfxOpts) {
    this.listen();
    if (this.debugLog) console.debug(`[sfx] ${name}`);
    if (this.silent) return;
    let vol = groupGain(this, EVENT_GROUP[name]);
    if (vol <= 0) return;
    const now = performance.now();
    let opts = given;
    // the run of a delivery and the climb of a drag-laid line are the bus's to keep
    if (name === 'cash.earn' && opts.streak === undefined) {
      this.streak = streakAfter(this.streak, now / 1000);
      opts = { ...opts, streak: this.streak.count };
      if (opts.size === undefined) {
        opts.size = payoutSize(
          opts.amount ?? 0,
          opts.ref ?? this.payoutRef ?? undefined,
          opts.payout,
        );
        // a contract's payout is no measure of what the player earns day to day
        if (!opts.payout && opts.amount)
          this.payoutRef = nextPayoutRef(this.payoutRef, opts.amount);
      }
      const win = this.cashTimes;
      while (win.length > 0 && now - win[0]! > CROWD_WINDOW_S * 1000) win.shift();
      vol *= crowdGain(win.length);
      win.push(now);
    } else if (name === 'build.place' && opts.pitch === undefined) {
      const chain = this.placeChain;
      chain.n = now - chain.at < DRAG_GAP_MS ? chain.n + 1 : 0;
      chain.at = now;
      opts = { ...opts, pitch: dragPitch(chain.n) };
    }
    // where it happened: pan, distance and zoom; a sound beyond hearing is not played at all
    let sp = undefined;
    if (opts.pos && this.listener) {
      const s = this.listener.project(opts.pos.x, opts.pos.y);
      sp = spatialize(s.x, s.y, this.listener);
      if (!sp.audible) return;
    }
    if (name === 'train.whistle') {
      const id = opts.trainId ?? -1;
      if (
        !this.horns.allow(id, opts.mode ?? 'depart', now, {
          focused: id === this.focusTrain,
          audible: true,
        })
      )
        return;
    }
    if (name === 'milestone.first') {
      // each kind once: the game decides from the save's own state whether it is a first
      const kind = opts.kind ?? 0;
      if (this.firsts.has(kind)) return;
      this.firsts.add(kind);
    } else if (name === 'train.stuck') {
      const id = opts.trainId ?? -1;
      const last = this.stuckAt.get(id);
      if (last !== undefined && now >= last && now - last < STUCK_SPACING_S * 1000) return;
      this.stuckAt.set(id, now);
    } else if (name === 'train.deliver' && this.noIncomeYet?.() && !this.firsts.has(0)) {
      this.play('milestone.first', { kind: 0, delay: 1.1 });
    }
    if (name === 'train.deliver') {
      this.deliveries++;
      if (this.deliveries === 10) this.play('milestone.first', { kind: 4, delay: 1.1 });
      else if (this.deliveries === 25) this.play('milestone.first', { kind: 5, delay: 1.1 });
    }
    if (
      name === 'train.arrive' &&
      opts.trainId !== undefined &&
      !this.horns.arrival(opts.trainId, now)
    )
      return;
    if (!this.budget.request(now, VOICE_SPECS[name])) return;
    // a routine sound steps the music back a little, so it is heard without being louder
    const under = MUSIC_DUCK[name];
    // a drag lays a tile every 90 ms: only its first tile steps the music back
    const dragging = name === 'build.place' && this.placeChain.n > 0;
    if (under && !dragging && this.musicEl && !this.fading) this.duck(under[0], under[1], under[2]);
    // the long call of a train that comes in under the player's eye
    if (name === 'train.arrive' && opts.trainId !== undefined && opts.trainId === this.focusTrain)
      this.play('train.whistle', { ...opts, mode: 'arrive', delay: ARRIVE_WHISTLE_DELAY_S });
    const f = this.probe(name);
    if (f?.status === 'ready') {
      try {
        const inst = f.el.cloneNode() as HTMLAudioElement;
        inst.volume = Math.min(1, vol);
        void inst.play().catch(() => {});
        return;
      } catch {
        /* fall through to the synth */
      }
    }
    this.synth.play(name, vol, opts, sp);
  }
}
export const audio = new AudioBus();
export function sfx(name: SoundEvent, opts?: SfxOpts) {
  audio.play(name, opts);
}
/** Run `fn` with no sound effects: what the game lays by itself at the start makes no noise. */
export function silently<T>(fn: () => T): T {
  audio.silent = true;
  try {
    return fn();
  } finally {
    audio.silent = false;
  }
}
