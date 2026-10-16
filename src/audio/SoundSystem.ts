import type { CardDefinition } from '../game/cards/types';
import { DEFAULT_AUDIO, sanitizeAudio, volumeToGain, type AudioSettings } from './audioSettings';
import { MusicPlayer } from './MusicPlayer';
import type { Mood } from './musicTheory';
import { SFX, hitSfx, sfxForCard, type SfxId, type Tone } from './sfx';

/** Effects that must always play, even when the voice budget is exhausted. */
const CRITICAL: ReadonlySet<SfxId> = new Set<SfxId>(['victory', 'defeat', 'bossDeath', 'phaseTwo', 'uiError', 'lowHp']);
const MAX_VOICES = 56;

interface PlayOptions {
  /** Pitch multiplier applied on top of the random variation. */
  pitch?: number;
  /** Gain multiplier for this play. */
  volume?: number;
}

/**
 * Synthesized audio: SFX plus adaptive procedural music.
 *
 * - The AudioContext is created and resumed on the first user gesture (browsers block autoplay).
 * - Everything is scheduled on the audio clock, never with setTimeout.
 * - Master -> compressor keeps overlapping sounds from clipping.
 * - Every call is a safe no-op when audio is unavailable.
 */
class SoundSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private music: MusicPlayer | null = null;
  private noise: AudioBuffer | null = null;

  private settings: AudioSettings = { ...DEFAULT_AUDIO };
  private muted = false;
  private voices = 0;
  private readonly lastPlayed = new Map<SfxId, number>();
  private mood: { mood: Mood; intensity: number } = { mood: 'menu', intensity: 0 };
  private listening = false;

  /** Injected for tests; defaults to `performance.now`. */
  private clock: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  /** Registers the first-gesture unlock. Safe to call more than once. */
  init(): void {
    if (this.listening || typeof window === 'undefined') return;
    this.listening = true;
    const unlock = () => {
      this.unlock();
      if (this.ctx && this.ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) void this.ctx.suspend().catch(() => undefined);
        else if (!this.muted) void this.ctx.resume().catch(() => undefined);
      });
    }
  }

  /** Creates the context (if needed) and resumes it. Must run inside a user gesture. */
  unlock(): void {
    if (!this.ctx) this.createContext();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    this.syncMusic();
  }

  /** Test hook: use a provided context instead of the browser's. */
  attachContext(ctx: AudioContext): void {
    this.ctx = ctx;
    this.buildGraph(ctx);
  }

  private createContext(): void {
    try {
      const Ctor = window.AudioContext ?? (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      this.buildGraph(ctx);
    } catch {
      this.ctx = null;
    }
  }

  private buildGraph(ctx: AudioContext): void {
    const master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 24;
    comp.ratio.value = 10;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const sfx = ctx.createGain();
    const music = ctx.createGain();
    sfx.connect(master);
    music.connect(master);
    master.connect(comp).connect(ctx.destination);
    this.master = master;
    this.sfxBus = sfx;
    this.musicBus = music;
    this.music = new MusicPlayer(ctx, music);
    this.music.setMood(this.mood.mood, this.mood.intensity);
    this.applyGains();
  }

  // ── Settings ───────────────────────────────────────────────────────────────

  configure(settings: Partial<AudioSettings> | undefined, muted: boolean): void {
    this.settings = sanitizeAudio({ ...this.settings, ...(settings ?? {}) });
    this.muted = muted;
    this.applyGains();
    this.syncMusic();
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyGains();
    this.syncMusic();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private applyGains(): void {
    if (!this.ctx || !this.master || !this.sfxBus || !this.musicBus) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : volumeToGain(this.settings.master), t, 0.02);
    this.sfxBus.gain.setTargetAtTime(volumeToGain(this.settings.sfx), t, 0.02);
    this.musicBus.gain.setTargetAtTime(volumeToGain(this.settings.music) * 0.8, t, 0.05);
  }

  private syncMusic(): void {
    if (!this.music || !this.ctx) return;
    const shouldPlay = !this.muted && this.settings.music > 0 && this.settings.master > 0 && this.ctx.state !== 'closed';
    if (shouldPlay && !this.music.playing) this.music.start();
    else if (!shouldPlay && this.music.playing) this.music.stop();
  }

  // ── Music ──────────────────────────────────────────────────────────────────

  setMusicMood(mood: Mood, intensity = 0): void {
    this.mood = { mood, intensity };
    this.music?.setMood(mood, intensity);
  }

  /** Briefly lowers the music so a stinger (victory, defeat) stands out. */
  duckMusic(seconds = 1.6): void {
    if (!this.ctx || !this.musicBus) return;
    const t = this.ctx.currentTime;
    const base = volumeToGain(this.settings.music) * 0.8;
    this.musicBus.gain.cancelScheduledValues(t);
    this.musicBus.gain.setTargetAtTime(base * 0.25, t, 0.04);
    this.musicBus.gain.setTargetAtTime(base, t + seconds, 0.4);
  }

  // ── Sound effects ──────────────────────────────────────────────────────────

  play(id: SfxId, opts: PlayOptions = {}): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfxBus || this.muted || ctx.state !== 'running') return;
    const def = SFX[id] as { tones: readonly Tone[]; cooldown?: number; variation?: number };

    const now = this.clock();
    const cooldown = def.cooldown ?? 0;
    const last = this.lastPlayed.get(id);
    if (cooldown > 0 && last !== undefined && now - last < cooldown) return;
    this.lastPlayed.set(id, now);
    if (this.voices > MAX_VOICES && !CRITICAL.has(id)) return;

    const variation = def.variation ?? 0.04;
    const pitch = (opts.pitch ?? 1) * (1 + (Math.random() - 0.5) * variation);
    const base = ctx.currentTime + 0.005;
    const volume = opts.volume ?? 1;
    for (const tone of def.tones) {
      try {
        this.playTone(tone, base, pitch, volume);
      } catch {
        // Ignore individual voice failures.
      }
    }
    if (id === 'victory' || id === 'defeat') this.duckMusic();
  }

  private playTone(tone: Tone, base: number, pitch: number, volume: number): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus) return;
    const start = base + tone.t;
    const end = start + tone.d;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, tone.v * volume), start + Math.min(0.006, tone.d / 3));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    let source: AudioScheduledSourceNode;
    if (tone.noise) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx);
      src.loop = true;
      source = src;
    } else {
      const osc = ctx.createOscillator();
      osc.type = tone.type ?? 'square';
      osc.frequency.setValueAtTime(tone.f * pitch, start);
      if (tone.f2) osc.frequency.exponentialRampToValueAtTime(tone.f2 * pitch, end);
      source = osc;
    }

    let node: AudioNode = source;
    if (tone.lp) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = tone.lp;
      source.connect(filter);
      node = filter;
    }
    node.connect(gain).connect(bus);

    this.voices += 1;
    source.onended = () => {
      this.voices = Math.max(0, this.voices - 1);
      try { gain.disconnect(); } catch { /* already disconnected */ }
    };
    source.start(start);
    source.stop(end + 0.02);
  }

  private noiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noise) return this.noise;
    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }

  // ── Game-level helpers ─────────────────────────────────────────────────────

  /** Sounds for playing a card (flavour only; damage and heal come from engine events). */
  playCard(card: CardDefinition): void {
    sfxForCard(card).forEach((id, i) => {
      if (i === 0) this.play(id);
      else this.play(id, { volume: 0.8 });
    });
  }

  /** Sound for a damage event: heavier for big hits and a distinct one when the player is hurt. */
  playDamage(amount: number, onPlayer: boolean): void {
    this.play(hitSfx(amount, onPlayer), { volume: Math.min(1.25, 0.8 + amount / 40) });
  }

  // Legacy names kept until every caller uses `play`.
  playCardPlay(): void { this.play('cardPlay'); }
  playHit(): void { this.play('hitLight'); }
  playHeal(): void { this.play('heal'); }
  playEndTurn(): void { this.play('endTurn'); }
  playEnemyDeath(): void { this.play('enemyDeath'); }
  playVictory(): void { this.play('victory'); }
  playDefeat(): void { this.play('defeat'); }
  playRelicPick(): void { this.play('relic'); }
  playError(): void { this.play('uiError'); }
  playPhaseTwo(): void { this.play('phaseTwo'); }
}

export const soundSystem = new SoundSystem();
export { SoundSystem };
