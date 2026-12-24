import { stepEvents, stepSeconds, midiToFreq, type Mood, type MusicEvent } from './musicTheory';

/** How far ahead (seconds) notes are scheduled on the audio clock. */
const LOOKAHEAD = 0.35;
const TICK_MS = 90;

/**
 * Schedules the procedural score on the AudioContext clock (not on timers), so tempo stays rock
 * steady even when the main thread is busy. `bus` is the music gain node.
 */
export class MusicPlayer {
  private mood: Mood = 'menu';
  private intensity = 0;
  private step = 0;
  private nextTime = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private noise: AudioBuffer | null = null;

  constructor(private readonly ctx: AudioContext, private readonly bus: AudioNode) {}

  get playing(): boolean {
    return this.timer !== null;
  }

  setMood(mood: Mood, intensity = 0): void {
    this.mood = mood;
    this.intensity = intensity;
  }

  start(): void {
    if (this.timer !== null) return;
    this.nextTime = this.ctx.currentTime + 0.08;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    // If the context was suspended for a while, do not try to catch up on the missed notes.
    if (this.nextTime < this.ctx.currentTime - 0.5) this.nextTime = this.ctx.currentTime + 0.05;
    while (this.nextTime < this.ctx.currentTime + LOOKAHEAD) {
      const dur = stepSeconds(this.mood, this.intensity);
      for (const ev of stepEvents(this.step, this.mood, this.intensity)) this.play(ev, this.nextTime, dur);
      this.step += 1;
      this.nextTime += dur;
    }
  }

  private play(ev: MusicEvent, when: number, stepDur: number): void {
    const len = ev.steps * stepDur;
    try {
      switch (ev.voice) {
        case 'pad': this.pad(ev, when, len); break;
        case 'bass': this.tone(ev, when, len, 'square', 380, 0.16, 0.01); break;
        case 'arp': this.tone(ev, when, Math.max(len * 0.9, 0.06), 'triangle', 5200, 0.1, 0.004); break;
        case 'lead': this.tone(ev, when, len, 'sine', 4000, 0.12, 0.03); break;
        case 'kick': this.kick(ev, when); break;
        case 'hat': this.hat(ev, when); break;
      }
    } catch {
      // A failed voice must never stop the score.
    }
  }

  private envelope(when: number, peak: number, attack: number, length: number): GainNode {
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peak), when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + Math.max(attack + 0.02, length));
    return gain;
  }

  private tone(ev: MusicEvent, when: number, length: number, type: OscillatorType, cutoff: number, level: number, attack: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = midiToFreq(ev.midi);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff;
    const gain = this.envelope(when, level * ev.vel, attack, length);
    osc.connect(filter).connect(gain).connect(this.bus);
    osc.start(when);
    osc.stop(when + length + 0.05);
  }

  private pad(ev: MusicEvent, when: number, length: number): void {
    const gain = this.ctx.createGain();
    const peak = 0.05 * ev.vel;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(peak, when + Math.min(0.6, length * 0.3));
    gain.gain.linearRampToValueAtTime(0.0001, when + length);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.connect(gain).connect(this.bus);
    for (const detune of [-7, 7]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = midiToFreq(ev.midi);
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(when);
      osc.stop(when + length + 0.05);
    }
  }

  private kick(ev: MusicEvent, when: number): void {
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, when);
    osc.frequency.exponentialRampToValueAtTime(42, when + 0.12);
    const gain = this.envelope(when, 0.34 * ev.vel, 0.003, 0.18);
    osc.connect(gain).connect(this.bus);
    osc.start(when);
    osc.stop(when + 0.22);
  }

  private hat(ev: MusicEvent, when: number): void {
    if (!this.noise) this.noise = this.makeNoise();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    const gain = this.envelope(when, 0.09 * ev.vel, 0.002, 0.05);
    src.connect(filter).connect(gain).connect(this.bus);
    src.start(when);
    src.stop(when + 0.07);
  }

  private makeNoise(): AudioBuffer {
    const length = Math.floor(this.ctx.sampleRate * 0.2);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
}
