import type { SoundEvent } from './audio';
import { renderImpulse, renderPink, type Spatial, type SfxOpts } from './soundMath';
import { RECIPES, SYNTH_TRIM_DB } from './sfxRecipes';

/** A music element's place in the bus. */
export interface ElementRoute {
  source: AudioNode;
  gain: GainNode;
}

/** What a sustained or percussive voice is built from (`Synth.tone`). */
export interface ToneOpts {
  attack?: number;
  decay?: number;
  slideTo?: number;
  /** vibrato depth in Hz, at `vibratoRate` */
  vibrato?: number;
  vibratoRate?: number;
  lowpass?: number;
  /** the lowpass opens or closes to this over the voice */
  lowpassTo?: number;
  bandpass?: number;
  q?: number;
  /** cents */
  detune?: number;
  /** a flat hold of this many seconds after the attack, then a release of `decay` */
  hold?: number;
  /** reverb send, 0..1 */
  send?: number;
  /** the pitch starts this fraction flat and rises to `freq` in `scoopTime`: a horn's breath */
  scoop?: number;
  scoopTime?: number;
}

export interface NoiseOpts {
  bandpass?: number;
  sweepTo?: number;
  q?: number;
  highpass?: number;
  lowpass?: number;
  pink?: boolean;
  /** seconds to rise to `vol`; the default is the 2 ms of a tick */
  attack?: number;
  send?: number;
}

export interface BellOpts {
  dur?: number;
  /** FM index at the strike; it decays to nothing in 0.35 s */
  index?: number;
  /** modulator to carrier */
  ratio?: number;
  send?: number;
  attack?: number;
  /** the FM index settles here (times the pitch) instead of fading to nothing, and does so over 0.7 of `dur` */
  floor?: number;
  /** extra sine partials: [ratio to the pitch, gain, share of `dur` it rings] */
  partials?: readonly (readonly [number, number, number])[];
  /** the partials are detuned by up to this many cents, each a different way, every play */
  spread?: number;
}

/**
 * Procedural sound effects and an ambient music loop built on the Web Audio API. Nothing here
 * needs an asset file; the audio bus falls back to this synth for any event without an .ogg.
 *
 * Every sound goes into one bus: a low shelf, a compressor, a hard limiter and a gentle master
 * gain, with a generated-impulse reverb that bells and whistles are sent to. Noise comes from two
 * buffers made once (white and pink) played from a random offset, so a sound heard a thousand
 * times is never the same waveform twice.
 */
export class Synth {
  private ctx: AudioContext | null = null;
  /** the bus input: everything connects here (or to a positional strip that does) */
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer = 0;
  private nextNoteAt = 0;
  private melodyIdx = 3;
  private beat = 0;
  private drone: OscillatorNode[] = [];
  private gestureSeen = false;
  private white: AudioBuffer | null = null;
  private pink: AudioBuffer | null = null;
  private verb: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private outGain: GainNode | null = null;
  /** where the sound being built goes: the bus, or a positional strip in front of it */
  private cur: AudioNode | null = null;
  /** a reward asks the music to step back: depth (0..1 of full), hold and release in ms */
  onDuck: ((depth: number, holdMs: number, releaseMs: number) => void) | null = null;

  /** A real user gesture happened: sounds may be scheduled even while resume() is pending. */
  markGesture() {
    this.gestureSeen = true;
  }

  /** Must be called from a user gesture at least once; safe to call repeatedly. */
  ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
      return this.ctx;
    }
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.attach(new AC());
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Build the bus on a context: the real one, or an offline one for a render. Everything the
   * synth plays goes through it.
   */
  attach(ctx: BaseAudioContext) {
    this.ctx = ctx as AudioContext;
    const input = ctx.createGain();
    input.gain.value = 1;
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'lowshelf';
    shelf.frequency.value = 80;
    shelf.gain.value = -2;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    // the last line of defence: nothing a pile-up of rewards does gets past it
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    const out = ctx.createGain();
    out.gain.value = 0.9;
    input.connect(shelf);
    shelf.connect(comp);
    comp.connect(limiter);
    limiter.connect(out);
    out.connect(ctx.destination);
    this.master = input;
    this.cur = input;
    this.comp = comp;
    this.limiter = limiter;
    this.outGain = out;
    // the reverb send: a generated stereo impulse, no file
    const verbIn = ctx.createGain();
    verbIn.gain.value = 1;
    const conv = ctx.createConvolver();
    const [l, r] = renderImpulse(ctx.sampleRate, Math.random, 1.4);
    const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.getChannelData(0).set(l);
    ir.getChannelData(1).set(r);
    conv.buffer = ir;
    verbIn.connect(conv);
    conv.connect(input);
    this.verb = verbIn;
    // noise is made once
    const sr = ctx.sampleRate;
    this.white = ctx.createBuffer(1, Math.max(8, Math.floor(sr * 2)), sr);
    const w = this.white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    this.pink = ctx.createBuffer(1, Math.max(8, Math.floor(sr * 4)), sr);
    this.pink.getChannelData(0).set(renderPink(this.pink.length, Math.random));
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = 0;
    this.musicGain.connect(input);
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }
  /** The bus input, for the ambience and the train voices to join. Null before `ensure`. */
  get busInput(): AudioNode | null {
    return this.master;
  }
  /**
   * Take a music element into the bus: its sound goes through the master gain, the compressor and
   * the limiter with everything else, and the returned gain is its level (and its duck). The
   * source comes back with it, so both can be disconnected once the element is done with (an
   * element can be given a source only once). Null where that cannot be done yet (the context is
   * not running, or it is an offline one).
   */
  routeElement(el: HTMLMediaElement): ElementRoute | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || ctx.state !== 'running' || !('createMediaElementSource' in ctx))
      return null;
    try {
      const src = (ctx as AudioContext).createMediaElementSource(el);
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.master);
      return { source: src, gain: g };
    } catch {
      return null;
    }
  }
  /** The reverb send input, null before `ensure`. */
  get reverbSend(): AudioNode | null {
    return this.verb;
  }
  /** The last node before the speakers: what a capture taps. */
  get tap(): AudioNode | null {
    return this.outGain;
  }
  /** How hard the compressor and the limiter are working now, in dB (negative). */
  get reduction(): { compressor: number; limiter: number } {
    return {
      compressor: this.comp?.reduction ?? 0,
      limiter: this.limiter?.reduction ?? 0,
    };
  }
  /** The shared noise, for the train voices. */
  get noiseBuffers(): { white: AudioBuffer; pink: AudioBuffer } | null {
    return this.white && this.pink ? { white: this.white, pink: this.pink } : null;
  }

  // ------------------------------------------------------------------ primitives
  /** The sound being built goes through `dest`; a send adds the reverb. */
  private route(out: AudioNode, send = 0) {
    out.connect(this.cur ?? this.master!);
    if (send > 0 && this.verb) {
      const s = this.ctx!.createGain();
      s.gain.value = send;
      out.connect(s);
      s.connect(this.verb);
    }
  }

  tone(
    freq: number,
    type: OscillatorType,
    start: number,
    dur: number,
    vol: number,
    opts: ToneOpts = {},
  ) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    if (opts.scoop) {
      osc.frequency.setValueAtTime(freq * (1 - opts.scoop), start);
      osc.frequency.exponentialRampToValueAtTime(freq, start + (opts.scoopTime ?? 0.04));
    } else osc.frequency.setValueAtTime(freq, start);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(opts.slideTo, start + dur);
    if (opts.detune) osc.detune.value = opts.detune;
    const g = ctx.createGain();
    const a = opts.attack ?? 0.005;
    const rel = opts.decay ?? 0;
    let end: number;
    if (opts.hold !== undefined) {
      // a sustained voice: rise, stay, release
      end = start + a + opts.hold + rel;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(vol, start + a);
      g.gain.setValueAtTime(vol, start + a + opts.hold);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
      end = start + dur + rel;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), start + a);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
    }
    let out: AudioNode = g;
    const chain = (f: BiquadFilterNode) => {
      out.connect(f);
      out = f;
    };
    if (opts.bandpass) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = opts.bandpass;
      bp.Q.value = opts.q ?? 1;
      chain(bp);
    }
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(opts.lowpass, start);
      if (opts.lowpassTo) lp.frequency.exponentialRampToValueAtTime(opts.lowpassTo, end);
      chain(lp);
    }
    if (opts.vibrato) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = opts.vibratoRate ?? 6;
      const lg = ctx.createGain();
      lg.gain.value = opts.vibrato;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(start);
      lfo.stop(end + 0.05);
    }
    osc.connect(g);
    this.route(out, opts.send);
    osc.start(start);
    osc.stop(end + 0.05);
  }

  /** Noise from the shared buffers, from a random place in them. */
  noise(start: number, dur: number, vol: number, opts: NoiseOpts = {}) {
    const ctx = this.ctx!;
    const buf = (opts.pink ? this.pink : this.white)!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bufDur = buf.length / ctx.sampleRate;
    if (dur + 0.05 >= bufDur) src.loop = true;
    const offset = Math.random() * Math.max(0, bufDur - dur - 0.05);
    const g = ctx.createGain();
    const a = opts.attack ?? 0.002;
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + a);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    let out: AudioNode = g;
    const chain = (f: BiquadFilterNode) => {
      out.connect(f);
      out = f;
    };
    if (opts.bandpass) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = opts.q ?? 1.5;
      bp.frequency.setValueAtTime(opts.bandpass, start);
      if (opts.sweepTo) bp.frequency.exponentialRampToValueAtTime(opts.sweepTo, start + dur);
      chain(bp);
    }
    if (opts.highpass) {
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(opts.highpass, start);
      if (opts.sweepTo && !opts.bandpass)
        hp.frequency.exponentialRampToValueAtTime(opts.sweepTo, start + dur);
      hp.Q.value = opts.q ?? 0.5;
      chain(hp);
    }
    if (opts.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = opts.lowpass;
      chain(lp);
    }
    src.connect(g);
    this.route(out, opts.send);
    src.start(start, offset);
    src.stop(start + dur + 0.02);
  }

  /**
   * An FM bell: a sine carrier whose pitch a modulator at `ratio` times it bends, hard at the
   * strike and not at all after 0.35 s, under a 2 ms attack and an exponential decay. It rings
   * the way a struck thing does, with a bright edge that goes quiet, which a plain sine never has.
   */
  bell(freq: number, start: number, vol: number, opts: BellOpts = {}) {
    const ctx = this.ctx!;
    const dur = opts.dur ?? 0.6;
    const index = opts.index ?? 2.2;
    const a = opts.attack ?? 0.002;
    const car = ctx.createOscillator();
    car.type = 'sine';
    car.frequency.setValueAtTime(freq, start);
    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * (opts.ratio ?? 3.5), start);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(index * freq, start);
    if (opts.floor) mg.gain.exponentialRampToValueAtTime(opts.floor * freq, start + dur * 0.7);
    else mg.gain.exponentialRampToValueAtTime(0.01, start + Math.min(0.35, dur));
    mod.connect(mg);
    mg.connect(car.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, vol), start + a);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    car.connect(g);
    this.route(g, opts.send);
    car.start(start);
    mod.start(start);
    car.stop(start + dur + 0.05);
    mod.stop(start + dur + 0.05);
    // the other partials a struck thing rings with, each fading on its own clock
    for (const [ratio, gain, share] of opts.partials ?? []) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      if (opts.spread) o.detune.value = (Math.random() * 2 - 1) * opts.spread;
      const pg = ctx.createGain();
      const pd = Math.max(0.05, dur * share);
      pg.gain.setValueAtTime(0.0001, start);
      pg.gain.linearRampToValueAtTime(Math.max(0.0002, vol * gain), start + a);
      pg.gain.exponentialRampToValueAtTime(0.0001, start + pd);
      o.connect(pg);
      this.route(pg, opts.send);
      o.start(start);
      o.stop(start + pd + 0.05);
    }
  }

  // ------------------------------------------------------------------ effects
  /**
   * Play an event. `vol` is the player's volume for its group; `sp` places it (the bus works it
   * out from the listener); `opts` carry what the event knows (the delivery's streak, the train's
   * traction).
   */
  play(name: SoundEvent, vol: number, opts: SfxOpts = {}, sp?: Spatial) {
    const ctx = this.ensure();
    if (!ctx || vol <= 0 || (ctx.state !== 'running' && !this.gestureSeen)) return;
    const recipe = RECIPES[name];
    if (!recipe) return;
    const t = ctx.currentTime + 0.01 + Math.random() * 0.01 + Math.max(0, opts.delay ?? 0);
    const v = Math.min(1, vol) * 0.5 * Math.pow(10, (SYNTH_TRIM_DB[name] ?? 0) / 20);
    const strip = sp ? this.strip(sp) : null;
    this.cur = strip ?? this.master;
    try {
      recipe(this, t, v, opts);
    } finally {
      this.cur = this.master;
    }
  }

  /** A pan, a gain and, for a sound beyond the edge, a muffling filter in front of the bus. */
  private strip(sp: Spatial): AudioNode | null {
    const ctx = this.ctx!;
    if (sp.pan === 0 && sp.gain >= 0.999 && !sp.muffle) return null;
    const g = ctx.createGain();
    g.gain.value = sp.gain;
    let tail: AudioNode = g;
    if (sp.muffle) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = sp.muffle;
      tail.connect(lp);
      tail = lp;
    }
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = sp.pan;
      tail.connect(p);
      tail = p;
    }
    tail.connect(this.master!);
    return g;
  }

  /** The clock the recipes schedule on. */
  get now(): number {
    return this.ctx?.currentTime ?? 0;
  }

  /** Ask the music to step back for a reward. */
  duck(depth: number, holdMs: number, releaseMs: number) {
    this.onDuck?.(depth, holdMs, releaseMs);
  }

  // ------------------------------------------------------------------ music
  /** Slow modal loop: two-note drone plus a wandering pentatonic melody. */
  startMusic() {
    const ctx = this.ensure();
    if (!ctx || this.musicTimer) return;
    const g = this.musicGain!;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.connect(g);
    for (const [f, vol] of [
      [73.4, 0.5],
      [110, 0.35],
      [146.8, 0.12],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const og = ctx.createGain();
      og.gain.value = vol;
      o.connect(og);
      og.connect(lp);
      o.start();
      this.drone.push(o);
    }
    this.nextNoteAt = ctx.currentTime + 0.5;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 200);
  }
  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.musicGain) return;
    const SCALE = [146.8, 174.6, 196, 220, 261.6, 293.7, 349.2, 392];
    while (this.nextNoteAt < ctx.currentTime + 0.6) {
      const t = this.nextNoteAt;
      const beat = this.beat++;
      // melody on most beats, rests keep it sparse
      if (Math.random() < 0.72) {
        const stepR = Math.random();
        this.melodyIdx +=
          stepR < 0.3 ? -1 : stepR < 0.6 ? 1 : stepR < 0.7 ? 2 : stepR < 0.8 ? -2 : 0;
        this.melodyIdx = Math.max(0, Math.min(SCALE.length - 1, this.melodyIdx));
        const f = SCALE[this.melodyIdx];
        this.musicVoice(f, t, 1.1 + Math.random() * 0.8, 0.16);
        if (Math.random() < 0.25) this.musicVoice(f * 1.5, t + 0.05, 0.9, 0.06);
      }
      // low pulse every 4 beats
      if (beat % 4 === 0)
        this.musicVoice(73.4 * (beat % 8 === 0 ? 1 : 1.5), t, 1.6, 0.12, 'triangle');
      this.nextNoteAt += 1.4;
    }
  }
  private musicVoice(
    freq: number,
    start: number,
    dur: number,
    vol: number,
    type: OscillatorType = 'triangle',
  ) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(vol, start + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    o.connect(g);
    g.connect(lp);
    lp.connect(this.musicGain!);
    o.start(start);
    o.stop(start + dur + 0.05);
  }
  setMusicVolume(v: number) {
    if (!this.ctx || !this.musicGain) return;
    this.musicGain.gain.setTargetAtTime(
      Math.max(0, Math.min(1, v)) * 0.6,
      this.ctx.currentTime,
      0.3,
    );
  }
  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = 0;
    for (const o of this.drone) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
    }
    this.drone = [];
  }
}
