/**
 * Procedural WebAudio API soundscape for Backrooms Mode.
 *
 * - Pure Level 0 fluorescent ceiling hum (NO wind/static noise!)
 * - Crisp, tactile damp-carpet footsteps (layered heel thump + soft carpet scuff)
 * - Eerie "Hot / Cold" guiding cues (hollow distant knocks, detuned music-box/bell tones,
 *   ominous low room-resonance & slow heartbeat) that play ONLY when heading the right way
 *   and abruptly drop to cold silence when you make a wrong turn.
 */
export class BackroomsAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humGain: GainNode | null = null;

  // Guiding ("right way") eerie audio bus (no wind/noise!)
  private guidingGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private choirGain: GainNode | null = null;

  // Pre-baked short noise buffer used strictly for crisp carpet footstep scuff transients
  private scuffBuffer: AudioBuffer | null = null;
  private stepParity = 0;

  private heartbeatTimer = 0;
  private eerieCueTimer = 1.2;
  private disposed = false;

  public start(): void {
    if (this.ctx || this.disposed) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.001, ctx.currentTime);
      master.gain.exponentialRampToValueAtTime(0.72, ctx.currentTime + 0.9);
      master.connect(ctx.destination);
      this.masterGain = master;

      // Pre-generate a tiny 70ms noise burst buffer strictly for footstep carpet scuffs
      const scuffLen = Math.floor(ctx.sampleRate * 0.075);
      const scuffBuf = ctx.createBuffer(1, scuffLen, ctx.sampleRate);
      const sData = scuffBuf.getChannelData(0);
      for (let i = 0; i < scuffLen; i++) {
        const env = Math.sin((i / scuffLen) * Math.PI);
        sData[i] = (Math.random() * 2 - 1) * env;
      }
      this.scuffBuffer = scuffBuf;

      // 1. Authentic Level 0 fluorescent ceiling ballast hum (60Hz + 120Hz + 180Hz)
      const humGain = ctx.createGain();
      humGain.gain.value = 0.14;
      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = 360;
      humGain.connect(humFilter);
      humFilter.connect(master);
      this.humGain = humGain;

      const humFreqs: Array<[number, OscillatorType, number]> = [
        [60, 'sawtooth', 0.4],
        [120, 'triangle', 0.36],
        [180, 'sine', 0.15]
      ];
      for (const [freq, type, level] of humFreqs) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.value = level;
        osc.connect(g);
        g.connect(humGain);
        osc.start();
      }

      // 2. Guiding Eerie Bus — active ONLY when heading the right way; abruptly silent on wrong turns
      const guidingGain = ctx.createGain();
      guidingGain.gain.value = 0.001;
      guidingGain.connect(master);
      this.guidingGain = guidingGain;

      // 2a. Deep ominous low room resonance (no hiss/wind — pure low tonal dread)
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.05;
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sine';
      droneOsc.frequency.value = 46;
      const droneSub = ctx.createOscillator();
      droneSub.type = 'triangle';
      droneSub.frequency.value = 38.5;
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 105;

      droneOsc.connect(droneFilter);
      droneSub.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(guidingGain);
      droneOsc.start();
      droneSub.start();
      this.droneGain = droneGain;
      this.droneOsc = droneOsc;

      // 2b. Subtle haunting hollow tone cluster (eerie minor resonance)
      const choirGain = ctx.createGain();
      choirGain.gain.value = 0.04;
      const choirFilter = ctx.createBiquadFilter();
      choirFilter.type = 'lowpass';
      choirFilter.frequency.value = 440;
      choirFilter.connect(choirGain);
      choirGain.connect(guidingGain);
      this.choirGain = choirGain;

      const choirNotes = [196.0, 233.08, 311.13]; // G3, Bb3, Eb4
      for (const freq of choirNotes) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        o.detune.value = (Math.random() - 0.5) * 14;
        g.gain.value = 0.14;
        o.connect(g);
        g.connect(choirFilter);
        o.start();
      }

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore WebAudio failures on restricted devices
    }
  }

  public update(closeness: number, flickerFactor: number, rightWayFactor: number, dt: number): void {
    if (!this.ctx || !this.humGain || !this.guidingGain || !this.droneGain || !this.choirGain || !this.droneOsc) {
      return;
    }

    const now = this.ctx.currentTime;
    const onRightPath = Math.max(0, Math.min(1, rightWayFactor));

    // Fluorescent ceiling hum is strong & steady in the bright 90s start, dims & sputters in the dark
    const humTarget = Math.max(0.015, 0.155 * (1 - closeness * 0.72) * (0.45 + 0.55 * flickerFactor));
    this.humGain.gain.setTargetAtTime(humTarget, now, 0.08);

    // Guiding Eerie Bus: swells when going the right way, drops abruptly to dead silence on wrong turns!
    const guideTarget = onRightPath > 0.3 ? Math.pow(onRightPath, 1.1) : 0.0001;
    const guideTimeConst = onRightPath > 0.3 ? 0.25 : 0.12;
    this.guidingGain.gain.setTargetAtTime(guideTarget, now, guideTimeConst);

    // Low dread resonance swells as you get deeper
    const droneTarget = 0.055 + Math.pow(closeness, 1.3) * 0.26;
    this.droneGain.gain.setTargetAtTime(droneTarget, now, 0.2);
    this.droneOsc.frequency.setTargetAtTime(46 - closeness * 12, now, 0.3);

    // Subtle hollow minor chord pulses gently
    const pulse = 0.68 + 0.32 * Math.sin(now * 0.75);
    this.choirGain.gain.setTargetAtTime((0.045 + closeness * 0.11) * pulse, now, 0.22);

    // Periodic eerie directional cues (distant hollow knocks, eerie music-box bell, creaking wood/metal)
    if (onRightPath > 0.42) {
      this.eerieCueTimer -= dt;
      if (this.eerieCueTimer <= 0) {
        this.eerieCueTimer = Math.max(1.75, 3.5 - closeness * 1.4) + Math.random() * 1.1;
        this.playEerieGuideCue(closeness, onRightPath);
      }
    } else {
      this.eerieCueTimer = Math.min(this.eerieCueTimer, 0.45);
    }

    // Slow, tense heartbeat when close to the goal AND heading the right way
    if (closeness > 0.48 && onRightPath > 0.35) {
      const interval = Math.max(0.56, 1.28 - (closeness - 0.48) * 1.3);
      this.heartbeatTimer += dt;
      if (this.heartbeatTimer >= interval) {
        this.heartbeatTimer = 0;
        this.playHeartbeat((0.09 + (closeness - 0.48) * 0.42) * onRightPath);
      }
    }
  }

  private playEerieGuideCue(closeness: number, strength: number): void {
    if (!this.ctx || !this.guidingGain) return;
    const now = this.ctx.currentTime;
    const roll = Math.random();
    const vol = (0.14 + closeness * 0.18) * strength;

    if (roll < 0.42) {
      // Detuned haunted music-box / distant hollow bell
      const freqs = [523.25, 622.25, 466.16, 415.3, 392.0];
      const base = freqs[Math.floor(Math.random() * freqs.length)];
      for (const mult of [1, 2.015]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * mult, now);
        osc.frequency.exponentialRampToValueAtTime(base * mult * 0.988, now + 2.0);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(mult === 1 ? vol : vol * 0.28, now + 0.025);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.15);
        osc.connect(g);
        g.connect(this.guidingGain);
        osc.start(now);
        osc.stop(now + 2.2);
      }
    } else if (roll < 0.76) {
      // Distant hollow triple/double knock down an empty corridor
      const offsets = Math.random() > 0.45 ? [0, 0.26] : [0, 0.24, 0.52];
      for (const offset of offsets) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const f = this.ctx.createBiquadFilter();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(175 + Math.random() * 35, now + offset);
        osc.frequency.exponentialRampToValueAtTime(58, now + offset + 0.14);
        f.type = 'bandpass';
        f.frequency.value = 340;
        f.Q.value = 4.2;
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(vol * 1.35, now + offset + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.28);
        osc.connect(f);
        f.connect(g);
        g.connect(this.guidingGain);
        osc.start(now + offset);
        osc.stop(now + offset + 0.3);
      }
    } else {
      // Slow eerie structural creak / distant groaning door
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const f = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      const startF = 185 + Math.random() * 55;
      osc.frequency.setValueAtTime(startF, now);
      osc.frequency.exponentialRampToValueAtTime(startF * 0.68, now + 1.35);
      f.type = 'bandpass';
      f.frequency.setValueAtTime(520, now);
      f.frequency.exponentialRampToValueAtTime(240, now + 1.35);
      f.Q.value = 7;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol * 0.72, now + 0.32);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
      osc.connect(f);
      f.connect(g);
      g.connect(this.guidingGain);
      osc.start(now);
      osc.stop(now + 1.5);
    }
  }

  /**
   * Realistic, clearly audible damp-carpet footstep:
   * Layered low heel thump + crisp short bandpass carpet scuff with left/right pitch variation.
   */
  public playFootstep(closeness: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.stepParity = 1 - this.stepParity;
    const sideShift = this.stepParity === 0 ? 1.0 : 0.91;

    // 1. Punchy muffled heel thump on carpeted concrete floor
    const thump = this.ctx.createOscillator();
    const thumpGain = this.ctx.createGain();
    thump.type = 'triangle';
    const startFreq = (128 + Math.random() * 18) * sideShift - closeness * 16;
    thump.frequency.setValueAtTime(Math.max(60, startFreq), now);
    thump.frequency.exponentialRampToValueAtTime(34, now + 0.11);

    thumpGain.gain.setValueAtTime(0.001, now);
    thumpGain.gain.linearRampToValueAtTime(0.36, now + 0.01);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    thump.connect(thumpGain);
    thumpGain.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.15);

    // 2. Crisp short carpet shoe scuff transient (makes steps unmistakably audible on phone speakers!)
    if (this.scuffBuffer) {
      const scuff = this.ctx.createBufferSource();
      scuff.buffer = this.scuffBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (980 + Math.random() * 260) * sideShift;
      bp.Q.value = 1.6;

      const scuffGain = this.ctx.createGain();
      scuffGain.gain.setValueAtTime(0.001, now);
      scuffGain.gain.linearRampToValueAtTime(0.24, now + 0.012);
      scuffGain.gain.exponentialRampToValueAtTime(0.001, now + 0.072);

      scuff.connect(bp);
      bp.connect(scuffGain);
      scuffGain.connect(this.masterGain);
      scuff.start(now);
      scuff.stop(now + 0.075);
    }
  }

  public playWatcherSting(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'triangle';
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.65);
    osc2.frequency.setValueAtTime(228, now);
    osc2.frequency.exponentialRampToValueAtTime(68, now + 0.65);

    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 500;
    f.Q.value = 3;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.26, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.78);

    osc.connect(f);
    osc2.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.8);
    osc2.stop(now + 0.8);
  }

  public playCollectSequence(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (this.humGain) {
      this.humGain.gain.cancelScheduledValues(now);
      this.humGain.gain.setValueAtTime(0.0001, now + 0.05);
    }
    if (this.guidingGain) {
      this.guidingGain.gain.cancelScheduledValues(now);
      this.guidingGain.gain.setTargetAtTime(0.0001, now, 0.12);
    }

    const drop = this.ctx.createOscillator();
    const dropGain = this.ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(140, now);
    drop.frequency.exponentialRampToValueAtTime(24, now + 1.8);
    dropGain.gain.setValueAtTime(0.001, now);
    dropGain.gain.linearRampToValueAtTime(0.55, now + 0.06);
    dropGain.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    drop.connect(dropGain);
    dropGain.connect(this.masterGain);
    drop.start(now);
    drop.stop(now + 2.15);

    const notes = [440, 415.3, 311.1];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, now + idx * 0.18);
      g.gain.setValueAtTime(0.001, now + idx * 0.18);
      g.gain.linearRampToValueAtTime(0.14, now + idx * 0.18 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 1.4);
      o.connect(g);
      g.connect(this.masterGain);
      o.start(now + idx * 0.18);
      o.stop(now + idx * 0.18 + 1.45);
    });
  }

  private playHeartbeat(volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const [offset, peak, freq] of [[0, volume, 54], [0.18, volume * 0.65, 48]] as const) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(peak, now + offset + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.18);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
