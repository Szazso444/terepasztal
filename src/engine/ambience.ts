import { renderPink } from './soundMath';

/** The tab is hidden. Outside a browser (tests) there is no document and nothing is hidden. */
const tabHidden = () => typeof document !== 'undefined' && document.hidden;

/** The loudest the rain gets, as a gain on the bed: a soft wash, never a hiss of steam. */
const RAIN_LEVEL = 0.08;
/** The wind's resting level; a storm lifts it. */
const WIND_LEVEL = 0.12;

/**
 * The beds of the world: a wind of two slowly breathing bands of pink noise (a storm blows it up),
 * rain as a high wash with single drops on it, birds by day (two kinds, a three-note song and a
 * two-note whistle) and crickets after dusk. The wind and the rain are the Weather volume; the
 * calls are the Environment volume. A hidden tab silences all of it. Everything joins the sound
 * bus when it is given (so it shares the compressor), or goes straight to the speakers.
 */
export class Ambience {
  private ctx: AudioContext | null = null;
  /** all of it, silent while the tab is hidden */
  private out: GainNode | null = null;
  /** the Weather volume */
  private weather: GainNode | null = null;
  /** the Environment volume */
  private environment: GainNode | null = null;
  private wind: GainNode | null = null;
  private windHigh: GainNode | null = null;
  private rainBed: GainNode | null = null;
  private drop: AudioBuffer | null = null;
  private nextCall = 0;
  private nextDrop = 0;
  private init(ctx: AudioContext, sink?: AudioNode) {
    this.ctx = ctx;
    // muting a hidden tab only matters once the beds exist, so the listener is added here, once,
    // rather than at import
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => {
        if (this.ctx && this.out)
          this.out.gain.setTargetAtTime(tabHidden() ? 0 : 1, this.ctx.currentTime, 0.15);
      });
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(sink ?? ctx.destination);
    const volume = () => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(this.out!);
      return gain;
    };
    this.weather = volume();
    this.environment = volume();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 8, ctx.sampleRate);
    buffer.getChannelData(0).set(renderPink(buffer.length, Math.random));
    // a bed: pink noise through a filter (and a second) into its own gain, from a random place
    const bed = (
      type: BiquadFilterType,
      frequency: number,
      q: number,
      extra?: BiquadFilterType,
      extraF = 0,
    ) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = frequency;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      source.connect(filter);
      let tail: AudioNode = filter;
      if (extra) {
        const f2 = ctx.createBiquadFilter();
        f2.type = extra;
        f2.frequency.value = extraF;
        tail.connect(f2);
        tail = f2;
      }
      tail.connect(gain);
      gain.connect(this.weather!);
      source.start(0, Math.random() * 7);
      return gain;
    };
    this.wind = bed('bandpass', 320, 0.7);
    this.windHigh = bed('bandpass', 900, 1.2);
    this.rainBed = bed('highpass', 1200, 0.5, 'lowpass', 7000);
    // each wind band breathes on its own slow cycle, so the wind has no loop to hear
    for (const [gain, rate] of [
      [this.wind, 0.07],
      [this.windHigh, 0.11],
    ] as const) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate + Math.random() * 0.02;
      const depth = ctx.createGain();
      depth.gain.value = 0.02;
      lfo.connect(depth);
      depth.connect(gain.gain);
      lfo.start();
    }
    // one raindrop: 1.5 ms of noise
    this.drop = ctx.createBuffer(
      1,
      Math.max(8, Math.floor(ctx.sampleRate * 0.0015)),
      ctx.sampleRate,
    );
    const d = this.drop.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  }

  /**
   * Called every frame. `rain` and `night` run 0..1; `gust` 0..1 is how hard the wind blows (a
   * storm is 1).
   */
  update(
    ctx: AudioContext,
    weather: number,
    environment: number,
    rain: number,
    night: number,
    gust = 0,
    sink?: AudioNode,
  ) {
    if (!this.ctx) this.init(ctx, sink);
    const now = ctx.currentTime;
    this.out!.gain.setTargetAtTime(tabHidden() ? 0 : 1, now, 0.2);
    this.weather!.gain.setTargetAtTime(weather, now, 0.2);
    this.environment!.gain.setTargetAtTime(environment, now, 0.2);
    const blow = WIND_LEVEL * (1 + 1.6 * gust + 0.4 * rain);
    this.wind!.gain.setTargetAtTime(blow, now, 1.2);
    this.windHigh!.gain.setTargetAtTime(blow * 0.45, now, 1.2);
    this.rainBed!.gain.setTargetAtTime(RAIN_LEVEL * rain, now, 0.8);
    if (!tabHidden() && weather > 0 && rain > 0.05 && now >= this.nextDrop)
      this.raindrops(ctx, now, rain);
    if (tabHidden() || environment <= 0 || now < this.nextCall || rain > 0.35) return;
    this.nextCall = now + (night > 0.5 ? 3 : 7) + Math.random() * 12;
    if (night > 0.5) this.crickets(ctx, now);
    else this.bird(ctx, now);
  }

  /** Drops on the wash: 20 to 80 a second, by how hard it rains, each a little different. */
  private raindrops(ctx: AudioContext, now: number, rain: number) {
    this.nextDrop = now + 1 / (20 + 60 * rain);
    const src = ctx.createBufferSource();
    src.buffer = this.drop;
    src.playbackRate.value = 0.6 + Math.random() * 1.6;
    const g = ctx.createGain();
    g.gain.value = (0.05 + Math.random() * 0.08) * rain;
    src.connect(g);
    g.connect(this.weather!);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(now);
  }

  /** One chirp: a glide with a fast flutter on it, panned where the bird sits. */
  private chirp(
    ctx: AudioContext,
    start: number,
    from: number,
    to: number,
    length: number,
    level: number,
    pan: number,
    flutter: number,
  ) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const am = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    const p = ctx.createStereoPanner();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    am.gain.value = 0.65;
    lfo.frequency.value = flutter;
    lfoDepth.gain.value = 0.35;
    lfo.connect(lfoDepth);
    lfoDepth.connect(am.gain);
    p.pan.value = pan;
    // a syrinx has harmonics: a second voice an octave up, a third as loud
    const osc2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    g2.gain.value = 0.3;
    osc2.frequency.setValueAtTime(from * 2, start);
    osc2.frequency.exponentialRampToValueAtTime(to * 2, start + length);
    osc2.connect(g2);
    g2.connect(gain);
    osc2.start(start);
    osc2.stop(start + length + 0.02);
    osc.connect(gain);
    gain.connect(am);
    am.connect(p);
    p.connect(this.environment!);
    osc.start(start);
    lfo.start(start);
    osc.stop(start + length + 0.02);
    lfo.stop(start + length + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
      am.disconnect();
      p.disconnect();
      lfo.disconnect();
      lfoDepth.disconnect();
      osc2.disconnect();
      g2.disconnect();
    };
  }

  /** A bird: a three-note song climbing and falling, or a two-note whistle. */
  private bird(ctx: AudioContext, now: number) {
    const pan = Math.random() * 1.4 - 0.7;
    const base = 0.95 + Math.random() * 0.12;
    if (Math.random() < 0.6) {
      this.chirp(ctx, now, 2400 * base, 3300 * base, 0.1, 0.085, pan, 25);
      this.chirp(ctx, now + 0.13, 3300 * base, 3600 * base, 0.08, 0.075, pan, 25);
      this.chirp(ctx, now + 0.25, 3500 * base, 2800 * base, 0.12, 0.07, pan, 25);
    } else {
      this.chirp(ctx, now, 1700 * base, 2100 * base, 0.22, 0.085, pan, 6);
      this.chirp(ctx, now + 0.3, 2100 * base, 1500 * base, 0.3, 0.075, pan, 6);
    }
  }

  /** Crickets: bursts of 4.2 kHz gated at 18 Hz, in groups of three. */
  private crickets(ctx: AudioContext, now: number) {
    const pan = Math.random() * 1.4 - 0.7;
    const osc = ctx.createOscillator();
    const gate = ctx.createGain();
    const p = ctx.createStereoPanner();
    osc.type = 'sine';
    osc.frequency.value = 4200 * (0.97 + Math.random() * 0.06);
    gate.gain.setValueAtTime(0, now);
    let end = now;
    for (let group = 0; group < 3; group++) {
      const t0 = now + group * 0.55;
      for (let k = 0; k < 7; k++) {
        const t = t0 + k / 18;
        gate.gain.setValueAtTime(0.03, t);
        gate.gain.setValueAtTime(0, t + 0.028);
        end = t + 0.03;
      }
    }
    p.pan.value = pan;
    osc.connect(gate);
    gate.connect(p);
    p.connect(this.environment!);
    osc.start(now);
    osc.stop(end + 0.02);
    osc.onended = () => {
      osc.disconnect();
      gate.disconnect();
      p.disconnect();
    };
  }
}
