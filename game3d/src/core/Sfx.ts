// Procedural sound effects with WebAudio. No audio files: every sound is synthesized from noise and
// oscillators, the same recipes as the 2D game.
//
// Performance: synthesizing live (filters, oscillators, envelope automation) cost the audio thread
// 8.5 ms of CPU per frame in a busy fight on the target laptop. So each recipe is rendered ONCE into
// an AudioBuffer with an OfflineAudioContext when audio unlocks, and playing a sound is just one
// buffer source + one gain node. Sounds asked for before baking finishes are synthesized live.

/** Most sounds alive at once (important cues ignore the cap). */
const MAX_VOICES = 16;

type Synth = { ctx: BaseAudioContext; out: AudioNode; noise: AudioBuffer };
type Recipe = (s: Synth) => void;

/** Seconds of audio rendered per recipe (longest recipe end + tail). */
const BAKE_SECONDS = 1.6;

const env = (g: GainNode, t: number, peak: number, attack: number, decay: number) => {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
};

function noise(s: Synth, o: { type: BiquadFilterType; f0: number; f1?: number; q?: number; peak: number; attack?: number; decay: number; delay?: number }) {
  const t = s.ctx.currentTime + (o.delay ?? 0);
  const src = s.ctx.createBufferSource();
  src.buffer = s.noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = s.ctx.createBiquadFilter();
  f.type = o.type;
  f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.attack ?? 0.005) + o.decay);
  const g = s.ctx.createGain();
  env(g, t, o.peak, o.attack ?? 0.005, o.decay);
  src.connect(f).connect(g).connect(s.out);
  src.start(t, Math.random() * 0.5);
  src.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
}

function tone(s: Synth, o: { wave: OscillatorType; f0: number; f1?: number; peak: number; attack?: number; decay: number; delay?: number }) {
  const t = s.ctx.currentTime + (o.delay ?? 0);
  const osc = s.ctx.createOscillator();
  osc.type = o.wave;
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.attack ?? 0.005) + o.decay);
  const g = s.ctx.createGain();
  env(g, t, o.peak, o.attack ?? 0.005, o.decay);
  osc.connect(g).connect(s.out);
  osc.start(t);
  osc.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
}

const shatter: Recipe = (s) => {
  for (let i = 0; i < 3; i++) tone(s, { wave: "triangle", f0: 1800 + Math.random() * 1600, f1: 900, peak: 0.12, decay: 0.15, delay: i * 0.025 });
  noise(s, { type: "highpass", f0: 3500, peak: 0.4, decay: 0.18 });
};
const swing = (big: boolean): Recipe => (s) =>
  noise(s, { type: "bandpass", f0: big ? 900 : 1400, f1: big ? 300 : 500, q: 1.4, peak: big ? 0.5 : 0.32, attack: 0.02, decay: big ? 0.18 : 0.11 });
const hit = (heavy: boolean): Recipe => (s) => {
  tone(s, { wave: "sine", f0: heavy ? 150 : 220, f1: 50, peak: heavy ? 0.9 : 0.6, decay: heavy ? 0.22 : 0.12 });
  noise(s, { type: "highpass", f0: 2400, peak: heavy ? 0.5 : 0.35, decay: 0.06 });
  noise(s, { type: "lowpass", f0: 900, peak: heavy ? 0.6 : 0.3, decay: heavy ? 0.16 : 0.08 });
};
const roar = (death: boolean): Recipe => (s) => {
  tone(s, { wave: "sawtooth", f0: death ? 160 : 110, f1: death ? 40 : 70, peak: 0.35, attack: 0.08, decay: death ? 1.4 : 0.9 });
  tone(s, { wave: "square", f0: death ? 80 : 55, f1: 35, peak: 0.22, attack: 0.1, decay: death ? 1.2 : 0.8 });
  noise(s, { type: "lowpass", f0: 900, f1: 200, peak: 0.7, attack: 0.08, decay: death ? 1.3 : 0.85 });
  noise(s, { type: "bandpass", f0: 400, f1: 250, q: 3, peak: 0.4, attack: 0.1, decay: 0.7 });
};

/** Every sound in the game. Names with a variant suffix are baked separately. */
const RECIPES = {
  swing: swing(false),
  swingBig: swing(true),
  hit: hit(false),
  hitHeavy: hit(true),
  slam: (s) => {
    tone(s, { wave: "sine", f0: 110, f1: 32, peak: 1, decay: 0.5 });
    noise(s, { type: "lowpass", f0: 700, f1: 120, peak: 0.9, decay: 0.45 });
    noise(s, { type: "highpass", f0: 3000, peak: 0.25, decay: 0.2, delay: 0.02 });
  },
  dodge: (s) => noise(s, { type: "bandpass", f0: 600, f1: 1800, q: 0.8, peak: 0.28, attack: 0.03, decay: 0.16 }),
  toss: (s) => {
    noise(s, { type: "bandpass", f0: 300, f1: 2400, q: 1.2, peak: 0.45, attack: 0.05, decay: 0.42 });
    tone(s, { wave: "triangle", f0: 220, f1: 660, peak: 0.18, attack: 0.04, decay: 0.3 });
  },
  shatter,
  hurt: (s) => {
    tone(s, { wave: "square", f0: 180, f1: 70, peak: 0.25, decay: 0.2 });
    noise(s, { type: "lowpass", f0: 1200, peak: 0.5, decay: 0.15 });
  },
  telegraph: (s) => tone(s, { wave: "sawtooth", f0: 340, f1: 520, peak: 0.07, attack: 0.05, decay: 0.25 }),
  shardFire: (s) => tone(s, { wave: "triangle", f0: 1300, f1: 600, peak: 0.16, decay: 0.12 }),
  reflect: (s) => {
    tone(s, { wave: "triangle", f0: 900, f1: 2400, peak: 0.3, decay: 0.16 });
    noise(s, { type: "highpass", f0: 4000, peak: 0.3, decay: 0.08 });
  },
  bark: (s) => {
    tone(s, { wave: "triangle", f0: 520, f1: 760, peak: 0.16, attack: 0.02, decay: 0.08 });
    tone(s, { wave: "triangle", f0: 640, f1: 900, peak: 0.14, attack: 0.02, decay: 0.08, delay: 0.1 });
  },
  wave: (s) => [392, 523, 659].forEach((f, i) => tone(s, { wave: "triangle", f0: f, peak: 0.18, attack: 0.01, decay: 0.3, delay: i * 0.09 })),
  clear: (s) => [523, 659, 784, 1046].forEach((f, i) => tone(s, { wave: "triangle", f0: f, peak: 0.22, attack: 0.01, decay: 0.5, delay: i * 0.11 })),
  roar: roar(false),
  roarDeath: roar(true),
  leap: (s) => noise(s, { type: "bandpass", f0: 200, f1: 1600, q: 1, peak: 0.5, attack: 0.04, decay: 0.4 }),
  spike: (s) => {
    tone(s, { wave: "triangle", f0: 1400 + Math.random() * 600, f1: 500, peak: 0.1, decay: 0.12 });
    noise(s, { type: "highpass", f0: 2500, peak: 0.25, decay: 0.1 });
    noise(s, { type: "lowpass", f0: 500, peak: 0.25, decay: 0.12 });
  },
  breakBoss: (s) => {
    shatter(s);
    [784, 988, 1175].forEach((f, i) => tone(s, { wave: "square", f0: f, peak: 0.1, attack: 0.01, decay: 0.18, delay: i * 0.06 }));
  },
  ui: (s) => tone(s, { wave: "triangle", f0: 880, f1: 1200, peak: 0.12, decay: 0.07 }),
} satisfies Record<string, Recipe>;

type Name = keyof typeof RECIPES;

/** Cues that always play (ignore the voice cap). */
const IMPORTANT = new Set<Name>(["slam", "roar", "roarDeath", "breakBoss", "wave", "clear", "ui"]);
/** Minimum seconds between two plays of the same sound (a sweep hitting five imps plays one hit). */
const GAP: Partial<Record<Name, number>> = { telegraph: 0.12, shardFire: 0.12, spike: 0.12, bark: 0.12 };

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private baked = new Map<Name, AudioBuffer>();
  private voices = 0;
  private last = new Map<Name, number>();
  muted = false;

  /** The shared AudioContext once unlocked (read-only; Music plays through it). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** Must be called from a user gesture (key / click / pad button). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp).connect(this.ctx.destination);
    this.noiseBuf = makeNoise(this.ctx);
    void this.bake(this.ctx.sampleRate);
  }

  /** Render every recipe once, off the audio thread's real-time path. */
  private async bake(rate: number) {
    if (typeof OfflineAudioContext === "undefined") return;
    for (const name of Object.keys(RECIPES) as Name[]) {
      try {
        const off = new OfflineAudioContext(1, Math.ceil(rate * BAKE_SECONDS), rate);
        RECIPES[name]({ ctx: off, out: off.destination, noise: makeNoise(off) });
        this.baked.set(name, await off.startRendering());
      } catch {
        /* this one stays live-synthesized */
      }
    }
  }

  private play(name: Name) {
    const ctx = this.ctx;
    const out = this.master;
    if (this.muted || !ctx || !out || !this.noiseBuf) return;
    const now = ctx.currentTime;
    if (now - (this.last.get(name) ?? -1) < (GAP[name] ?? 0.05)) return;
    if (!IMPORTANT.has(name) && this.voices >= MAX_VOICES) return;
    this.last.set(name, now);

    const buf = this.baked.get(name);
    if (!buf) return RECIPES[name]({ ctx, out, noise: this.noiseBuf });
    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Small pitch jitter so repeats don't sound identical (live recipes randomized their noise).
    src.playbackRate.value = 0.94 + Math.random() * 0.12;
    src.connect(out);
    this.voices++;
    src.onended = () => {
      this.voices--;
      src.disconnect();
    };
    src.start(now);
  }

  swing(big = false) {
    this.play(big ? "swingBig" : "swing");
  }
  hit(heavy = false) {
    this.play(heavy ? "hitHeavy" : "hit");
  }
  slam() {
    this.play("slam");
  }
  dodge() {
    this.play("dodge");
  }
  toss() {
    this.play("toss");
  }
  shatter() {
    this.play("shatter");
  }
  hurt() {
    this.play("hurt");
  }
  telegraph() {
    this.play("telegraph");
  }
  shardFire() {
    this.play("shardFire");
  }
  reflect() {
    this.play("reflect");
  }
  bark() {
    this.play("bark");
  }
  wave() {
    this.play("wave");
  }
  clear() {
    this.play("clear");
  }
  roar(death = false) {
    this.play(death ? "roarDeath" : "roar");
  }
  leap() {
    this.play("leap");
  }
  spike() {
    this.play("spike");
  }
  breakBoss() {
    this.play("breakBoss");
  }
  ui() {
    this.play("ui");
  }
}

function makeNoise(ctx: BaseAudioContext): AudioBuffer {
  const len = ctx.sampleRate;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return b;
}

export const sfx = new Sfx();
