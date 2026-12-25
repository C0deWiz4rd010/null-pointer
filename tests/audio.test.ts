import { beforeEach, describe, expect, test } from 'vitest';
import { DEFAULT_AUDIO, sanitizeAudio, volumeToGain } from '../src/audio/audioSettings';
import {
  BARS_PER_LOOP,
  CHORDS,
  STEPS_PER_BAR,
  STEPS_PER_LOOP,
  TEMPO,
  chordAt,
  midiToFreq,
  stepEvents,
  stepSeconds,
  type Mood,
} from '../src/audio/musicTheory';
import { SFX, SFX_IDS, eventSounds, hitSfx, sfxForCard } from '../src/audio/sfx';
import { SoundSystem } from '../src/audio/SoundSystem';
import { CARD_LIBRARY } from '../src/game/cards/CardLibrary';
import { cardById } from '../src/game/cards/cardById';

describe('audio settings', () => {
  test('volume curve is monotonic and clamped', () => {
    expect(volumeToGain(0)).toBe(0);
    expect(volumeToGain(1)).toBe(1);
    expect(volumeToGain(2)).toBe(1);
    expect(volumeToGain(-1)).toBe(0);
    expect(volumeToGain(0.5)).toBeLessThan(0.5);
    expect(volumeToGain(0.6)).toBeGreaterThan(volumeToGain(0.5));
  });

  test('sanitize falls back to defaults and clamps', () => {
    expect(sanitizeAudio(null)).toEqual(DEFAULT_AUDIO);
    expect(sanitizeAudio('x')).toEqual(DEFAULT_AUDIO);
    expect(sanitizeAudio({ master: 5, sfx: -2, music: 'loud' })).toEqual({ master: 1, sfx: 0, music: DEFAULT_AUDIO.music });
    expect(sanitizeAudio({ master: NaN })).toEqual(DEFAULT_AUDIO);
  });
});

describe('sound effect table', () => {
  test('has a rich catalog of at least 30 effects', () => {
    expect(SFX_IDS.length).toBeGreaterThanOrEqual(30);
  });

  test.each(SFX_IDS)('%s is well-formed and not too loud or long', (id) => {
    const def = SFX[id] as { tones: ReadonlyArray<{ t: number; d: number; f: number; f2?: number; v: number; noise?: boolean }>; cooldown?: number };
    expect(def.tones.length).toBeGreaterThan(0);
    let end = 0;
    for (const tone of def.tones) {
      expect(tone.d).toBeGreaterThan(0);
      expect(tone.t).toBeGreaterThanOrEqual(0);
      expect(tone.v).toBeGreaterThan(0);
      expect(tone.v).toBeLessThanOrEqual(0.3);
      if (!tone.noise) {
        expect(tone.f).toBeGreaterThan(20);
        expect(tone.f).toBeLessThan(12000);
        if (tone.f2) expect(tone.f2).toBeGreaterThan(20);
      }
      end = Math.max(end, tone.t + tone.d);
    }
    // Loudest moment: the sum of all voices that sound at the same time.
    const peak = Math.max(...def.tones.map((a) => def.tones.filter((b) => b.t < a.t + a.d && a.t < b.t + b.d).reduce((sum, b) => sum + b.v, 0)));
    expect(end).toBeLessThanOrEqual(1.2);
    // Overlapping voices of one effect must not stack to clipping levels on their own.
    expect(peak).toBeLessThanOrEqual(0.8);
  });

  test('cards map to flavour sounds that exist and always lead with cardPlay', () => {
    for (const card of CARD_LIBRARY) {
      const ids = sfxForCard(card);
      expect(ids[0]).toBe('cardPlay');
      expect(ids.length).toBeLessThanOrEqual(3);
      expect(new Set(ids).size).toBe(ids.length);
      for (const id of ids) expect(SFX_IDS).toContain(id);
    }
  });

  test('specific cards get fitting flavour', () => {
    expect(sfxForCard(cardById('OP-013'))).toContain('debuff'); // SHR drains CPU
    for (const id of ['OP-003', 'OP-005', 'OP-019']) expect(sfxForCard(cardById(id))).not.toContain('debuff'); // their status sounds when it lands
    expect(sfxForCard(cardById('OP-012'))).toContain('charge'); // SHL: the next blow is stronger
    expect(sfxForCard(cardById('OP-006'))).toContain('stack'); // PUSH
    expect(sfxForCard(cardById('OP-044'))).toContain('cardDraw'); // RET
  });

  test('what happens on the board sounds from its event, so nothing is heard twice', () => {
    for (const card of CARD_LIBRARY) for (const id of ['armor', 'burn', 'push', 'dash', 'block', 'heal']) expect(sfxForCard(card)).not.toContain(id);
    const ids = (body: object, cause = { kind: 'card', id: 'OP-001' }) => eventSounds({ seq: 0, actor: 'p', cause, ...body } as never, 'p').map((s) => s.id);
    const hit = { type: 'hit', target: 'e', hitIndex: 0 };
    expect(ids({ ...hit, net: 4, blocked: 0 })).toEqual(['hitLight']);
    expect(ids({ ...hit, net: 14, blocked: 3 })).toEqual(['hitHeavy', 'block']);
    expect(ids({ ...hit, net: 0, blocked: 5 })).toEqual(['block']);
    expect(ids({ ...hit, net: 9, blocked: 0 }, { kind: 'rule', id: 'collision' })).toEqual(['collision']);
    expect(ids({ ...hit, net: 3, blocked: 0 }, { kind: 'status', id: 'burn' })).toEqual(['burn']);
    expect(ids({ ...hit, target: 'p', net: 3, blocked: 0 })).toEqual(['hitPlayer']);
    expect(ids({ type: 'move', target: 'p', how: 'step' })).toEqual(['dash']);
    expect(ids({ type: 'move', target: 'e', how: 'push' })).toEqual(['push']);
    expect(ids({ type: 'armor', target: 'p', delta: -3 })).toEqual([]);
    expect(ids({ type: 'round' })).toEqual([]);
  });

  test('hit sounds scale with damage and distinguish the player', () => {
    expect(hitSfx(4, false)).toBe('hitLight');
    expect(hitSfx(12, false)).toBe('hitHeavy');
    expect(hitSfx(30, true)).toBe('hitPlayer');
  });
});

describe('music theory', () => {
  const moods: Mood[] = ['menu', 'map', 'combat', 'boss'];

  test('note math', () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 6);
    expect(midiToFreq(57)).toBeCloseTo(220, 6);
    expect(midiToFreq(81)).toBeCloseTo(880, 6);
  });

  test('the loop is four bars and chords change every bar', () => {
    expect(STEPS_PER_LOOP).toBe(STEPS_PER_BAR * BARS_PER_LOOP);
    expect(chordAt(0)).toEqual(CHORDS[0]);
    expect(chordAt(STEPS_PER_BAR)).toEqual(CHORDS[1]);
    expect(chordAt(STEPS_PER_LOOP)).toEqual(CHORDS[0]);
  });

  test('tempo rises from menu to boss', () => {
    expect(TEMPO.menu).toBeLessThan(TEMPO.map);
    expect(TEMPO.map).toBeLessThan(TEMPO.combat);
    expect(TEMPO.combat).toBeLessThan(TEMPO.boss);
    expect(stepSeconds('boss')).toBeLessThan(stepSeconds('menu'));
    expect(stepSeconds('combat', 3)).toBeLessThan(stepSeconds('combat', 0));
  });

  test('the sequencer is deterministic and loops', () => {
    for (const mood of moods) {
      for (let step = 0; step < STEPS_PER_LOOP; step += 1) {
        expect(stepEvents(step, mood, 2)).toEqual(stepEvents(step + STEPS_PER_LOOP, mood, 2));
      }
    }
  });

  test('every mood has a pad on the first beat of each bar', () => {
    for (const mood of moods) {
      for (let bar = 0; bar < BARS_PER_LOOP; bar += 1) {
        const pads = stepEvents(bar * STEPS_PER_BAR, mood, 0).filter((e) => e.voice === 'pad');
        expect(pads, `${mood} bar ${bar}`).toHaveLength(3);
      }
    }
  });

  test('layers build with mood and intensity', () => {
    const count = (mood: Mood, intensity: number, voice: string) => {
      let n = 0;
      for (let s = 0; s < STEPS_PER_LOOP; s += 1) n += stepEvents(s, mood, intensity).filter((e) => e.voice === voice).length;
      return n;
    };
    expect(count('menu', 0, 'bass')).toBe(0);
    expect(count('menu', 0, 'kick')).toBe(0);
    expect(count('combat', 0, 'bass')).toBeGreaterThan(0);
    expect(count('combat', 0, 'kick')).toBe(0);
    expect(count('combat', 1, 'kick')).toBeGreaterThan(0);
    expect(count('combat', 1, 'hat')).toBe(0);
    expect(count('combat', 2, 'hat')).toBeGreaterThan(0);
    expect(count('boss', 0, 'hat')).toBe(0);
    expect(count('boss', 1, 'hat')).toBeGreaterThan(0); // boss counts as one intensity level higher
    expect(count('combat', 3, 'kick')).toBeGreaterThan(count('combat', 1, 'kick'));
    expect(count('combat', 2, 'arp')).toBeGreaterThan(count('map', 0, 'arp'));
  });

  test('all events are playable', () => {
    for (const mood of moods) {
      for (let s = 0; s < STEPS_PER_LOOP; s += 1) {
        for (const e of stepEvents(s, mood, 3)) {
          expect(e.steps).toBeGreaterThan(0);
          expect(e.vel).toBeGreaterThan(0);
          expect(e.vel).toBeLessThanOrEqual(1);
          if (e.voice !== 'kick' && e.voice !== 'hat') {
            expect(midiToFreq(e.midi)).toBeGreaterThan(20);
            expect(midiToFreq(e.midi)).toBeLessThan(6000);
          }
        }
      }
    }
  });
});

// ── Engine against a fake AudioContext ────────────────────────────────────────

class FakeParam {
  value = 0;
  calls: string[] = [];
  setValueAtTime(v: number) { this.value = v; this.calls.push('set'); return this; }
  linearRampToValueAtTime(v: number) { this.value = v; this.calls.push('lin'); return this; }
  exponentialRampToValueAtTime(v: number) { this.value = v; this.calls.push('exp'); return this; }
  setTargetAtTime(v: number) { this.value = v; this.calls.push('target'); return this; }
  cancelScheduledValues() { return this; }
}

class FakeNode {
  connected: FakeNode[] = [];
  connect(n: FakeNode) { this.connected.push(n); return n; }
  disconnect() { /* noop */ }
}

class FakeCtx {
  currentTime = 1;
  state: 'running' | 'suspended' = 'running';
  sampleRate = 8000;
  destination = new FakeNode();
  oscillators = 0;
  buffers = 0;
  gains: FakeGain[] = [];
  createGain() { const g = new FakeGain(); this.gains.push(g); return g; }
  createDynamicsCompressor() { return Object.assign(new FakeNode(), { threshold: new FakeParam(), knee: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() }); }
  createBiquadFilter() { return Object.assign(new FakeNode(), { type: '', frequency: new FakeParam() }); }
  createOscillator() { this.oscillators += 1; return new FakeSource(); }
  createBufferSource() { return new FakeSource(); }
  createBuffer() { this.buffers += 1; return { getChannelData: () => new Float32Array(8000) }; }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
}
class FakeGain extends FakeNode { gain = new FakeParam(); }
class FakeSource extends FakeNode {
  type = '';
  frequency = new FakeParam();
  detune = new FakeParam();
  buffer: unknown = null;
  loop = false;
  started = 0;
  onended: (() => void) | null = null;
  start() { this.started += 1; }
  stop() { /* noop */ }
}

describe('SoundSystem engine', () => {
  let sys: SoundSystem;
  let ctx: FakeCtx;

  beforeEach(() => {
    sys = new SoundSystem();
    ctx = new FakeCtx();
    sys.attachContext(ctx as unknown as AudioContext);
  });

  test('every sound effect plays without throwing and creates voices', () => {
    for (const id of SFX_IDS) {
      expect(() => sys.play(id)).not.toThrow();
    }
    expect(ctx.oscillators).toBeGreaterThan(30);
  });

  test('muted or suspended contexts play nothing', () => {
    sys.setMuted(true);
    sys.play('uiClick');
    expect(ctx.oscillators).toBe(0);
    sys.setMuted(false);
    ctx.state = 'suspended';
    sys.play('uiClick');
    expect(ctx.oscillators).toBe(0);
    ctx.state = 'running';
    sys.play('uiClick');
    expect(ctx.oscillators).toBeGreaterThan(0);
  });

  test('cooldowns suppress rapid repeats', () => {
    let now = 1000;
    (sys as unknown as { clock: () => number }).clock = () => now;
    sys.play('uiHover');
    const first = ctx.oscillators;
    now += 10;
    sys.play('uiHover');
    expect(ctx.oscillators).toBe(first);
    now += 200;
    sys.play('uiHover');
    expect(ctx.oscillators).toBeGreaterThan(first);
  });

  test('configure applies volumes and mute to the gain graph', () => {
    sys.configure({ master: 0.5, sfx: 1, music: 0 }, false);
    expect(sys.getSettings()).toEqual({ master: 0.5, sfx: 1, music: 0 });
    const toggled = sys.toggleMute();
    expect(toggled).toBe(true);
    expect(sys.isMuted).toBe(true);
    expect(sys.toggleMute()).toBe(false);
  });

  test('music only runs when audible', () => {
    sys.configure({ master: 1, sfx: 1, music: 0 }, false);
    const internals = sys as unknown as { music: { playing: boolean } | null };
    expect(internals.music?.playing).toBe(false);
    sys.configure({ music: 0.5 }, false);
    expect(internals.music?.playing).toBe(true);
    sys.setMuted(true);
    expect(internals.music?.playing).toBe(false);
    sys.setMuted(false);
    expect(internals.music?.playing).toBe(true);
    sys.setMuted(true);
  });

  test('all helpers are safe without any audio context', () => {
    const silent = new SoundSystem();
    expect(() => {
      silent.play('victory');
      silent.playCard(cardById('OP-001'));
      silent.playEvent({ type: 'hit', target: 'e', at: { q: 0, r: 0 }, raw: 20, blocked: 0, net: 20, hitIndex: 0, hpAfter: 1, armorAfter: 0, seq: 0, actor: 'p', cause: { kind: 'card', id: 'OP-001' } }, 'p');
      silent.setMusicMood('boss', 2);
      silent.duckMusic();
      silent.configure({ master: 0.3 }, true);
      silent.toggleMute();
    }).not.toThrow();
  });

  test('card and damage helpers trigger sounds', () => {
    sys.playCard(cardById('OP-033'));
    expect(ctx.oscillators).toBeGreaterThan(1);
    const before = ctx.oscillators;
    sys.playEvent({ type: 'hit', target: 'e', at: { q: 0, r: 0 }, raw: 20, blocked: 0, net: 20, hitIndex: 0, hpAfter: 1, armorAfter: 0, seq: 0, actor: 'p', cause: { kind: 'card', id: 'OP-001' } }, 'p');
    expect(ctx.oscillators).toBeGreaterThan(before);
  });
});
