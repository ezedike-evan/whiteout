// Procedural soundtrack. No audio files: every loop is composed and synthesized here, in one key
// (F major / D minor) so moods can cross into each other musically.
//
// Performance (same rule as Sfx.ts): nothing is synthesized live. When audio unlocks, each mood is
// rendered ONCE into a mono AudioBuffer with an OfflineAudioContext, one mood at a time ("title"
// first; whatever mood is wanted next jumps the queue). Playing a mood is then one looping
// AudioBufferSourceNode and one gain node.
//
// The renders themselves are kept cheap, because a graph of thousands of oscillators and swept
// filters took 10-40 s to render on the target laptop and froze frames while it was being built:
//   1. Each instrument (keys, pad, bass, drums...) is synthesized once as a short one-shot sample,
//      at one or two pitches, in its own tiny OfflineAudioContext.
//   2. A song is those samples placed in time, re-pitched and enveloped like a sampler, mixed into
//      a few bus buffers in plain JS (in slices of a few ms, so no frame stalls). The offline
//      context then only runs those buses through filters, a tape wobble, an echo and a reverb.
//   3. The samples are dropped once every mood is rendered.
//
// Seamless loops: a loop is rendered with a few seconds of tail past its last bar, and that tail
// (ringing notes, reverb, echoes) is added back onto its start, so the end flows into the beginning
// exactly as if the music had kept playing.
//
// Moods: title (lofi loop), calm (sparser, between waves), fight (beat + bass), boss (darker, faster),
// won (sting, then calm), lost (sting, then calm far away and muffled).

import { sfx } from "./Sfx";

export type Mood = "title" | "calm" | "fight" | "boss" | "won" | "lost";

/** Crossfade between moods, seconds. */
const FADE = 1.2;
/** Seconds of render past a loop's end, folded back onto its start. */
const TAIL = 2.5;
/** Render rate: lower than the device rate to keep memory small (and it is lofi anyway). */
const RENDER_RATE = 32000;
/** Loudness every mood is normalized to (RMS), before its own level. */
const TARGET_RMS = 0.13;
/** Master level at volume 1 (music sits under the sound effects). */
const BASE = 0.6;
/** Volume while the pause menu is open, as a share of normal. */
const PAUSE_DUCK = 0.3;
/** Main-thread budget per slice while building a render or measuring it, ms. */
const SLICE_MS = 5;
/** Pause between two renders, ms. */
const RENDER_GAP = 50;

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const yieldTask = () => new Promise<void>((r) => setTimeout(r, 0));

/** Small seeded PRNG: the same music every time. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Generated data reused by every render (made once per sample rate). */
const cache = new Map<string, Float32Array<ArrayBuffer>>();

function cached(key: string, rate: number, make: (rate: number) => Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const k = `${key}@${rate}`;
  let d = cache.get(k);
  if (!d) cache.set(k, (d = make(rate)));
  return d;
}

function toBuffer(ctx: BaseAudioContext, d: Float32Array<ArrayBuffer>): AudioBuffer {
  const b = ctx.createBuffer(1, d.length, ctx.sampleRate);
  b.copyToChannel(d, 0);
  return b;
}

/** One second of white noise. */
const makeNoise = (rate: number) => {
  const rnd = mulberry32(5);
  const d = new Float32Array(rate);
  for (let i = 0; i < rate; i++) d[i] = rnd() * 2 - 1;
  return d;
};

/** Reverb impulse: noise that darkens and decays over 1.2 s. */
const makeImpulse = (rate: number) => {
  const rnd = mulberry32(9);
  const len = Math.ceil(rate * 1.2);
  const d = new Float32Array(len);
  const fall = Math.exp(-6.5 / len);
  let env = 0.5;
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += (rnd() * 2 - 1 - lp) * (0.55 - (0.4 * i) / len);
    d[i] = lp * env;
    env *= fall;
  }
  return d;
};

/** Vinyl: soft hiss and sparse crackles, two seconds (looped; noise has no audible seam). */
const makeVinyl = (rate: number) => {
  const rnd = mulberry32(13);
  const len = rate * 2;
  const d = new Float32Array(len);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp += (rnd() * 2 - 1 - lp) * 0.25;
    d[i] += lp * 0.18;
    if (rnd() < 9 / rate) {
      const a = (0.3 + rnd() * 0.7) * (rnd() < 0.5 ? -1 : 1);
      let e = a;
      for (let j = 0; j < 24 && i + j < len; j++, e *= 0.7165) d[i + j] += e * (j % 2 ? -0.6 : 1);
    }
  }
  return d;
};

// ------------------------------------------------------------------ 1. instrument samples

/** Synthesis helpers for rendering one instrument sample. */
class Gen {
  readonly ctx: OfflineAudioContext;
  readonly rnd: () => number;
  readonly noise: AudioBuffer;

  constructor(ctx: OfflineAudioContext, seed: number) {
    this.ctx = ctx;
    this.rnd = mulberry32(seed);
    this.noise = toBuffer(ctx, cached("noise", ctx.sampleRate, makeNoise));
  }

  osc(type: OscillatorType, f: number, end: number, cents = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = cents;
    o.start(0);
    o.stop(end);
    return o;
  }

  noiseSrc(end: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.start(0, this.rnd() * 0.5);
    s.stop(end);
    return s;
  }

  filter(type: BiquadFilterType, f: number, q = 1): BiquadFilterNode {
    const n = this.ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
  }

  /** Fast attack, exponential decay to silence. */
  hit(peak: number, attack: number, decay: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, 0);
    g.gain.exponentialRampToValueAtTime(peak, attack);
    g.gain.exponentialRampToValueAtTime(0.0001, attack + decay);
    return g;
  }

  /** Rise over `attack`, hold, short fade at `end`. */
  hold(peak: number, attack: number, end: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.gain.setValueAtTime(0, 0);
    g.gain.linearRampToValueAtTime(peak, attack);
    g.gain.setValueAtTime(peak, end - 0.25);
    g.gain.linearRampToValueAtTime(0, end - 0.02);
    return g;
  }

  /** Exponential sweep of a filter's cutoff. */
  sweep(f: BiquadFilterNode, from: number, to: number, len: number, at = 0) {
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + len);
  }
}

type SampleName =
  | "keys"
  | "pad"
  | "bassSoft"
  | "bassGrit"
  | "bell"
  | "pluck"
  | "lead"
  | "brass"
  | "kick"
  | "kickShort"
  | "snare"
  | "snareShort"
  | "hat"
  | "hatOpen"
  | "rim"
  | "crash"
  | "tom";

interface SampleDef {
  /** MIDI notes the sample is rendered at (a played note uses the nearest one). Drums: one, at 60. */
  bases: number[];
  seconds: number;
  draw(g: Gen, out: AudioNode, midi: number, sec: number): void;
}

const SAMPLES: Record<SampleName, SampleDef> = {
  // Electric piano: warm triangle body, a quick tine an octave up, settles to a sustain.
  keys: {
    bases: [57, 72],
    seconds: 3.2,
    draw(g, out, m, sec) {
      const f = mtof(m);
      const env = g.ctx.createGain();
      env.gain.setValueAtTime(0, 0);
      env.gain.linearRampToValueAtTime(1, 0.006);
      env.gain.setTargetAtTime(0.4, 0.006, 0.35);
      env.gain.setTargetAtTime(0, sec - 0.5, 0.1);
      g.osc("triangle", f, sec).connect(env);
      g.osc("triangle", f, sec, 5).connect(g.hit(0.3, 0.005, sec - 0.5)).connect(env);
      g.osc("sine", f * 2, 0.6, 4).connect(g.hit(0.45, 0.004, 0.35)).connect(env);
      env.connect(out);
    },
  },
  // Pad: two detuned saws, steady (the song shapes attack and release).
  pad: {
    bases: [57, 69],
    seconds: 7,
    draw(g, out, m, sec) {
      const env = g.hold(0.6, 0.03, sec);
      g.osc("sawtooth", mtof(m), sec, -7).connect(env);
      g.osc("sawtooth", mtof(m), sec, 7).connect(env);
      env.connect(out);
    },
  },
  // Round lofi bass: sine body and a little filtered saw.
  bassSoft: {
    bases: [36, 48],
    seconds: 3.5,
    draw(g, out, m, sec) {
      const env = g.hold(1, 0.005, sec);
      g.osc("sine", mtof(m), sec).connect(env);
      const lp = g.filter("lowpass", 700, 1.5);
      g.sweep(lp, 700, 200, 0.4);
      const grit = g.ctx.createGain();
      grit.gain.value = 0.25;
      g.osc("sawtooth", mtof(m), sec).connect(lp).connect(grit).connect(env);
      env.connect(out);
    },
  },
  // Driving bass: saw through a plucky filter, over a sine.
  bassGrit: {
    bases: [33, 45],
    seconds: 1.1,
    draw(g, out, m, sec) {
      const env = g.hold(1, 0.004, sec);
      g.osc("sine", mtof(m), sec).connect(env);
      const lp = g.filter("lowpass", 1700, 2);
      g.sweep(lp, 1700, 380, 0.25);
      const grit = g.ctx.createGain();
      grit.gain.value = 0.8;
      g.osc("sawtooth", mtof(m), sec).connect(lp).connect(grit).connect(env);
      env.connect(out);
    },
  },
  // Music box: sine with a high partial.
  bell: {
    bases: [76],
    seconds: 2.6,
    draw(g, out, m, sec) {
      const f = mtof(m);
      g.osc("sine", f, sec).connect(g.hit(1, 0.005, sec - 0.1)).connect(out);
      g.osc("sine", f * 4, 0.4).connect(g.hit(0.3, 0.003, 0.25)).connect(out);
    },
  },
  // Square through a fast-closing lowpass (arps, ostinatos).
  pluck: {
    bases: [70],
    seconds: 0.4,
    draw(g, out, m) {
      const lp = g.filter("lowpass", 2600, 4);
      g.sweep(lp, 2600, 350, 0.14);
      g.osc("square", mtof(m), 0.4).connect(lp).connect(g.hit(1, 0.003, 0.3)).connect(out);
    },
  },
  // Lead: two saws, steady, softened.
  lead: {
    bases: [72],
    seconds: 3.5,
    draw(g, out, m, sec) {
      const lp = g.filter("lowpass", 1700, 1);
      g.osc("sawtooth", mtof(m), sec, -6).connect(lp);
      g.osc("sawtooth", mtof(m), sec, 6).connect(lp);
      lp.connect(g.hold(0.7, 0.03, sec)).connect(out);
    },
  },
  // Brass-ish swell: saws whose filter opens, then settles.
  brass: {
    bases: [50, 62],
    seconds: 3.5,
    draw(g, out, m, sec) {
      const lp = g.filter("lowpass", 300, 1.2);
      g.sweep(lp, 300, 2600, 0.12);
      g.sweep(lp, 2600, 900, 1, 0.12);
      g.osc("sawtooth", mtof(m), sec, -5).connect(lp);
      g.osc("sawtooth", mtof(m), sec, 6).connect(lp);
      lp.connect(g.hold(0.7, 0.04, sec)).connect(out);
    },
  },
  kick: { bases: [60], seconds: 0.5, draw: (g, out) => kickDraw(g, out, 0.38) },
  kickShort: { bases: [60], seconds: 0.36, draw: (g, out) => kickDraw(g, out, 0.28) },
  snare: { bases: [60], seconds: 0.34, draw: (g, out) => snareDraw(g, out, 0.23) },
  snareShort: { bases: [60], seconds: 0.2, draw: (g, out) => snareDraw(g, out, 0.11) },
  hat: { bases: [60], seconds: 0.08, draw: (g, out) => hatDraw(g, out, 0.045) },
  hatOpen: { bases: [60], seconds: 0.36, draw: (g, out) => hatDraw(g, out, 0.28) },
  rim: {
    bases: [60],
    seconds: 0.08,
    draw(g, out) {
      g.noiseSrc(0.08).connect(g.filter("bandpass", 2600, 5)).connect(g.hit(1, 0.001, 0.035)).connect(out);
      g.osc("triangle", 820, 0.06).connect(g.hit(0.5, 0.001, 0.03)).connect(out);
    },
  },
  crash: {
    bases: [60],
    seconds: 2.2,
    draw(g, out) {
      g.noiseSrc(2.2).connect(g.filter("highpass", 4200, 0.6)).connect(g.hit(1, 0.003, 2)).connect(out);
    },
  },
  tom: {
    bases: [45],
    seconds: 0.4,
    draw(g, out, m) {
      const f = mtof(m);
      const o = g.osc("sine", f * 1.6, 0.4);
      o.frequency.setValueAtTime(f * 1.6, 0);
      o.frequency.exponentialRampToValueAtTime(f, 0.08);
      o.connect(g.hit(1, 0.002, 0.3)).connect(out);
    },
  },
};

function kickDraw(g: Gen, out: AudioNode, len: number) {
  const o = g.osc("sine", 150, len + 0.05);
  o.frequency.setValueAtTime(150, 0);
  o.frequency.exponentialRampToValueAtTime(44, 0.11);
  o.connect(g.hit(1, 0.002, len)).connect(out);
  g.noiseSrc(0.03).connect(g.filter("highpass", 2500)).connect(g.hit(0.25, 0.001, 0.012)).connect(out);
}

function snareDraw(g: Gen, out: AudioNode, len: number) {
  g.noiseSrc(len + 0.05).connect(g.filter("bandpass", 1900, 0.7)).connect(g.hit(1, 0.002, len)).connect(out);
  const o = g.osc("triangle", 200, 0.15);
  o.frequency.setValueAtTime(200, 0);
  o.frequency.exponentialRampToValueAtTime(150, 0.08);
  o.connect(g.hit(0.6, 0.002, 0.09)).connect(out);
}

function hatDraw(g: Gen, out: AudioNode, len: number) {
  g.noiseSrc(len + 0.05).connect(g.filter("highpass", 7200, 0.8)).connect(g.hit(1, 0.001, len)).connect(out);
}

interface Sample {
  base: number;
  buf: AudioBuffer;
}

async function renderSample(name: SampleName, rate: number): Promise<Sample[]> {
  const def = SAMPLES[name];
  const out: Sample[] = [];
  for (const base of def.bases) {
    const off = new OfflineAudioContext(1, Math.ceil(def.seconds * rate), rate);
    def.draw(new Gen(off, base * 7 + name.length), off.destination, base, def.seconds);
    out.push({ base, buf: await off.startRendering() });
  }
  return out;
}

// ------------------------------------------------------------------ 2. songs

interface SongDef {
  bpm: number;
  /** Bars in the loop; 0 = a one-shot sting of `seconds`. */
  bars: number;
  seconds?: number;
  /** Swing, in beats, added to off-beat 8ths and 16ths. */
  swing8?: number;
  swing16?: number;
  /** Master tone: lowpass cutoff (Hz) and saturation drive. */
  tone: number;
  drive: number;
  /** Tape wobble on the tonal buses: depth in cents, rate in Hz. */
  wow: [number, number];
  /** Level after normalization (relative loudness of the moods). */
  level: number;
  seed: number;
  uses: SampleName[];
  build(k: Kit): void;
}

interface BusOpts {
  lp?: number;
  verb?: number;
  echo?: number;
  /** Through the tape wobble (tonal parts; not drums or bass). */
  wobble?: boolean;
}

/** One placed note: a sample, where, how loud, and its shape. */
interface Note {
  z: Sample;
  /** Start, in output samples (fractional). */
  at: number;
  rate: number;
  vel: number;
  /** With a length: attack and hold in output samples, release time constant in samples. */
  attack: number;
  hold: number;
  tau: number;
  /** Output samples to play at most. */
  len: number;
}

/** A mixer bus: its notes are summed in JS, then it enters the effect graph as one buffer. */
interface Bus {
  opts: BusOpts;
  notes: Note[];
}

/**
 * A song being built. Notes are mixed per bus in plain JS (a sampler: re-pitched one-shots with an
 * envelope), a few ms at a time. The OfflineAudioContext then only runs the buses through the
 * effects (filters, wobble, echo, reverb, saturation): a handful of nodes for the whole song.
 * One node per note made renders 10-40 s long, since Chrome processes every connected node on
 * every render quantum.
 */
class Kit {
  readonly ctx: OfflineAudioContext;
  readonly rnd: () => number;
  readonly beat: number;
  /** Main-thread ms spent mixing, and the longest single slice. */
  buildMs = 0;
  maxSlice = 0;
  private readonly def: SongDef;
  private readonly rate: number;
  private readonly samples: Map<SampleName, Sample[]>;
  private readonly buses: Bus[] = [];
  private readonly sum: GainNode;
  private readonly verb: GainNode;
  private readonly echo: GainNode;
  private readonly wob: DelayNode;
  private readonly conv: ConvolverNode;

  constructor(ctx: OfflineAudioContext, def: SongDef, loopSec: number, samples: Map<SampleName, Sample[]>) {
    this.ctx = ctx;
    this.def = def;
    this.rate = ctx.sampleRate;
    this.samples = samples;
    this.rnd = mulberry32(def.seed);
    this.beat = 60 / def.bpm;

    const tone = this.filter("lowpass", def.tone, 0.5);
    const sat = ctx.createWaveShaper();
    sat.curve = satCurve(def.drive);
    this.sum = ctx.createGain();
    this.sum.connect(tone).connect(sat).connect(ctx.destination);

    // Reverb: a generated room (darkening, decaying noise).
    this.conv = ctx.createConvolver(); // its impulse is set in render(): that call costs ~20 ms
    const conv = this.conv;
    this.verb = ctx.createGain();
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.verb.connect(conv).connect(wet).connect(this.sum);

    // Echo: dotted 8th with a darkening feedback loop.
    const dly = ctx.createDelay(2);
    dly.delayTime.value = this.beat * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const dark = this.filter("lowpass", 2600, 0.7);
    this.echo = ctx.createGain();
    this.echo.connect(dly);
    dly.connect(dark).connect(fb).connect(dly);
    const echoOut = ctx.createGain();
    echoOut.gain.value = 0.5;
    dark.connect(echoOut);
    echoOut.connect(this.sum);
    echoOut.connect(this.verb);

    // Tape wobble: a delay whose time is swayed by an LFO (vibrato). For loops the LFO rate is
    // rounded so a whole number of cycles fits the loop.
    const [cents, rate] = def.wow;
    const f = loopSec > 0 ? Math.max(1, Math.round(rate * loopSec)) / loopSec : rate;
    const depth = ((cents / 1200) * Math.LN2) / (2 * Math.PI * f); // seconds of sway for that pitch swing
    this.wob = ctx.createDelay(0.1);
    this.wob.delayTime.value = 0.004 + depth;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = f;
    const amt = ctx.createGain();
    amt.gain.value = depth;
    lfo.connect(amt).connect(this.wob.delayTime);
    lfo.start(0);
    this.wob.connect(this.sum);
  }

  /** Time in seconds of `beat` (may be fractional) in `bar`, with swing on off-beats. */
  t(bar: number, beat: number): number {
    const f = beat - Math.floor(beat);
    let b = beat;
    if (Math.abs(f - 0.5) < 1e-6) b += this.def.swing8 ?? 0;
    else if (Math.abs(f - 0.25) < 1e-6 || Math.abs(f - 0.75) < 1e-6) b += this.def.swing16 ?? 0;
    return (bar * 4 + b) * this.beat;
  }

  bus(opts: BusOpts = {}): Bus {
    const b: Bus = { opts, notes: [] };
    this.buses.push(b);
    return b;
  }

  /**
   * Place a sample. `midi` re-pitches tonal samples. With `dur`, the note is shaped: `attack` in,
   * held, then released over about `release` s. Without it the sample plays out.
   */
  play(name: SampleName, out: Bus, t: number, vel: number, midi?: number, dur?: number, attack = 0, release = 0.2) {
    const zones = this.samples.get(name);
    if (!zones || vel <= 0) return;
    let z = zones[0];
    if (midi !== undefined) for (const c of zones) if (Math.abs(c.base - midi) < Math.abs(z.base - midi)) z = c;
    // Drums get a tiny random pitch so repeats are not identical.
    const rate = midi !== undefined ? Math.pow(2, (midi - z.base) / 12) : 0.985 + this.rnd() * 0.03;
    const sr = this.rate;
    const natural = (z.buf.length - 2) / rate;
    const shaped = dur !== undefined;
    const hold = shaped ? Math.max(attack, dur) * sr : natural;
    out.notes.push({
      z,
      at: Math.max(0, t) * sr,
      rate,
      vel,
      attack: shaped ? attack * sr : 0,
      hold,
      tau: (release / 4) * sr,
      len: Math.min(natural, shaped ? hold + release * 1.5 * sr : natural),
    });
  }

  /** Mix the notes (in slices), wire the buses into the effects, and render. */
  async render(): Promise<AudioBuffer> {
    const ctx = this.ctx;
    let t0 = performance.now();
    this.conv.buffer = toBuffer(ctx, cached("impulse", this.rate, makeImpulse));
    this.buildMs += performance.now() - t0;
    this.maxSlice = Math.max(this.maxSlice, performance.now() - t0);
    await yieldTask();
    for (const b of this.buses) {
      if (!b.notes.length) continue;
      const buf = ctx.createBuffer(1, ctx.length, this.rate);
      const dst = buf.getChannelData(0);
      t0 = performance.now();
      for (const n of b.notes) {
        mixNote(dst, n);
        if (performance.now() - t0 > SLICE_MS) {
          this.buildMs += performance.now() - t0;
          this.maxSlice = Math.max(this.maxSlice, performance.now() - t0);
          await yieldTask();
          t0 = performance.now();
        }
      }
      this.buildMs += performance.now() - t0;
      b.notes.length = 0;

      const src = ctx.createBufferSource();
      src.buffer = buf;
      let out: AudioNode = src;
      if (b.opts.lp) out = out.connect(this.filter("lowpass", b.opts.lp, 0.6));
      out.connect(b.opts.wobble ? this.wob : this.sum);
      if (b.opts.verb) out.connect(this.send(b.opts.verb, this.verb));
      if (b.opts.echo) out.connect(this.send(b.opts.echo, this.echo));
      src.start(0);
    }
    return ctx.startRendering();
  }

  /** Vinyl hiss and crackle under the whole song. */
  vinyl(level: number, end: number) {
    const b = toBuffer(this.ctx, cached("vinyl", this.rate, makeVinyl));
    const s = this.ctx.createBufferSource();
    s.buffer = b;
    s.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = level;
    s.connect(this.filter("bandpass", 1800, 0.35)).connect(g).connect(this.sum);
    s.start(0);
    s.stop(end);
  }

  private filter(type: BiquadFilterType, f: number, q = 1): BiquadFilterNode {
    const n = this.ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
  }

  private send(level: number, to: AudioNode): GainNode {
    const g = this.ctx.createGain();
    g.gain.value = level;
    g.connect(to);
    return g;
  }
}

/** Add one note into `dst`: linear-interpolated resampling, attack ramp, hold, exponential release. */
function mixNote(dst: Float32Array, n: Note) {
  const src = n.z.buf.getChannelData(0);
  const first = Math.ceil(n.at);
  const end = Math.min(dst.length, Math.floor(n.at + n.len));
  const fall = n.tau > 0 ? Math.exp(-1 / n.tau) : 0;
  let env = n.attack > 0 ? 0 : n.vel;
  for (let i = first; i < end; i++) {
    const rel = i - n.at;
    const p = rel * n.rate;
    const k = p | 0;
    const a = src[k];
    const s = a + (src[k + 1] - a) * (p - k);
    if (rel < n.attack) env = n.vel * (rel / n.attack);
    else if (rel >= n.hold) env *= fall;
    else env = n.vel;
    dst[i] += s * env;
  }
}

function satCurve(drive: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(((i / (n - 1)) * 2 - 1) * drive) / norm;
  return c;
}

// Instruments, as the songs use them.
const keys = (k: Kit, out: Bus, t: number, m: number, dur: number, vel: number) => k.play("keys", out, t, vel, m, dur, 0, 0.3);
const strum = (k: Kit, out: Bus, t: number, notes: number[], dur: number, vel: number, spread = 0.014) =>
  notes.forEach((m, i) => keys(k, out, t + i * spread + k.rnd() * 0.004, m, dur, vel * (0.85 + k.rnd() * 0.3)));
const pad = (k: Kit, out: Bus, t: number, notes: number[], dur: number, vel: number) =>
  notes.forEach((m) => k.play("pad", out, t, vel, m, dur, Math.min(0.8, dur * 0.3), 1));
const bassSoft = (k: Kit, out: Bus, t: number, m: number, dur: number, vel: number) => k.play("bassSoft", out, t, vel, m, dur, 0, 0.1);
const bassGrit = (k: Kit, out: Bus, t: number, m: number, dur: number, vel: number) => k.play("bassGrit", out, t, vel, m, dur, 0, 0.06);
const bell = (k: Kit, out: Bus, t: number, m: number, vel: number) => k.play("bell", out, t, vel, m);
const pluck = (k: Kit, out: Bus, t: number, m: number, vel: number) => k.play("pluck", out, t, vel, m);
const lead = (k: Kit, out: Bus, t: number, m: number, dur: number, vel: number) => k.play("lead", out, t, vel, m, dur, 0.08, 0.3);
const brass = (k: Kit, out: Bus, t: number, notes: number[], dur: number, vel: number) =>
  notes.forEach((m) => k.play("brass", out, t, vel, m, dur, 0.02, 0.35));

// Chords (MIDI notes). F major / D minor throughout; the boss borrows Eb and A major for menace.
const LOFI_PROG = [
  { keys: [58, 62, 65, 69], root: 43 }, // Gm9
  { keys: [58, 62, 64, 67], root: 48 }, // C9
  { keys: [57, 60, 64, 67], root: 41 }, // Fmaj9
  { keys: [53, 57, 60, 64], root: 38 }, // Dm9
];

const SONGS: Record<Mood, SongDef> = {
  // 80 BPM lofi: swung hats, round bass, keys comping, a music-box melody in the second half.
  title: {
    bpm: 80,
    bars: 8,
    swing8: 0.09,
    swing16: 0.05,
    tone: 4600,
    drive: 1.4,
    wow: [9, 0.55],
    level: 0.95,
    seed: 11,
    uses: ["keys", "pad", "bassSoft", "bell", "kick", "snare", "snareShort", "hat", "hatOpen"],
    build(k) {
      const drums = k.bus({ verb: 0.08 });
      const ep = k.bus({ lp: 2600, verb: 0.3, wobble: true });
      const pads = k.bus({ lp: 900, verb: 0.4, wobble: true });
      const low = k.bus({ lp: 700 });
      const mel = k.bus({ verb: 0.35, echo: 0.45, wobble: true });
      for (let bar = 0; bar < 8; bar++) {
        const ch = LOFI_PROG[bar >> 1];
        const second = bar % 2 === 1;
        if (!second) {
          pad(k, pads, k.t(bar, 0), ch.keys, k.beat * 7.6, 0.06);
          strum(k, ep, k.t(bar, 0), ch.keys, k.beat * 1.6, 0.11);
          strum(k, ep, k.t(bar, 2.5), ch.keys, k.beat * 1.2, 0.07);
          bassSoft(k, low, k.t(bar, 0), ch.root, k.beat * 1.6, 0.42);
          bassSoft(k, low, k.t(bar, 2.5), ch.root, k.beat * 1.2, 0.34);
        } else {
          strum(k, ep, k.t(bar, 0.5), ch.keys, k.beat * 1.2, 0.08);
          strum(k, ep, k.t(bar, 2), ch.keys, k.beat * 1.8, 0.09);
          bassSoft(k, low, k.t(bar, 0), ch.root + 12, k.beat * 1.4, 0.3);
          bassSoft(k, low, k.t(bar, 2), ch.root + 7, k.beat * 1.5, 0.32);
        }
        // drums: kick 1 + 3&, snare 2 + 4, swung 8th hats
        const fill = bar === 3 || bar === 7;
        k.play("kick", drums, k.t(bar, 0), 0.9);
        k.play("kick", drums, k.t(bar, fill ? 2.75 : 2.5), fill ? 0.6 : 0.7);
        if (second) k.play("kick", drums, k.t(bar, 1.75), 0.45);
        k.play("snare", drums, k.t(bar, 1), 0.38);
        k.play("snare", drums, k.t(bar, 3), 0.38);
        if (fill) k.play("snareShort", drums, k.t(bar, 3.75), 0.14);
        for (let e = 0; e < 8; e++) k.play(e === 7 && fill ? "hatOpen" : "hat", drums, k.t(bar, e / 2) + (k.rnd() - 0.5) * 0.008, e % 2 ? 0.1 : 0.17);
      }
      // music-box melody, bars 5-8: [bar, beat, note]
      const MEL: [number, number, number][] = [
        [4, 0, 74], [4, 1.5, 77], [4, 2, 81],
        [5, 0, 79], [5, 1, 76], [5, 2.5, 74],
        [6, 0, 72], [6, 1, 76], [6, 1.5, 79], [6, 3, 81],
        [7, 0, 77], [7, 2, 76], [7, 3, 72],
      ];
      for (const [bar, beat, m] of MEL) bell(k, mel, k.t(bar, beat), m, 0.11);
      k.vinyl(0.05, k.t(8, 0));
    },
  },

  // Between waves: same chords, long and sparse, no snare; vinyl closer.
  calm: {
    bpm: 80,
    bars: 8,
    swing8: 0.09,
    tone: 3200,
    drive: 1.2,
    wow: [11, 0.45],
    level: 0.75,
    seed: 23,
    uses: ["keys", "pad", "bassSoft", "kickShort", "rim", "hat"],
    build(k) {
      const drums = k.bus({ verb: 0.12 });
      const ep = k.bus({ lp: 2200, verb: 0.45, echo: 0.15, wobble: true });
      const pads = k.bus({ lp: 800, verb: 0.5, wobble: true });
      const low = k.bus({ lp: 500 });
      for (let bar = 0; bar < 8; bar++) {
        const ch = LOFI_PROG[bar >> 1];
        const second = bar % 2 === 1;
        if (!second) {
          pad(k, pads, k.t(bar, 0), ch.keys, k.beat * 7.6, 0.075);
          strum(k, ep, k.t(bar, 0), ch.keys, k.beat * 3.5, 0.1, 0.03);
          bassSoft(k, low, k.t(bar, 0), ch.root, k.beat * 3.5, 0.38);
        } else {
          // a two-note answer on top of the chord
          keys(k, ep, k.t(bar, 1.5), ch.keys[3] + 12, k.beat, 0.06);
          keys(k, ep, k.t(bar, 2.5), ch.keys[2] + 12, k.beat * 1.4, 0.05);
          bassSoft(k, low, k.t(bar, 2), ch.root + 7, k.beat * 1.8, 0.24);
        }
        k.play("kickShort", drums, k.t(bar, 0), 0.55);
        if (second) k.play("kickShort", drums, k.t(bar, 2.5), 0.4);
        k.play("rim", drums, k.t(bar, 3), 0.12);
        for (let q = 0; q < 4; q++) k.play("hat", drums, k.t(bar, q + 0.5), 0.06);
      }
      k.vinyl(0.075, k.t(8, 0));
    },
  },

  // 128 BPM: broken kick, 16th hats, syncopated keys stabs, driving bass, an arp in the second half.
  fight: {
    bpm: 128,
    bars: 8,
    swing16: 0.03,
    tone: 9000,
    drive: 1.8,
    wow: [4, 0.5],
    level: 1,
    seed: 37,
    uses: ["keys", "pad", "bassGrit", "pluck", "kick", "snare", "snareShort", "hat", "hatOpen", "crash"],
    build(k) {
      const drums = k.bus({ verb: 0.06 });
      const ep = k.bus({ lp: 3400, verb: 0.2, wobble: true });
      const pads = k.bus({ lp: 1200, verb: 0.3, wobble: true });
      const low = k.bus({ lp: 2000 });
      const arp = k.bus({ verb: 0.15, echo: 0.3 });
      const PROG = [
        { keys: [62, 65, 69, 72], root: 38 }, // Dm7
        { keys: [58, 62, 65, 69], root: 34 }, // Bbmaj7
        { keys: [57, 60, 65, 67], root: 41 }, // Fadd9
        { keys: [55, 60, 64, 67], root: 36 }, // C
      ];
      // [16th step, semitones over the root, length in 16ths]
      const BASS: [number, number, number][] = [
        [0, 0, 2], [3, 0, 1], [4, 12, 1], [6, 0, 2], [8, 0, 1], [10, 0, 1], [11, 7, 1], [12, 0, 2], [14, 12, 1], [15, 10, 1],
      ];
      const STABS: [number, number][] = [[0, 0.12], [0.75, 0.09], [1.5, 0.1], [2.5, 0.09], [3.25, 0.08]];
      for (let bar = 0; bar < 8; bar++) {
        const ch = PROG[bar >> 1];
        if (bar % 2 === 0) pad(k, pads, k.t(bar, 0), ch.keys, k.beat * 7.7, 0.035);
        for (const [b, v] of STABS) strum(k, ep, k.t(bar, b), ch.keys, k.beat * 0.35, v, 0.006);
        for (const [s, iv, len] of BASS) bassGrit(k, low, k.t(bar, s / 4), ch.root + iv, (len * k.beat) / 4 - 0.02, 0.4);
        const fill = bar === 3 || bar === 7;
        if (bar === 0 || bar === 4) k.play("crash", drums, k.t(bar, 0), 0.22);
        k.play("kick", drums, k.t(bar, 0), 1);
        k.play("kick", drums, k.t(bar, 0.75), 0.7);
        k.play("kick", drums, k.t(bar, 2), 0.9);
        if (!fill) k.play("kick", drums, k.t(bar, 2.5), 0.75);
        k.play("snare", drums, k.t(bar, 1), 0.55);
        if (!fill) k.play("snare", drums, k.t(bar, 3), 0.55);
        else [3, 3.25, 3.5, 3.75].forEach((b, i) => k.play("snareShort", drums, k.t(bar, b), 0.25 + i * 0.1));
        for (let s = 0; s < 16; s++) {
          if (fill && s >= 12) continue;
          k.play(s === 14 ? "hatOpen" : "hat", drums, k.t(bar, s / 4), s % 4 === 0 ? 0.16 : s % 2 === 0 ? 0.12 : 0.07);
        }
        // 16th arp on the chord, an octave up, second half only
        if (bar >= 4) {
          const up = [...ch.keys.map((m) => m + 12), ch.keys[1] + 24];
          const order = [0, 1, 2, 3, 4, 3, 2, 1];
          for (let s = 0; s < 16; s++) pluck(k, arp, k.t(bar, s / 4), up[order[s % 8]], 0.045);
        }
      }
      k.vinyl(0.025, k.t(8, 0));
    },
  },

  // 150 BPM: galloping gritty bass, brass swells, kick on every beat, Eb and A major for menace.
  boss: {
    bpm: 150,
    bars: 8,
    tone: 11000,
    drive: 2.6,
    wow: [3, 0.5],
    level: 1.05,
    seed: 53,
    uses: ["bassGrit", "bassSoft", "brass", "pluck", "lead", "kickShort", "snare", "hat", "crash", "tom"],
    build(k) {
      const drums = k.bus({ verb: 0.1 });
      const low = k.bus({ lp: 2400 });
      const horns = k.bus({ verb: 0.35, wobble: true });
      const hi = k.bus({ verb: 0.25, echo: 0.2, wobble: true });
      const PROG = [
        { horn: [50, 57, 62, 65], root: 26, ost: [74, 69, 70, 69] }, // Dm
        { horn: [46, 53, 58, 62], root: 34, ost: [74, 70, 65, 70] }, // Bb
        { horn: [51, 58, 63, 67], root: 27, ost: [75, 70, 67, 70] }, // Eb
        { horn: [45, 52, 57, 61], root: 33, ost: [73, 69, 64, 69] }, // A
      ];
      const GALLOP = [0, 2, 3, 4, 6, 7, 8, 10, 11, 12, 14, 15];
      for (let bar = 0; bar < 8; bar++) {
        const ch = PROG[bar >> 1];
        const second = bar % 2 === 1;
        if (!second) brass(k, horns, k.t(bar, 0), ch.horn, k.beat * 5, 0.07);
        else brass(k, horns, k.t(bar, 2.5), ch.horn, k.beat * 1.2, 0.06);
        for (const s of GALLOP) bassGrit(k, low, k.t(bar, s / 4), ch.root + 12 + (second && s >= 12 ? 12 : 0), k.beat / 4 - 0.015, 0.36);
        bassSoft(k, low, k.t(bar, 0), ch.root + 12, k.beat * 1.5, 0.3); // weight under the downbeat
        if (bar === 0 || bar === 4) k.play("crash", drums, k.t(bar, 0), 0.3);
        for (let b = 0; b < 4; b++) k.play("kickShort", drums, k.t(bar, b), 1);
        k.play("kickShort", drums, k.t(bar, 2.75), 0.7);
        k.play("snare", drums, k.t(bar, 1), 0.7);
        k.play("snare", drums, k.t(bar, 3), 0.7);
        for (let e = 0; e < 8; e++) k.play("hat", drums, k.t(bar, e / 2), e % 2 ? 0.1 : 0.15);
        if (bar === 7) [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75].forEach((b, i) => k.play("tom", drums, k.t(bar, b), 0.5, 50 - i * 2));
        // first half: a tense 8th ostinato; second half: a long dark lead line
        if (bar < 4) for (let e = 0; e < 8; e++) pluck(k, hi, k.t(bar, e / 2), ch.ost[e % 4], 0.05);
      }
      const LEAD: [number, number, number, number][] = [
        [4, 0, 70, 2], [4, 2, 75, 1], [4, 3, 74, 1],
        [5, 0, 70, 3.5],
        [6, 0, 73, 2], [6, 2, 76, 2],
        [7, 0, 73, 3], [7, 3, 69, 1],
      ];
      for (const [bar, beat, m, d] of LEAD) lead(k, hi, k.t(bar, beat), m, d * k.beat - 0.03, 0.06);
    },
  },

  // Victory: a rising music-box run into a big F major chord with a horn swell.
  won: {
    bpm: 120,
    bars: 0,
    seconds: 4.6,
    tone: 9000,
    drive: 1.4,
    wow: [5, 0.6],
    level: 1,
    seed: 71,
    uses: ["bell", "kick", "crash", "keys", "pad", "brass", "bassSoft"],
    build(k) {
      const drums = k.bus({ verb: 0.2 });
      const mel = k.bus({ verb: 0.35, echo: 0.3, wobble: true });
      const ep = k.bus({ lp: 3600, verb: 0.35, wobble: true });
      const pads = k.bus({ lp: 1400, verb: 0.4, wobble: true });
      const low = k.bus({ lp: 800 });
      const horns = k.bus({ verb: 0.4 });
      [72, 77, 81, 84].forEach((m, i) => bell(k, mel, i * 0.1, m, 0.13));
      const hit = 0.42;
      bell(k, mel, hit, 89, 0.14);
      k.play("kick", drums, hit, 1);
      k.play("crash", drums, hit, 0.3);
      strum(k, ep, hit, [57, 60, 64, 67, 72], 2.6, 0.13, 0.02);
      pad(k, pads, hit, [53, 57, 60, 64, 67], 2.8, 0.06);
      brass(k, horns, hit, [53, 60, 65, 69], 2.2, 0.08);
      bassSoft(k, low, hit, 41, 2.6, 0.45);
    },
  },

  // Defeat: a slow falling line over Bb into D minor, muffled and wobbling like a tired tape.
  lost: {
    bpm: 70,
    bars: 0,
    seconds: 5.5,
    tone: 2400,
    drive: 1.2,
    wow: [22, 1.1],
    level: 0.9,
    seed: 89,
    uses: ["keys", "pad", "bassSoft"],
    build(k) {
      const ep = k.bus({ lp: 2000, verb: 0.5, echo: 0.2, wobble: true });
      const pads = k.bus({ lp: 700, verb: 0.5, wobble: true });
      const low = k.bus({ lp: 400 });
      const line: [number, number, number][] = [[0, 69, 0.8], [0.7, 65, 0.8], [1.4, 64, 0.8], [2.1, 62, 2.6]];
      for (const [t, m, d] of line) keys(k, ep, t, m, d, 0.13);
      pad(k, pads, 0, [58, 62, 65, 69], 2.0, 0.06);
      pad(k, pads, 2.1, [50, 57, 62, 64, 65], 2.6, 0.065);
      bassSoft(k, low, 0, 34, 2.0, 0.35);
      bassSoft(k, low, 2.1, 38, 2.6, 0.38);
      k.vinyl(0.06, 5.2);
    },
  },
};

/** What each mood plays: a sting (one-shot) and/or a loop at a level, maybe muffled. */
const PLAN: Record<Mood, { sting?: Mood; loop: Mood; level: number; lp?: number }> = {
  title: { loop: "title", level: 1 },
  calm: { loop: "calm", level: 1 },
  fight: { loop: "fight", level: 1 },
  boss: { loop: "boss", level: 1 },
  won: { sting: "won", loop: "calm", level: 1 },
  lost: { sting: "lost", loop: "calm", level: 0.3, lp: 900 },
};

/** Render order after unlock (a wanted mood jumps the queue). */
const ORDER: Mood[] = ["title", "calm", "fight", "boss", "won", "lost"];

export interface RenderStat {
  /** Rendering the instrument samples this song needed first (mostly off the main thread), ms. */
  samplesMs: number;
  /** Main-thread time spent setting up the effects graph (one piece), ms. */
  setupMs: number;
  /** Main-thread time spent mixing the notes, in slices of a few ms, ms; and the longest slice. */
  buildMs: number;
  maxSliceMs: number;
  /** Offline render, ms (runs off the main thread). */
  renderMs: number;
  /** Fold + measure on the main thread, ms. */
  postMs: number;
  seconds: number;
  rate: number;
  /** Level after normalization. */
  rms: number;
  peak: number;
}

interface Rendered {
  buf: AudioBuffer;
  /** Normalizing gain, applied at playback. */
  norm: number;
}

// ------------------------------------------------------------------ 3. playback

interface Voice {
  key: Mood;
  src: AudioBufferSourceNode;
  gain: GainNode;
  norm: number;
  lp: BiquadFilterNode | null;
  loop: boolean;
  dying: boolean;
}

export class Music {
  private ctx: AudioContext | null = null;
  private duck: GainNode | null = null;
  private vol: GainNode | null = null;
  private volume = 0.6;
  private paused = false;
  private mood: Mood | null = null;
  private voices: Voice[] = [];
  private pending: { key: Mood; level: number; lp?: number; at: number } | null = null;
  private rendered = new Map<Mood, Rendered>();
  private samples = new Map<SampleName, Sample[]>();
  private rendering = false;
  private failed = new Set<Mood>();
  /** Render timings and levels per mood (for checks). */
  readonly stats: Partial<Record<Mood, RenderStat>> = {};
  /** Last render error, if any (for checks). */
  lastError = "";

  /** Start audio (call from a user gesture, next to sfx.unlock()). Shares the Sfx AudioContext. */
  unlock(ctx?: AudioContext) {
    try {
      if (this.ctx) {
        if (this.ctx.state === "suspended") void this.ctx.resume();
        return;
      }
      let c = ctx ?? sfx.context;
      if (!c) {
        sfx.unlock();
        c = sfx.context;
      }
      if (!c || typeof OfflineAudioContext === "undefined") return;
      this.ctx = c;
      this.vol = c.createGain();
      this.vol.gain.value = this.volume * BASE;
      this.duck = c.createGain();
      this.duck.gain.value = this.paused ? PAUSE_DUCK : 1;
      this.duck.connect(this.vol).connect(c.destination);
      if (c.state === "suspended") void c.resume();
      if (this.mood) this.enter(this.mood);
      void this.renderAll();
    } catch {
      this.ctx = null;
    }
  }

  /** Crossfade to a mood. The same mood again does nothing. */
  setMood(mood: Mood) {
    if (mood === this.mood) return;
    this.mood = mood;
    if (!this.ctx) return;
    try {
      this.enter(mood);
    } catch {
      /* never break the game over music */
    }
  }

  /** Duck the music while the pause menu is open. */
  setPaused(on: boolean) {
    // Called every frame: only a change schedules anything.
    if (on === this.paused) return;
    this.paused = on;
    const ctx = this.ctx;
    if (!ctx || !this.duck) return;
    this.duck.gain.setTargetAtTime(on ? PAUSE_DUCK : 1, ctx.currentTime, 0.08);
  }

  /** Music volume, 0..1. */
  setVolume(v: number) {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0.6));
    const ctx = this.ctx;
    if (!ctx || !this.vol) return;
    this.vol.gain.setTargetAtTime(this.volume * BASE, ctx.currentTime, 0.05);
  }

  /** The buffer rendered for a mood, if done (checks and tools). */
  buffer(mood: Mood): AudioBuffer | null {
    return this.rendered.get(mood)?.buf ?? null;
  }

  /** True once every mood has been rendered (or has failed). */
  get ready(): boolean {
    return ORDER.every((m) => this.rendered.has(m) || this.failed.has(m));
  }

  private enter(mood: Mood) {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const plan = PLAN[mood];
    this.pending = null;
    let keep: Voice | null = null;
    for (const v of this.voices) {
      if (v.dying) continue;
      // A loop already playing what we want stays (e.g. won -> calm): just retarget its level.
      if (!keep && !plan.sting && v.loop && v.key === plan.loop && !v.lp === !plan.lp) {
        keep = v;
        ramp(v.gain.gain, now, plan.level * v.norm, FADE);
        continue;
      }
      this.fadeOut(v, now, mood === "lost");
    }
    let at = now;
    if (plan.sting) {
      const s = this.rendered.get(plan.sting);
      if (s) {
        this.start(plan.sting, s, now, 1, undefined, false, 0.01);
        at = now + Math.max(0, s.buf.duration - 1.4);
      }
    }
    if (!keep) {
      this.pending = { key: plan.loop, level: plan.level, lp: plan.lp, at };
      this.flush();
    }
  }

  /** Start the pending loop if its buffer is ready. */
  private flush() {
    const p = this.pending;
    const ctx = this.ctx;
    if (!p || !ctx) return;
    const r = this.rendered.get(p.key);
    if (!r) return;
    this.pending = null;
    this.start(p.key, r, Math.max(ctx.currentTime, p.at), p.level, p.lp, true, FADE);
  }

  private start(key: Mood, r: Rendered, at: number, level: number, lp: number | undefined, loop: boolean, fade: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = r.buf;
    src.loop = loop;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level * r.norm, at + fade);
    let filt: BiquadFilterNode | null = null;
    if (lp) {
      filt = ctx.createBiquadFilter();
      filt.type = "lowpass";
      filt.frequency.value = lp;
      src.connect(filt).connect(gain);
    } else src.connect(gain);
    gain.connect(this.duck!);
    const v: Voice = { key, src, gain, norm: r.norm, lp: filt, loop, dying: false };
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
      filt?.disconnect();
      const i = this.voices.indexOf(v);
      if (i >= 0) this.voices.splice(i, 1);
    };
    src.start(at);
    this.voices.push(v);
  }

  /** Fade a voice out and stop it. `tape` also slows it down, like a tape machine losing power. */
  private fadeOut(v: Voice, now: number, tape: boolean) {
    v.dying = true;
    const len = tape ? 0.9 : FADE;
    ramp(v.gain.gain, now, 0, len);
    if (tape) ramp(v.src.playbackRate, now, 0.3, len);
    try {
      v.src.stop(now + len + 0.05);
    } catch {
      /* already stopped */
    }
  }

  /** Render every mood once, one at a time, the wanted one first. */
  private async renderAll() {
    if (this.rendering || !this.ctx) return;
    this.rendering = true;
    const rate = Math.min(RENDER_RATE, this.ctx.sampleRate);
    for (;;) {
      const next = this.nextToRender();
      if (!next) break;
      try {
        let r: Rendered;
        try {
          r = await this.renderSong(next, rate);
        } catch (e) {
          // Some browsers refuse a low offline rate: try the device rate once.
          if (rate === this.ctx.sampleRate) throw e;
          this.samples.clear();
          r = await this.renderSong(next, this.ctx.sampleRate);
        }
        this.rendered.set(next, r);
        this.flush();
      } catch (e) {
        this.failed.add(next);
        this.lastError = `${next}: ${String(e)}`;
      }
      await new Promise((res) => setTimeout(res, RENDER_GAP));
    }
    // The instrument samples and generated noise were only needed to build the songs.
    this.samples.clear();
    cache.clear();
    this.rendering = false;
  }

  private nextToRender(): Mood | null {
    const todo = (m: Mood) => !this.rendered.has(m) && !this.failed.has(m);
    if (this.mood) {
      const plan = PLAN[this.mood];
      if (plan.sting && todo(plan.sting)) return plan.sting;
      if (todo(plan.loop)) return plan.loop;
    }
    return ORDER.find(todo) ?? null;
  }

  private async renderSong(mood: Mood, rate: number): Promise<Rendered> {
    const def = SONGS[mood];
    const s0 = performance.now();
    for (const name of def.uses) {
      if (this.samples.has(name)) continue;
      this.samples.set(name, await renderSample(name, rate));
      await yieldTask();
    }
    const samplesMs = performance.now() - s0;

    const loopSec = def.bars > 0 ? def.bars * 4 * (60 / def.bpm) : 0;
    const L = def.bars > 0 ? Math.round(loopSec * rate) : Math.ceil((def.seconds ?? 4) * rate);
    const total = def.bars > 0 ? L + Math.ceil(TAIL * rate) : L;
    let t0 = performance.now();
    const off = new OfflineAudioContext(1, total, rate);
    const k = new Kit(off, def, loopSec, this.samples);
    def.build(k);
    const setupMs = performance.now() - t0;
    await yieldTask();

    t0 = performance.now();
    const raw = await k.render();
    const renderMs = performance.now() - t0;
    const buildMs = k.buildMs;

    // Fold the tail onto the start (loops) or fade the end (stings), and measure; in slices.
    let postMs = 0;
    t0 = performance.now();
    const d = raw.getChannelData(0);
    if (def.bars > 0) for (let i = L; i < total; i++) d[i - L] += d[i];
    else {
      const n = Math.min(L, Math.round(rate * 0.25));
      for (let i = 0; i < n; i++) d[L - 1 - i] *= i / n;
    }
    let sum = 0;
    let peak = 0;
    let n = 0;
    const CHUNK = 65536;
    for (let c = 0; c < L; c += CHUNK) {
      const e = Math.min(L, c + CHUNK);
      for (let i = c; i < e; i += 2) {
        const v = d[i];
        if (v !== v) throw new Error("NaN in render");
        sum += v * v;
        n++;
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
      }
      if (performance.now() - t0 > SLICE_MS) {
        postMs += performance.now() - t0;
        await yieldTask();
        t0 = performance.now();
      }
    }
    const rms = Math.sqrt(sum / Math.max(1, n));
    if (rms < 1e-5) throw new Error("silent render");
    const norm = Math.min(TARGET_RMS / rms, 0.98 / peak) * def.level;
    let buf = raw;
    if (total !== L) {
      buf = off.createBuffer(1, L, rate);
      buf.copyToChannel(d.subarray(0, L), 0);
    }
    postMs += performance.now() - t0;
    this.stats[mood] = { samplesMs, setupMs, buildMs, maxSliceMs: k.maxSlice, renderMs, postMs, seconds: L / rate, rate, rms: rms * norm, peak: peak * norm };
    return { buf, norm };
  }
}

/** Linear ramp from the current value (no clicks when a fade is interrupted). */
function ramp(p: AudioParam, now: number, to: number, len: number) {
  const from = p.value;
  p.cancelScheduledValues(now);
  p.setValueAtTime(from, now);
  p.linearRampToValueAtTime(to, now + len);
}

/** No-op until unlock(); a no-op for good when WebAudio is missing. */
export const music = new Music();
