// Small, locally synthesized soundscape. No assets or audio context exist until the listener opts in.
import { VOICES, type AmbientMix, type Voice } from './ambient-fields';
const VOICE_BANDS: Record<Voice, [number, number, number, number]> = {
  surf: [130, 1200, 0.22, 0.095], river: [320, 2600, 0.15, 0.31], canopy: [850, 5500, 0.09, 0.16],
  meadow: [1700, 7200, 0.062, 0.23], wind: [75, 900, 0.18, 0.07], sand: [900, 4200, 0.09, 0.12], rain: [900, 8000, 0.13, 0.21],
};
// A quiet irregular impact train over the filtered wash. The short high patter of drops
// differs from lower, longer bubbles. Rendering a single mono loop avoids per-drop nodes.
function soundImpacts(ctx: AudioContext, rain: boolean, random: () => number): AudioBufferSourceNode {
  const rate = 24000, duration = rain ? 13 : 17;
  const b = ctx.createBuffer(1, duration * rate, rate), data = b.getChannelData(0);
  for (let at = 0; at < data.length; at += Math.ceil(rate * (0.002 + random() * (rain ? 0.036 : 0.11)))) {
    const life = (rain ? 0.004 : 0.013) * (0.5 + random());
    const pitch = (rain ? 2400 : 700) * (0.6 + random());
    const gain = (rain ? 0.49 : 0.37) * random() ** 2;
    for (let i = 0; i < 5 * life * rate && at + i < data.length; i++) {
      const t = i / rate, phase = 2 * Math.PI * pitch * t * (1 + 0.06 * t / life);
      const sound = rain ? 0.76 * (2 * random() - 1) + 0.24 * Math.sin(phase) : Math.sin(phase);
      data[at + i] += gain * Math.exp(-t / life) * Math.min(1, t * 1800) * sound;
    }
  }
  const voice = ctx.createBufferSource();
  voice.buffer = b; voice.loop = true;
  return voice;
}

interface Channel { gain: GainNode; pan: StereoPannerNode }
export class AmbientSound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private channels = new Map<Voice, Channel>();
  async start(): Promise<void> {
    const ctx = new AudioContext(); this.ctx = ctx;
    const master = ctx.createGain(); this.master = master; master.gain.value = 0; master.connect(ctx.destination);
    // Independent offsets and filters share a long deterministic noise buffer, avoiding network and large assets.
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const buffer = ctx.createBuffer(1, 24000 * 19, 24000), samples = buffer.getChannelData(0);
    let seed = 0x5219;
    const random = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < samples.length; i++) samples[i] = 2 * random() - 1;
    VOICES.forEach((name, i) => {
      const [high, low, , rate] = VOICE_BANDS[name], source = ctx.createBufferSource(); source.buffer = buffer; source.loop = true;
      const hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = high; lp.type = 'lowpass'; lp.frequency.value = low;
      const swell = ctx.createGain(); swell.gain.value = 0.65;
      const lfo = ctx.createOscillator(), modulation = ctx.createGain(); lfo.frequency.value = rate; modulation.gain.value = reduced ? 0.1 : name === 'surf' ? 0.46 : 0.22;
      lfo.connect(modulation).connect(swell.gain); lfo.start();
      const drift = ctx.createOscillator(), driftGain = ctx.createGain(); drift.frequency.value = rate * 0.43; driftGain.gain.value = reduced ? 0.04 : 0.13;
      drift.connect(driftGain).connect(swell.gain); drift.start();
      const gain = ctx.createGain(), pan = ctx.createStereoPanner(); gain.gain.value = 0;
      source.connect(hp).connect(lp).connect(swell).connect(gain).connect(pan).connect(master);
      if (name === 'rain' || name === 'river') {
        const drops = soundImpacts(ctx, name === 'rain', random);
        drops.connect(swell); drops.start();
      }
      source.start(0, i * 2.3);
      this.channels.set(name, { gain, pan });
    });
    await ctx.resume();
    if (ctx.state !== 'running') throw new Error('Audio could not start');
  }
  set(mix: AmbientMix, volume: number): void {
    const ctx = this.ctx; if (!ctx || !this.master) return;
    const now = ctx.currentTime;
    this.master.gain.setTargetAtTime(Math.max(0, Math.min(1, volume)), now, 0.3);
    for (const name of VOICES) { const ch = this.channels.get(name); if (!ch) continue;
      ch.gain.gain.setTargetAtTime(mix[name].level * VOICE_BANDS[name][2], now, 1.4);
      ch.pan.pan.setTargetAtTime(mix[name].pan, now, 1.4);
    }
  }
  async pause(): Promise<void> { if (this.ctx?.state === 'running') await this.ctx.suspend(); }
  async resume(): Promise<void> { if (this.ctx?.state === 'suspended') await this.ctx.resume(); }
  async stop(): Promise<void> { const ctx = this.ctx; this.ctx = null; this.master = null; this.channels.clear(); if (ctx && ctx.state !== 'closed') await ctx.close(); }
}
