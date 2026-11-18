// Procedural sound effects with WebAudio. No audio files needed for the prototype.

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;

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
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  private ready() {
    return !this.muted && this.ctx && this.master && this.noiseBuf ? { ctx: this.ctx, out: this.master, noise: this.noiseBuf } : null;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private noise(o: { type: BiquadFilterType; f0: number; f1?: number; q?: number; peak: number; attack?: number; decay: number; delay?: number }) {
    const r = this.ready();
    if (!r) return;
    const t = r.ctx.currentTime + (o.delay ?? 0);
    const src = r.ctx.createBufferSource();
    src.buffer = r.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = r.ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.attack ?? 0.005) + o.decay);
    const g = r.ctx.createGain();
    this.env(g, t, o.peak, o.attack ?? 0.005, o.decay);
    src.connect(f).connect(g).connect(r.out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
  }

  private tone(o: { wave: OscillatorType; f0: number; f1?: number; peak: number; attack?: number; decay: number; delay?: number }) {
    const r = this.ready();
    if (!r) return;
    const t = r.ctx.currentTime + (o.delay ?? 0);
    const osc = r.ctx.createOscillator();
    osc.type = o.wave;
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.attack ?? 0.005) + o.decay);
    const g = r.ctx.createGain();
    this.env(g, t, o.peak, o.attack ?? 0.005, o.decay);
    osc.connect(g).connect(r.out);
    osc.start(t);
    osc.stop(t + (o.attack ?? 0.005) + o.decay + 0.05);
  }

  swing(big = false) {
    this.noise({ type: "bandpass", f0: big ? 900 : 1400, f1: big ? 300 : 500, q: 1.4, peak: big ? 0.5 : 0.32, attack: 0.02, decay: big ? 0.18 : 0.11 });
  }
  hit(heavy = false) {
    this.tone({ wave: "sine", f0: heavy ? 150 : 220, f1: 50, peak: heavy ? 0.9 : 0.6, decay: heavy ? 0.22 : 0.12 });
    this.noise({ type: "highpass", f0: 2400, peak: heavy ? 0.5 : 0.35, decay: 0.06 });
    this.noise({ type: "lowpass", f0: 900, peak: heavy ? 0.6 : 0.3, decay: heavy ? 0.16 : 0.08 });
  }
  slam() {
    this.tone({ wave: "sine", f0: 110, f1: 32, peak: 1, decay: 0.5 });
    this.noise({ type: "lowpass", f0: 700, f1: 120, peak: 0.9, decay: 0.45 });
    this.noise({ type: "highpass", f0: 3000, peak: 0.25, decay: 0.2, delay: 0.02 });
  }
  dodge() {
    this.noise({ type: "bandpass", f0: 600, f1: 1800, q: 0.8, peak: 0.28, attack: 0.03, decay: 0.16 });
  }
  toss() {
    this.noise({ type: "bandpass", f0: 300, f1: 2400, q: 1.2, peak: 0.45, attack: 0.05, decay: 0.42 });
    this.tone({ wave: "triangle", f0: 220, f1: 660, peak: 0.18, attack: 0.04, decay: 0.3 });
  }
  shatter() {
    for (let i = 0; i < 3; i++) this.tone({ wave: "triangle", f0: 1800 + Math.random() * 1600, f1: 900, peak: 0.12, decay: 0.15, delay: i * 0.025 });
    this.noise({ type: "highpass", f0: 3500, peak: 0.4, decay: 0.18 });
  }
  hurt() {
    this.tone({ wave: "square", f0: 180, f1: 70, peak: 0.25, decay: 0.2 });
    this.noise({ type: "lowpass", f0: 1200, peak: 0.5, decay: 0.15 });
  }
  telegraph() {
    this.tone({ wave: "sawtooth", f0: 340, f1: 520, peak: 0.07, attack: 0.05, decay: 0.25 });
  }
  shardFire() {
    this.tone({ wave: "triangle", f0: 1300, f1: 600, peak: 0.16, decay: 0.12 });
  }
  reflect() {
    this.tone({ wave: "triangle", f0: 900, f1: 2400, peak: 0.3, decay: 0.16 });
    this.noise({ type: "highpass", f0: 4000, peak: 0.3, decay: 0.08 });
  }
  bark() {
    this.tone({ wave: "triangle", f0: 520, f1: 760, peak: 0.16, attack: 0.02, decay: 0.08 });
    this.tone({ wave: "triangle", f0: 640, f1: 900, peak: 0.14, attack: 0.02, decay: 0.08, delay: 0.1 });
  }
  wave() {
    [392, 523, 659].forEach((f, i) => this.tone({ wave: "triangle", f0: f, peak: 0.18, attack: 0.01, decay: 0.3, delay: i * 0.09 }));
  }
  clear() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone({ wave: "triangle", f0: f, peak: 0.22, attack: 0.01, decay: 0.5, delay: i * 0.11 }));
  }
  roar(death = false) {
    this.tone({ wave: "sawtooth", f0: death ? 160 : 110, f1: death ? 40 : 70, peak: 0.35, attack: 0.08, decay: death ? 1.4 : 0.9 });
    this.tone({ wave: "square", f0: death ? 80 : 55, f1: 35, peak: 0.22, attack: 0.1, decay: death ? 1.2 : 0.8 });
    this.noise({ type: "lowpass", f0: 900, f1: 200, peak: 0.7, attack: 0.08, decay: death ? 1.3 : 0.85 });
    this.noise({ type: "bandpass", f0: 400, f1: 250, q: 3, peak: 0.4, attack: 0.1, decay: 0.7 });
  }
  leap() {
    this.noise({ type: "bandpass", f0: 200, f1: 1600, q: 1, peak: 0.5, attack: 0.04, decay: 0.4 });
  }
  spike() {
    this.tone({ wave: "triangle", f0: 1400 + Math.random() * 600, f1: 500, peak: 0.1, decay: 0.12 });
    this.noise({ type: "highpass", f0: 2500, peak: 0.25, decay: 0.1 });
    this.noise({ type: "lowpass", f0: 500, peak: 0.25, decay: 0.12 });
  }
  breakBoss() {
    this.shatter();
    [784, 988, 1175].forEach((f, i) => this.tone({ wave: "square", f0: f, peak: 0.1, attack: 0.01, decay: 0.18, delay: i * 0.06 }));
  }
  ui() {
    this.tone({ wave: "triangle", f0: 880, f1: 1200, peak: 0.12, decay: 0.07 });
  }
}

export const sfx = new Sfx();
