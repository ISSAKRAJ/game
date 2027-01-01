class TacticalSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private chargeOsc: OscillatorNode | null = null;
  private chargeSubOsc: OscillatorNode | null = null;
  private chargeGain: GainNode | null = null;

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.buildNoiseBuffer(this.ctx, 2.0);
      this.reverbNode = this.buildReverb(this.ctx);
      if (this.reverbNode) {
        const reverbGain = this.ctx.createGain();
        reverbGain.gain.value = 0.22;
        this.reverbNode.connect(reverbGain);
        reverbGain.connect(this.masterGain);
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  setMuted(mute: boolean) {
    this.muted = mute;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, this.ctx.currentTime, 0.02);
    }
  }

  isMuted() {
    return this.muted;
  }

  private buildNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private buildReverb(ctx: AudioContext): ConvolverNode | null {
    try {
      const length = Math.floor(ctx.sampleRate * 0.75);
      const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = impulse.getChannelData(ch);
        for (let i = 0; i < length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 2.6);
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;
      return convolver;
    } catch {
      return null;
    }
  }

  private route(node: AudioNode, sendReverb = false) {
    if (!this.masterGain) return;
    node.connect(this.masterGain);
    if (sendReverb && this.reverbNode) {
      node.connect(this.reverbNode);
    }
  }

  playBlasterShot(heatRatio = 0) {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;

    // 1. Sub-bass kinetic punch
    const punchOsc = this.ctx.createOscillator();
    const punchGain = this.ctx.createGain();
    punchOsc.type = 'triangle';
    punchOsc.frequency.setValueAtTime(165 + heatRatio * 40, t);
    punchOsc.frequency.exponentialRampToValueAtTime(42, t + 0.085);
    punchGain.gain.setValueAtTime(0.45, t);
    punchGain.gain.exponentialRampToValueAtTime(0.001, t + 0.095);
    punchOsc.connect(punchGain);
    this.route(punchGain, true);
    punchOsc.start(t);
    punchOsc.stop(t + 0.1);

    // 2. High-energy railgun transient sweep
    const zapOsc = this.ctx.createOscillator();
    const zapFilter = this.ctx.createBiquadFilter();
    const zapGain = this.ctx.createGain();
    zapOsc.type = 'sawtooth';
    zapOsc.frequency.setValueAtTime(1250 + heatRatio * 550, t);
    zapOsc.frequency.exponentialRampToValueAtTime(180, t + 0.11);
    zapFilter.type = 'bandpass';
    zapFilter.frequency.setValueAtTime(1800, t);
    zapFilter.Q.value = 1.8;
    zapGain.gain.setValueAtTime(0.24, t);
    zapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    zapOsc.connect(zapFilter);
    zapFilter.connect(zapGain);
    this.route(zapGain, true);
    zapOsc.start(t);
    zapOsc.stop(t + 0.125);

    // 3. Crisp supersonic air snap
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const nFilter = this.ctx.createBiquadFilter();
      nFilter.type = 'highpass';
      nFilter.frequency.setValueAtTime(1900, t);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.22, t);
      nGain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      noise.connect(nFilter);
      nFilter.connect(nGain);
      this.route(nGain);
      noise.start(t);
      noise.stop(t + 0.06);
    }
  }

  playWeaponShot(weaponId: 'rail_carbine' | 'pulse_shotgun' | 'vortex_smg' | 'omega_lance' | 'solar_nova', heatRatio = 0) {
    if (weaponId === 'rail_carbine') {
      this.playBlasterShot(heatRatio);
      return;
    }
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;

    if (weaponId === 'pulse_shotgun') {
      // Heavy booming scatterblast
      const sub = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(145, t);
      sub.frequency.exponentialRampToValueAtTime(30, t + 0.22);
      sGain.gain.setValueAtTime(0.62, t);
      sGain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      sub.connect(sGain);
      this.route(sGain, true);
      sub.start(t);
      sub.stop(t + 0.25);

      if (this.noiseBuffer) {
        const n = this.ctx.createBufferSource();
        n.buffer = this.noiseBuffer;
        const f = this.ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(980, t);
        f.Q.value = 0.65;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.45, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.19);
        n.connect(f);
        f.connect(g);
        this.route(g, true);
        n.start(t);
        n.stop(t + 0.2);
      }
      return;
    }

    if (weaponId === 'vortex_smg') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(960 + heatRatio * 480 + (Math.random() - 0.5) * 90, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.055);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(gain);
      this.route(gain);
      osc.start(t);
      osc.stop(t + 0.065);
      return;
    }

    if (weaponId === 'omega_lance') {
      // Piercing sniper rail crack
      const sub = this.ctx.createOscillator();
      const sg = this.ctx.createGain();
      sub.type = 'sawtooth';
      sub.frequency.setValueAtTime(220, t);
      sub.frequency.exponentialRampToValueAtTime(36, t + 0.34);
      sg.gain.setValueAtTime(0.48, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
      sub.connect(sg);
      this.route(sg, true);
      sub.start(t);
      sub.stop(t + 0.38);

      const crack = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      crack.type = 'square';
      crack.frequency.setValueAtTime(2400, t);
      crack.frequency.exponentialRampToValueAtTime(160, t + 0.26);
      cg.gain.setValueAtTime(0.26, t);
      cg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      crack.connect(cg);
      this.route(cg, true);
      crack.start(t);
      crack.stop(t + 0.3);
      return;
    }

    // solar_nova: resonant plasma mortar thump
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(280, t);
    thump.frequency.exponentialRampToValueAtTime(48, t + 0.3);
    tg.gain.setValueAtTime(0.56, t);
    tg.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    thump.connect(tg);
    this.route(tg, true);
    thump.start(t);
    thump.stop(t + 0.34);

    const whoosh = this.ctx.createOscillator();
    const wg = this.ctx.createGain();
    whoosh.type = 'sawtooth';
    whoosh.frequency.setValueAtTime(640, t);
    whoosh.frequency.exponentialRampToValueAtTime(135, t + 0.25);
    wg.gain.setValueAtTime(0.2, t);
    wg.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
    whoosh.connect(wg);
    this.route(wg, true);
    whoosh.start(t);
    whoosh.stop(t + 0.28);
  }

  playWeaponSwitch() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [420, 690].forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.045);
      osc.frequency.exponentialRampToValueAtTime(f * 1.18, t + idx * 0.045 + 0.05);
      g.gain.setValueAtTime(0.14, t + idx * 0.045);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.045 + 0.06);
      osc.connect(g);
      this.route(g);
      osc.start(t + idx * 0.045);
      osc.stop(t + idx * 0.045 + 0.07);
    });
  }

  playOverheatVent() {
    this.unlock();
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.setValueAtTime(2200, t);
    f.frequency.exponentialRampToValueAtTime(900, t + 0.42);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    n.connect(f);
    f.connect(g);
    this.route(g, true);
    n.start(t);
    n.stop(t + 0.46);
  }

  playGachaSpin() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.5);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.52);
    osc.connect(g);
    this.route(g, true);
    osc.start(t);
    osc.stop(t + 0.54);
  }

  playGachaReveal(rarity: 'common' | 'rare' | 'epic' | 'legendary' | 'mythic') {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const chords: Record<typeof rarity, number[]> = {
      common: [392, 494],
      rare: [440, 554, 659],
      epic: [523, 659, 784, 987],
      legendary: [523, 659, 784, 1046, 1318],
      mythic: [587, 740, 880, 1174, 1480, 1760],
    };
    const notes = chords[rarity];
    notes.forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = rarity === 'mythic' || rarity === 'legendary' ? 'triangle' : 'sine';
      const st = t + idx * 0.045;
      osc.frequency.setValueAtTime(f, st);
      g.gain.setValueAtTime(0.18, st);
      g.gain.exponentialRampToValueAtTime(0.001, st + 0.42);
      osc.connect(g);
      this.route(g, true);
      osc.start(st);
      osc.stop(st + 0.44);
    });
  }

  playHitConfirm(isCrit = false) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const freqs = isCrit ? [1520, 2280] : [1180];
    freqs.forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const start = t + idx * 0.04;
      osc.frequency.setValueAtTime(f, start);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, start + 0.06);
      gain.gain.setValueAtTime(isCrit ? 0.25 : 0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.07);
      osc.connect(gain);
      this.route(gain);
      osc.start(start);
      osc.stop(start + 0.075);
    });
  }

  startEnergyCharge() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    this.stopEnergyCharge();
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    sub.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(620, t + 1.2);
    sub.frequency.setValueAtTime(70, t);
    sub.frequency.exponentialRampToValueAtTime(185, t + 1.2);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);
    filter.frequency.exponentialRampToValueAtTime(2400, t + 1.2);

    gain.gain.setValueAtTime(0.01, t);
    gain.gain.linearRampToValueAtTime(0.24, t + 0.2);

    osc.connect(filter);
    sub.connect(filter);
    filter.connect(gain);
    this.route(gain, true);

    osc.start(t);
    sub.start(t);
    this.chargeOsc = osc;
    this.chargeSubOsc = sub;
    this.chargeGain = gain;
  }

  stopEnergyCharge() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      if (this.chargeGain) {
        this.chargeGain.gain.cancelScheduledValues(t);
        this.chargeGain.gain.setTargetAtTime(0.0001, t, 0.03);
      }
      this.chargeOsc?.stop(t + 0.08);
      this.chargeSubOsc?.stop(t + 0.08);
    } catch {
      // already stopped
    }
    this.chargeOsc = null;
    this.chargeSubOsc = null;
    this.chargeGain = null;
  }

  playEnergyLaunch(charge = 0.7) {
    this.stopEnergyCharge();
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(480 + charge * 260, t);
    osc.frequency.exponentialRampToValueAtTime(65, t + 0.36);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, t);
    filter.frequency.exponentialRampToValueAtTime(220, t + 0.36);

    gain.gain.setValueAtTime(0.38, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);

    osc.connect(filter);
    filter.connect(gain);
    this.route(gain, true);
    osc.start(t);
    osc.stop(t + 0.4);
  }

  playExplosion(heavy = false) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const dur = heavy ? 0.68 : 0.4;

    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 110 : 140, t);
    sub.frequency.exponentialRampToValueAtTime(24, t + dur);
    subGain.gain.setValueAtTime(heavy ? 0.58 : 0.38, t);
    subGain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    sub.connect(subGain);
    this.route(subGain, true);
    sub.start(t);
    sub.stop(t + dur + 0.05);

    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(heavy ? 1600 : 1200, t);
      filter.frequency.exponentialRampToValueAtTime(110, t + dur);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(heavy ? 0.42 : 0.28, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      noise.connect(filter);
      filter.connect(gain);
      this.route(gain, true);
      noise.start(t);
      noise.stop(t + dur + 0.05);
    }
  }

  playShieldActivate(on: boolean) {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(on ? 240 : 520, t);
    osc.frequency.exponentialRampToValueAtTime(on ? 680 : 190, t + 0.16);
    gain.gain.setValueAtTime(0.22, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(gain);
    this.route(gain, true);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  playShieldDeflect() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [980, 1470].forEach((f, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * (i === 0 ? 1.35 : 0.65), t + 0.14);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(gain);
      this.route(gain, true);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playDamageTaken() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(55, t + 0.18);
    gain.gain.setValueAtTime(0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    osc.connect(gain);
    this.route(gain);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  playShockwave() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(880, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.55);
    gain.gain.setValueAtTime(0.4, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.58);
    osc.connect(gain);
    this.route(gain, true);
    osc.start(t);
    osc.stop(t + 0.6);
  }

  playIncomingWarning() {
    this.unlock();
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [0, 0.11].forEach((offset) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(920, t + offset);
      gain.gain.setValueAtTime(0.11, t + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.08);
      osc.connect(gain);
      this.route(gain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.09);
    });
  }
}

export const soundEngine = new TacticalSoundEngine();
