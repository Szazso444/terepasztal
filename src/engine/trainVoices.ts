import {
  chuffRate,
  clackRate,
  pickNearest,
  planVoices,
  renderChuff,
  renderClack,
  speedShare,
  spatialize,
  underground,
  TRAIN_VOICE_CAP,
  type ListenerView,
  type Traction,
} from './soundMath';

/** What a train voice reads of a train. `Train` has all of it. */
export interface VoiceTrain {
  id: number;
  speed: number;
  state: string;
  headPos: { x: number; y: number } | null;
  /** its head is under the ground: its voice is muffled */
  headBelow?: boolean;
  locoDef: { type: 'steam' | 'diesel' | 'electric'; gauge?: string };
}

/** The camera as the voices see it: its size and zoom, and where a tile lands on the screen. */
export interface VoiceView extends ListenerView {
  project(tx: number, ty: number): { x: number; y: number };
}

interface Slot {
  id: number;
  traction: Traction;
  /** all of this train's sound: gain by position, pan, muffling */
  gain: GainNode;
  pan: StereoPannerNode | null;
  lp: BiquadFilterNode;
  chuffBus: GainNode;
  clackBus: GainNode;
  /** the engine's persistent oscillators, for diesel, electric and magnetic */
  oscs: OscillatorNode[];
  engine: GainNode | null;
  filter: BiquadFilterNode | null;
  chuffPhase: number;
  clackPhase: number;
  chuffN: number;
  clackN: number;
  /** the level the slot is fading to */
  lastGain: number;
  /** the speed the voice sounds at: it follows the train's with a coast-down when it stops */
  v: number;
  /** where a standing steam engine's slow breathing goes */
  idleBus: GainNode;
  idlePhase: number;
}

const FRAME_STEP = 0.05;
/** Seconds the voice takes to come down to the train's speed: the coast after a stop. */
const COAST_S = 0.5;
/** Below this a voice is the idling of a train that stands, not a train running. */
const IDLE_SPEED = 0.04;
/** How loud a standing train is next to a running one. */
const IDLE_SHARE = 0.8;

/**
 * The sound of trains running: one voice per train among the six nearest the centre of the
 * screen. A steam engine chuffs in time with its speed, a diesel idles at a throttle, an electric
 * whines up with speed, a maglev hums, and every wheeled train clacks over the rail joints, all
 * panned and hushed by where the train is on screen. The one-shots are two pre-rendered sample
 * sets, so a chuff costs one buffer source, and the whole update runs 20 times a second, not per
 * frame. Pause silences it, and so does a hidden tab.
 *
 * A train that stops does not cut out: its voice coasts down over a second or two, and the one
 * standing train nearest the centre that is loading idles quietly (a steam engine breathes, a
 * diesel ticks over, an electric hums), so the dwell is not dead air.
 */
export class TrainVoices {
  private slots = new Map<number, Slot>();
  private pool: Slot[] = [];
  private out: GainNode;
  private chuffs: AudioBuffer[] = [];
  private clacks: AudioBuffer[] = [];
  private acc = 0;
  private cands: {
    id: number;
    d: number;
    t: VoiceTrain;
    sp: { pan: number; gain: number; muffle: number };
    idle: boolean;
  }[] = [];
  private wanted: number[] = [];
  private current: number[] = [];
  /** the most voices that sounded at once, since `resetPeak` */
  peak = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    bus: AudioNode,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 1;
    this.out.connect(bus);
    const rand = Math.random;
    const sr = ctx.sampleRate;
    // alternate strong and soft beats: the two-beat rhythm of a pair of cylinders
    for (const amp of [1, 0.72, 0.96, 0.68]) {
      const data = renderChuff(sr, rand);
      const b = ctx.createBuffer(1, data.length, sr);
      const ch = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) ch[i] = data[i] * amp;
      this.chuffs.push(b);
    }
    for (const amp of [1, 0.85, 0.7]) {
      const data = renderClack(sr, rand);
      const b = ctx.createBuffer(1, data.length, sr);
      const ch = b.getChannelData(0);
      for (let i = 0; i < data.length; i++) ch[i] = data[i] * amp;
      this.clacks.push(b);
    }
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => {
        this.out.gain.setTargetAtTime(document.hidden ? 0 : 1, ctx.currentTime, 0.1);
      });
  }

  /** Voices sounding now. */
  get voices() {
    return this.slots.size;
  }

  resetPeak() {
    this.peak = this.slots.size;
  }

  private acquire(t: VoiceTrain, traction: Traction): Slot {
    const s = this.pool.pop() ?? this.make();
    s.id = t.id;
    s.traction = traction;
    s.chuffPhase = 0;
    s.clackPhase = 0;
    s.idlePhase = 0.5;
    s.lastGain = -1;
    s.v = t.state === 'moving' ? Math.min(t.speed, 0.3) : 0;
    s.gain.gain.value = 0;
    this.buildEngine(s, traction);
    return s;
  }

  private make(): Slot {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 20000;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const chuffBus = ctx.createGain();
    chuffBus.gain.value = 0.55;
    const clackBus = ctx.createGain();
    clackBus.gain.value = 0.2;
    const idleBus = ctx.createGain();
    idleBus.gain.value = 2;
    chuffBus.connect(gain);
    clackBus.connect(gain);
    idleBus.connect(gain);
    gain.connect(lp);
    if (pan) {
      lp.connect(pan);
      pan.connect(this.out);
    } else lp.connect(this.out);
    return {
      id: -1,
      traction: 'steam',
      gain,
      pan,
      lp,
      chuffBus,
      clackBus,
      oscs: [],
      engine: null,
      filter: null,
      chuffPhase: 0,
      clackPhase: 0,
      chuffN: 0,
      clackN: 0,
      lastGain: -1,
      v: 0,
      idleBus,
      idlePhase: 0,
    };
  }

  /** The persistent part of a voice: an engine that hums, if the train has one. */
  private buildEngine(s: Slot, traction: Traction) {
    const ctx = this.ctx;
    this.dropEngine(s);
    if (traction === 'steam') return;
    const engine = ctx.createGain();
    engine.gain.value = 0;
    const f = ctx.createBiquadFilter();
    const add = (type: OscillatorType, freq: number, detune = 0) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      o.connect(f);
      o.start();
      s.oscs.push(o);
      return o;
    };
    if (traction === 'diesel') {
      f.type = 'lowpass';
      f.frequency.value = 650;
      add('sawtooth', 48);
      add('sawtooth', 96, 7);
      add('sawtooth', 192, -5);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 12;
      const depth = ctx.createGain();
      depth.gain.value = 90;
      lfo.connect(depth);
      depth.connect(f.frequency);
      lfo.start();
      s.oscs.push(lfo);
    } else if (traction === 'electric') {
      f.type = 'bandpass';
      f.frequency.value = 900;
      f.Q.value = 1;
      add('triangle', 220);
      add('triangle', 440);
    } else {
      f.type = 'lowpass';
      f.frequency.value = 1600;
      add('sine', 140);
      add('sine', 280);
    }
    f.connect(engine);
    engine.connect(s.gain);
    s.engine = engine;
    s.filter = f;
  }

  private dropEngine(s: Slot) {
    const stop = this.ctx.currentTime + 0.05;
    for (const o of s.oscs) {
      try {
        o.stop(stop);
      } catch {
        /* already stopped */
      }
      o.disconnect();
    }
    s.oscs = [];
    s.engine?.disconnect();
    s.filter?.disconnect();
    s.engine = null;
    s.filter = null;
  }

  private release(s: Slot) {
    this.slots.delete(s.id);
    this.dropEngine(s);
    s.gain.gain.value = 0;
    s.id = -1;
    this.pool.push(s);
  }

  private shot(buf: AudioBuffer, to: AudioNode, at: number) {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    src.connect(to);
    src.start(at);
  }

  /**
   * Called every frame, acts every 50 ms. `paused` means the clock stands (pause, or speed 0): all
   * voices fade out and nothing is scheduled. `level` is the player's trains volume.
   */
  update(
    dt: number,
    trains: readonly VoiceTrain[],
    view: VoiceView | null,
    clockSpeed: number,
    paused: boolean,
    level: number,
  ) {
    this.acc += dt;
    if (this.acc < FRAME_STEP) return;
    const step = Math.min(this.acc, 0.25);
    this.acc = 0;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const running = !paused && clockSpeed > 0 && level > 0 && view !== null;
    // who is heard: the moving trains, nearest the centre first
    this.cands.length = 0;
    if (running && view) {
      let n = 0;
      for (const t of trains) {
        const moving = t.state === 'moving' && t.speed >= IDLE_SPEED;
        const slot = this.slots.get(t.id);
        const coasting = !moving && slot !== undefined && slot.v >= IDLE_SPEED;
        const idle = !moving && !coasting && t.state === 'loading';
        if (!moving && !coasting && !idle) continue;
        const p = t.headPos;
        if (!p) continue;
        const sc = view.project(p.x, p.y);
        const heard = spatialize(sc.x, sc.y, view);
        if (!heard.audible) continue;
        const sp = t.headBelow ? underground(heard) : heard;
        let c = this.cands[n];
        if (!c) {
          c = { id: 0, d: 0, t, sp, idle };
          this.cands[n] = c;
        }
        c.id = t.id;
        c.d = 1 / Math.max(0.001, sp.gain);
        c.t = t;
        c.sp = sp;
        c.idle = idle;
        n++;
      }
      this.cands.length = n;
    }
    // one standing train at most idles at a time: the nearest
    let idling = false;
    const picked = pickNearest(this.cands, TRAIN_VOICE_CAP).filter((c) => {
      if (!c.idle) return true;
      if (idling) return false;
      idling = true;
      return true;
    });
    this.wanted.length = 0;
    for (const c of picked) this.wanted.push(c.id);
    this.current.length = 0;
    for (const id of this.slots.keys()) this.current.push(id);
    const plan = planVoices(this.current, this.wanted, TRAIN_VOICE_CAP);
    for (const id of plan.drop) {
      const s = this.slots.get(id);
      if (s) this.release(s);
    }
    for (const c of picked) {
      let s = this.slots.get(c.id);
      if (!s) {
        if (!plan.add.includes(c.id)) continue;
        const def = c.t.locoDef;
        const traction: Traction =
          def.gauge === 'maglev' || def.gauge === 'hyperloop' ? 'magnetic' : def.type;
        s = this.acquire(c.t, traction);
        this.slots.set(c.id, s);
      }
      this.drive(s, c.t, c.sp, now, step, clockSpeed, level);
    }
    this.peak = Math.max(this.peak, this.slots.size);
  }

  private drive(
    s: Slot,
    t: VoiceTrain,
    sp: { pan: number; gain: number; muffle: number },
    now: number,
    step: number,
    clockSpeed: number,
    level: number,
  ) {
    // the voice follows the train's speed, and eases down to nothing when it stops
    const target = t.state === 'moving' ? t.speed : 0;
    s.v += (target - s.v) * (1 - Math.exp(-step / COAST_S));
    if (target === 0 && s.v < IDLE_SPEED) s.v = 0;
    const idle = s.v < IDLE_SPEED;
    const running = Math.min(1, s.v / 0.3);
    const g = sp.gain * level * (IDLE_SHARE + (1 - IDLE_SHARE) * running);
    if (Math.abs(g - s.lastGain) > 0.002) {
      s.gain.gain.setTargetAtTime(g, now, 0.08);
      s.lastGain = g;
    }
    s.pan?.pan.setTargetAtTime(sp.pan, now, 0.08);
    s.lp.frequency.setTargetAtTime(sp.muffle || 20000, now, 0.1);
    const share = speedShare(s.v);
    if (s.traction === 'steam') {
      if (idle) {
        // a standing engine breathes: a soft puff every two seconds or so, never the same
        s.idlePhase += (0.45 + Math.random() * 0.1) * step;
        if (s.idlePhase >= 1) {
          s.idlePhase -= 1;
          this.shot(
            this.chuffs[s.chuffN++ % this.chuffs.length],
            s.idleBus,
            now + Math.random() * step,
          );
        }
      }
      s.chuffPhase += chuffRate(s.v, clockSpeed) * step;
      let guard = 0;
      while (s.chuffPhase >= 1 && guard++ < 3) {
        s.chuffPhase -= 1;
        const at = now + 0.005 + Math.random() * step;
        this.shot(this.chuffs[s.chuffN++ % this.chuffs.length], s.chuffBus, at);
      }
    } else if (s.engine && s.filter) {
      if (s.traction === 'diesel') {
        s.engine.gain.setTargetAtTime((idle ? 0.16 : 0.16 + 0.12 * share) * 0.36, now, 0.2);
      } else if (s.traction === 'electric') {
        const f = idle ? 110 : 220 + 400 * share;
        s.oscs[0]?.frequency.setTargetAtTime(f, now, 0.15);
        s.oscs[1]?.frequency.setTargetAtTime(f * 2, now, 0.15);
        s.engine.gain.setTargetAtTime(idle ? 0.2 : 0.05 + 0.1 * share, now, 0.2);
      } else {
        const f = 140 + 560 * share;
        s.oscs[0]?.frequency.setTargetAtTime(f, now, 0.15);
        s.oscs[1]?.frequency.setTargetAtTime(f * 2, now, 0.15);
        s.engine.gain.setTargetAtTime((idle ? 0.12 : 0.06 + 0.12 * share) * 0.55, now, 0.2);
      }
    }
    if (s.traction !== 'magnetic') {
      s.clackPhase += clackRate(s.v, clockSpeed) * step;
      let guard = 0;
      while (s.clackPhase >= 1 && guard++ < 3) {
        s.clackPhase -= 1;
        this.shot(
          this.clacks[s.clackN++ % this.clacks.length],
          s.clackBus,
          now + Math.random() * step,
        );
      }
    }
  }
}
