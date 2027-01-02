import { Synth, type ElementRoute } from './synth';
import { Ambience } from './ambience';
import { DEFAULT_VOLUMES, EVENT_GROUP, groupGain, musicGain, type SoundGroup } from './audioGroups';
import { crossfadeGains, fadePosition, MUSIC_FADE_MS } from './musicFade';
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
  underground,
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
 * set (`setAge`, `musicForAge`): the four Steam tracks in the Steam Age, the four general ones
 * from Diesel on, each set opening on its first track once a tab and then shuffled rounds. When an
 * age change switches the set, the track playing crossfades into the new set's first track over
 * `MUSIC_FADE_MS` (equal power; the age-up sound ducks the music over it as it does any music).
 * The two elements overlap only for that fade, and anything that would leave both ends it first.
 * If every file of the age's set fails, the general set plays; if those fail too, the synthesized
 * loop takes over. Volumes come from settings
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

export { MUSIC_FADE_MS };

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
  /** there is a track to go back to */
  canGoBack: boolean;
  /** there is a track to go on to */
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
   * The old track, while an age change crossfades it into `musicEl`, the new set's first track.
   * It is the bus's own and no event of it moves the music; `endFade` lets it go.
   */
  private fading: HTMLAudioElement | null = null;
  /** when the crossfade began (the new track is playing), null while the new track loads */
  private fadeStart: number | null = null;
  private fadeTimer = 0;
  /** the track that fades out, for the title: it is the one heard until the new one is */
  private fadingTrack: string | null = null;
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
  /**
   * whether this page's first delivery came in a game that had earned nothing yet: only then are
   * the tenth and twenty-fifth deliveries counted here the game's own, and not a loaded game's
   * hundredth and more (null until the first delivery)
   */
  private freshGame: boolean | null = null;
  noIncomeYet: (() => boolean) | null = null;
  private streak: Streak = { count: 0, at: -1e9 };
  private readonly cashTimes: number[] = [];
  /** the player's recent income, for how big a payout sounds; null before the first */
  private payoutRef: number | null = null;
  /** the music elements that play through the bus, and the level each is set to */
  private readonly elRoute = new WeakMap<HTMLAudioElement, ElementRoute>();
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
  /** the duck running: its depth, and when (`performance.now`) its hold and its release end */
  private duckTarget = 1;
  private duckHeldUntil = 0;
  private duckEndsAt = 0;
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

  /**
   * Step the music back to `depth` of its level for `holdMs`, then bring it back over `releaseMs`.
   * A duck that arrives while another runs keeps the deeper level and the later end of the hold
   * and of the release, so a click under a fanfare never brings the music up early.
   */
  duck(depth: number, holdMs: number, releaseMs: number) {
    const started = performance.now();
    const from = this.duckLevel;
    const running = started < this.duckEndsAt;
    // a duck still on its way down or held has not reached `duckTarget` in `duckLevel` yet
    const held = started < this.duckHeldUntil;
    const target = Math.min(depth, held ? this.duckTarget : from);
    const holdEnd = Math.max(started + 60 + holdMs, running ? this.duckHeldUntil : 0);
    const end = Math.max(started + 60 + holdMs + releaseMs, running ? this.duckEndsAt : 0);
    this.duckTarget = target;
    this.duckHeldUntil = holdEnd;
    this.duckEndsAt = end;
    if (this.duckTimer) clearTimeout(this.duckTimer);
    const step = () => {
      const now = performance.now();
      const t = now - started;
      let level: number;
      if (t < 60) level = from + (target - from) * (t / 60);
      else if (now < holdEnd) level = target;
      else if (now < end) level = target + (1 - target) * ((now - holdEnd) / (end - holdEnd));
      else level = 1;
      this.duckLevel = level;
      this.applyDuck();
      // run until the whole envelope has passed, not until the level is back at 1: the first step
      // happens at t = 0 (a coarse clock) where the level is still 1
      const over = now >= end;
      this.duckTimer = over ? 0 : (globalThis.setTimeout(step, 30) as unknown as number);
    };
    step();
  }

  /** The element's level follows the duck. */
  private applyDuck() {
    if (this.musicLevel > 0) this.refreshLevels();
  }

  /** The level an element is set to: the music's out level, scaled by its side of a crossfade. */
  private levelFor(el: HTMLAudioElement): number {
    if (!this.fading) return this.musicOut;
    const g = crossfadeGains(fadePosition(this.fadeStart, performance.now()));
    return this.musicOut * (el === this.fading ? g.out : g.in);
  }

  /** Both elements of the music, the one fading out if there is one, at the level they should have. */
  private refreshLevels() {
    if (this.musicEl) this.setLevel(this.musicEl, this.levelFor(this.musicEl));
    if (this.fading) this.setLevel(this.fading, this.levelFor(this.fading));
  }

  /** Let the old track of a crossfade go now and leave the new one at its full level. */
  private endFade() {
    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = 0;
    const old = this.fading;
    this.fading = null;
    this.fadeStart = null;
    this.fadingTrack = null;
    if (old) this.release(old);
    if (this.musicEl && this.musicLevel > 0) this.setLevel(this.musicEl, this.musicOut);
  }

  /** The new track is playing: the levels move along the curve until it is over. */
  private beginFade() {
    this.fadeStart = performance.now();
    const step = () => {
      this.fadeTimer = 0;
      if (!this.fading) return;
      if (fadePosition(this.fadeStart, performance.now()) >= 1) return this.endFade();
      this.refreshLevels();
      this.fadeTimer = globalThis.setTimeout(step, 50) as unknown as number;
    };
    step();
  }

  /**
   * An element's level: its own volume, or the gain of its place in the bus once the context runs
   * (the sound of the music then goes through the same master, compressor and limiter as the
   * effects, and a duck is a gain ramp, not a timer's steps on the element).
   */
  private setLevel(el: HTMLAudioElement, v: number) {
    this.elLevel.set(el, v);
    const g = this.elRoute.get(el)?.gain;
    if (g) {
      if (el.volume !== 1) el.volume = 1;
      g.gain.setTargetAtTime(v, g.context.currentTime, 0.02);
    } else el.volume = v;
  }

  /** Once the context runs, a playing or waiting music element joins the bus; it does so only once. */
  private route(el: HTMLAudioElement) {
    if (this.elRoute.has(el) || typeof window === 'undefined') return;
    const route = this.synth.routeElement(el);
    if (!route) return;
    this.elRoute.set(el, route);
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
    this.setLevel(el, this.levelFor(el));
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
    // the crossfade runs from the moment the new track is heard, not from when it was asked for
    el.addEventListener('playing', () => {
      if (this.musicEl === el && this.fading && this.fadeStart === null) this.beginFade();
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

  /**
   * A track the bus is done with stops, gives up the file the browser would hold on to and leaves
   * the bus. It is never played again: every track gets a new element (`musicTrack`).
   */
  private release(el: HTMLAudioElement) {
    el.pause();
    el.removeAttribute('src');
    el.load();
    const route = this.elRoute.get(el);
    route?.source.disconnect();
    route?.gain.disconnect();
    this.elRoute.delete(el);
    this.elLevel.delete(el);
  }

  /** The file selected has changed: the old one stops, and the new one plays as the rest allows. */
  private changeTrack() {
    this.endFade(); // a skip or a failure cuts a crossfade short: one track is left, at full level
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

  /** On to the next track, as if this one had ended. A crossfade under way ends first. */
  forward() {
    if (this.musicSets.track === null) return;
    this.advanceMusic();
  }

  /** Back to the track played before this one; with none, nothing changes. */
  back() {
    if (this.musicSets.back() === null) return;
    this.changeTrack();
  }

  /**
   * Pause the music, or let it play on from where it stood. No volume or setting changes. With
   * nothing to hear it does nothing: a pause no one could hear would hold the track back later.
   */
  togglePause() {
    if (this.musicLevel <= 0) return;
    this.paused = !this.paused;
    // a crossfade does not wait through a pause: it ends, so the track left is the one to resume
    if (this.paused) {
      this.endFade();
      this.musicEl?.pause(); // at once, whatever keeps applyMusic back (a hold)
    }
    this.applyMusic();
  }

  /** What the now-playing widget shows. */
  get view(): MusicView {
    const track = this.musicSets.track;
    // until the new set's first track is heard the old one still plays, and it is what is shown
    const heard = this.fading && this.fadeStart === null ? this.fadingTrack : track;
    return {
      title: trackTitle(heard),
      paused: this.paused,
      silent: this.musicLevel <= 0,
      held: this.held,
      canGoBack: this.musicSets.canGoBack,
      canGoForward: track !== null,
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
   * change crossfades, or once every file has failed.
   */
  preload() {
    this.listen();
    if (typeof Audio === 'undefined') return;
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
    if (typeof Audio === 'undefined') return;
    const v = this.musicLevel;
    const src = this.musicSets.track;
    if (src === null || v <= 0) return;
    const el = this.musicTrack(src);
    this.setLevel(el, this.levelFor(el));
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
   * playing, the track playing crossfades into the new set's first track over `MUSIC_FADE_MS`:
   * both play, the old one's level falling and the new one's rising, from the moment the new one
   * is heard. Nothing audible means nothing to fade: before the first gesture, while paused, with
   * no music volume or with the track only fetched ahead, the old element is let go and the new
   * set's first track is the one selected, silently, to start as the rest allows. A further change
   * during a crossfade ends it first: the track the first one brought in is what fades out.
   */
  setAge(id: string) {
    const before = this.musicSets.track;
    if (!this.musicSets.setAge(id)) return;
    this.endFade();
    const old = this.musicEl;
    this.musicEl = null; // the old track's own events no longer move the music on
    if (!old || old.paused || this.musicLevel <= 0 || this.paused || this.held) {
      // nothing audible to fade out: a file fetched ahead is let go for the new set's first track
      if (old) {
        this.release(old);
        this.preload();
      }
      this.applyMusic();
      return;
    }
    this.fading = old;
    this.fadeStart = null;
    this.fadingTrack = before;
    const src = this.musicSets.track;
    if (src === null) {
      this.endFade();
      this.applyMusic();
      return;
    }
    const el = this.musicTrack(src);
    this.route(el);
    this.setLevel(el, 0); // silent until it plays; the curve raises it
    this.applyMusic();
  }

  /**
   * Start, stop or re-level the music for the current master and music volumes and the pause. It
   * does nothing before the first gesture or while the music is held. During a crossfade it works
   * the new track; mute or a pause ends the fade first.
   */
  applyMusic() {
    this.listen();
    if (!this.unlocked || this.held) return;
    const v = this.musicLevel;
    const src = this.musicSets.track;
    if (this.fading && (src === null || v <= 0 || this.paused)) this.endFade();
    if (src !== null) {
      const el = this.musicTrack(src);
      this.route(el);
      this.refreshLevels(); // both tracks of a crossfade follow a change of the sliders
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

  /** wall-clock ms until which a train's delivery chime is held back (`holdDelivery`) */
  private payoutUntil = 0;
  /**
   * A contract has just paid out: for `ms` the delivery that paid it plays no chime of its own, so
   * the payout is one clear moment (`train.deliver`, and the first-delivery stinger behind it).
   */
  holdDelivery(ms: number) {
    this.payoutUntil = performance.now() + ms;
  }
  /** one more delivery this page has heard; the first decides whether the game is a fresh one */
  private countDelivery() {
    if (this.freshGame === null) this.freshGame = this.noIncomeYet?.() ?? false;
    this.deliveries++;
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
      if (opts.below) sp = underground(sp);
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
    // a contract paid out at this delivery: its fanfare is the one moment, the train's own
    // delivery chime and the "first delivery" stinger would be a second and a third voice on it
    if (name === 'train.deliver' && now < this.payoutUntil) {
      this.countDelivery();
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
      this.countDelivery();
      if (this.freshGame && this.deliveries === 10)
        this.play('milestone.first', { kind: 4, delay: 1.1 });
      else if (this.freshGame && this.deliveries === 25)
        this.play('milestone.first', { kind: 5, delay: 1.1 });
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
    if (under && !dragging && this.musicEl) this.duck(under[0], under[1], under[2]);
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
