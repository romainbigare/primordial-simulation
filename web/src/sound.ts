// The page's sound (handover 10.6 and 11.3): the one module that knows sounds, all made here with WebAudio, no files. It
// holds the one audio context, the voices that go on (the land's, a storm's rain, a fire) and the short sounds of the god
// tools' strikes (sound-cues.ts). No context exists before `start`, which the player's gesture calls (sound-control.ts).
import { VOICES, type AmbientMix, type Voice } from './ambient-fields';
import type { CueKind } from './sound-cues';

/** A voice that goes on: its highpass and lowpass (Hz), its level and the rate of its swell (Hz). */
const VOICE_BANDS: Record<Voice, [number, number, number, number]> = {
  surf: [130, 1200, 0.22, 0.095], river: [320, 2600, 0.15, 0.31], canopy: [850, 5500, 0.09, 0.16],
  meadow: [1700, 7200, 0.062, 0.23], wind: [75, 900, 0.18, 0.07], sand: [900, 4200, 0.09, 0.12], rain: [900, 8000, 0.13, 0.21],
  fire: [220, 5200, 0.16, 0.55],
};
/** The short impacts over a voice's wash: the loop's length (s), the longest gap between two (s), how long one rings (s),
 * its pitch (Hz), its loudest and the share of it that is noise. */
interface Patter { loopS: number; gapS: number; lifeS: number; pitch: number; gain: number; hiss: number }
const PATTERS: Partial<Record<Voice, Patter>> = {
  rain: { loopS: 13, gapS: 0.036, lifeS: 0.004, pitch: 2400, gain: 0.49, hiss: 0.76 },
  river: { loopS: 17, gapS: 0.11, lifeS: 0.013, pitch: 700, gain: 0.37, hiss: 0 },
  fire: { loopS: 11, gapS: 0.16, lifeS: 0.003, pitch: 1500, gain: 0.8, hiss: 0.92 },
};

/** A strike's sound: the noise through a filter that glides, and under it (`tone`) a sine that falls; each from and to
 * Hz, its loudest, the time it takes to be loudest and to die away (s). */
interface Strike { filter: BiquadFilterType; from: number; to: number; gain: number; attackS: number; lastS: number; tone?: [number, number, number] }
const STRIKES: Record<CueKind, Strike> = {
  boot: { filter: 'lowpass', from: 900, to: 160, gain: 0.45, attackS: 0.005, lastS: 0.4, tone: [95, 38, 0.7] },
  flick: { filter: 'bandpass', from: 500, to: 3200, gain: 0.4, attackS: 0.08, lastS: 0.45 },
  wave: { filter: 'lowpass', from: 2400, to: 250, gain: 0.55, attackS: 0.5, lastS: 3.2 },
  impact: { filter: 'lowpass', from: 1600, to: 90, gain: 0.6, attackS: 0.005, lastS: 1.8, tone: [70, 26, 0.8] },
  thunder: { filter: 'lowpass', from: 600, to: 70, gain: 0.7, attackS: 0.06, lastS: 2.6 },
};
/** The most sources of strikes that sound at once (a strike takes one or two): past it a strike is not sounded. */
const STRIKES_MOST = 8;
/** A voice at no level is let go after this long, s (its fade). */
const RELEASE_S = 4;
const RATE_HZ = 24000, NOISE_S = 19;

interface Channel { gain: GainNode; pan: StereoPannerNode; nodes: AudioScheduledSourceNode[]; quiet: number | null }

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private channels = new Map<Voice, Channel>();
  /** Each voice's loop of impacts, made once. */
  private patters = new Map<Voice, AudioBuffer>();
  private strikes = new Set<AudioScheduledSourceNode>();
  private seed = 0x5219;

  /** Whether the context runs (it was started and not stopped). */
  get on(): boolean { return this.ctx !== null; }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Make the context, at `volume` (0..1). Call it from the player's gesture: a browser lets none start otherwise. */
  async start(volume: number): Promise<void> {
    const ctx = new AudioContext(); this.ctx = ctx;
    const master = ctx.createGain(); this.master = master; master.gain.value = volume; master.connect(ctx.destination);
    // One noise, long enough to hide its loop, from which every voice and strike is filtered.
    const buffer = ctx.createBuffer(1, RATE_HZ * NOISE_S, RATE_HZ), samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * this.random() - 1;
    this.noise = buffer;
    await ctx.resume();
    if (ctx.state !== 'running') throw new Error('Audio could not start');
  }

  setVolume(volume: number): void {
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), this.ctx.currentTime, 0.1);
  }

  /** The voices that go on, at the levels and places of `mix`: a voice is made when it first sounds and let go once it
   * has been silent a while. */
  mix(mix: AmbientMix): void {
    const ctx = this.ctx; if (!ctx) return;
    const now = ctx.currentTime;
    for (const name of VOICES) {
      const { level, pan } = mix[name];
      let ch = this.channels.get(name);
      if (!ch) { if (level <= 0) continue; ch = this.channel(name); this.channels.set(name, ch); }
      ch.gain.gain.setTargetAtTime(level * VOICE_BANDS[name][2], now, 1.4);
      ch.pan.pan.setTargetAtTime(pan, now, 1.4);
      if (level > 0) ch.quiet = null;
      else if ((ch.quiet ??= now) + RELEASE_S <= now) { ch.nodes.forEach(n => n.stop()); ch.gain.disconnect(); this.channels.delete(name); }
    }
  }

  private channel(name: Voice): Channel {
    const ctx = this.ctx!, [high, low, , rate] = VOICE_BANDS[name];
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const source = this.looped(this.noise!);
    const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = high; lp.type = 'lowpass'; lp.frequency.value = low;
    const swell = ctx.createGain(); swell.gain.value = 0.65;
    const swells = [[rate, reduced ? 0.1 : name === 'surf' ? 0.46 : 0.22], [rate * 0.43, reduced ? 0.04 : 0.13]].map(([hz, depth]) => {
      const osc = ctx.createOscillator(), amount = ctx.createGain(); osc.frequency.value = hz; amount.gain.value = depth;
      osc.connect(amount).connect(swell.gain); osc.start();
      return osc;
    });
    const gain = ctx.createGain(), pan = ctx.createStereoPanner(); gain.gain.value = 0;
    source.connect(hp).connect(lp).connect(swell).connect(gain).connect(pan).connect(this.master!);
    const nodes: AudioScheduledSourceNode[] = [source, ...swells], patter = PATTERS[name];
    if (patter) {
      const loop = this.patters.get(name) ?? this.patter(patter);
      this.patters.set(name, loop);
      const drops = this.looped(loop);
      drops.connect(swell); drops.start(); nodes.push(drops);
    }
    source.start(0, this.random() * NOISE_S);
    return { gain, pan, nodes, quiet: null };
  }

  private looped(buffer: AudioBuffer): AudioBufferSourceNode {
    const source = this.ctx!.createBufferSource(); source.buffer = buffer; source.loop = true;
    return source;
  }

  /** A quiet irregular train of short impacts (drops, bubbles, a fire's crackle), in one loop: no node for each. */
  private patter(p: Patter): AudioBuffer {
    const b = this.ctx!.createBuffer(1, p.loopS * RATE_HZ, RATE_HZ), data = b.getChannelData(0);
    for (let at = 0; at < data.length; at += Math.ceil(RATE_HZ * (0.002 + this.random() * p.gapS))) {
      const life = p.lifeS * (0.5 + this.random()), pitch = p.pitch * (0.6 + this.random()), gain = p.gain * this.random() ** 2;
      for (let i = 0; i < 5 * life * RATE_HZ && at + i < data.length; i++) {
        const t = i / RATE_HZ, phase = 2 * Math.PI * pitch * t * (1 + 0.06 * t / life);
        const sound = p.hiss * (2 * this.random() - 1) + (1 - p.hiss) * Math.sin(phase);
        data[at + i] += gain * Math.exp(-t / life) * Math.min(1, t * 1800) * sound;
      }
    }
    return b;
  }

  /** The sound of one strike of `kind`, at `level` (0..1) and `pan` (-1..1): its nodes end with it. */
  strike(kind: CueKind, level: number, pan: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.strikes.size >= STRIKES_MOST) return;
    const s = STRIKES[kind], at = ctx.currentTime, end = at + s.lastS;
    const place = ctx.createStereoPanner(); place.pan.value = pan; place.connect(this.master!);
    const shaped = (source: AudioScheduledSourceNode, into: AudioNode, gain: number): void => {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, at); env.gain.linearRampToValueAtTime(gain * level, at + s.attackS); env.gain.exponentialRampToValueAtTime(0.001, end);
      into.connect(env).connect(place);
      this.strikes.add(source);
      source.onended = () => { this.strikes.delete(source); env.disconnect(); place.disconnect(); };
      source.stop(end);
    };
    const noise = this.looped(this.noise!), filter = ctx.createBiquadFilter();
    filter.type = s.filter; filter.frequency.setValueAtTime(s.from, at); filter.frequency.exponentialRampToValueAtTime(s.to, end);
    noise.connect(filter); noise.start(at, this.random() * NOISE_S); shaped(noise, filter, s.gain);
    if (!s.tone) return;
    const [from, to, gain] = s.tone, osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(to, end);
    osc.start(at); shaped(osc, osc, gain);
  }

  /** The strikes still sounding stop now (an undo, a new world, a hidden page). */
  hush(): void { for (const source of this.strikes) source.stop(); this.strikes.clear(); }

  async pause(): Promise<void> { this.hush(); if (this.ctx?.state === 'running') await this.ctx.suspend(); }
  async resume(): Promise<void> { if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') await this.ctx.resume(); }
  async stop(): Promise<void> {
    this.hush();
    const ctx = this.ctx; this.ctx = null; this.master = null; this.noise = null; this.channels.clear(); this.patters.clear();
    if (ctx && ctx.state !== 'closed') await ctx.close();
  }
}

/** The page's sound. */
export const sound = new Sound();
