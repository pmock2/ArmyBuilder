/**
 * Procedural WebAudio API soundscape for Backrooms Mode.
 * Zero external audio files — generates authentic Level 0 fluorescent hum,
 * ominous sub-bass dread drone, static whispers, damp-carpet footsteps,
 * watcher stings, and the relic collection sequence.
 */
export class BackroomsAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private whisperGain: GainNode | null = null;
  private whisperFilter: BiquadFilterNode | null = null;
  private heartbeatTimer = 0;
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
      master.gain.exponentialRampToValueAtTime(0.55, ctx.currentTime + 1.2);
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Classic Backrooms 60Hz + 120Hz + 180Hz fluorescent ballast hum
      const humGain = ctx.createGain();
      humGain.gain.value = 0.14;
      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = 420;
      humGain.connect(humFilter);
      humFilter.connect(master);
      this.humGain = humGain;

      const humFreqs: Array<[number, OscillatorType, number]> = [
        [60, 'sawtooth', 0.45],
        [120, 'triangle', 0.35],
        [180, 'sine', 0.18]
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

      // 2. Deep eerie sub-bass dread drone (swells as player gets closer to goal)
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.001;
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sawtooth';
      droneOsc.frequency.value = 42;
      const droneSub = ctx.createOscillator();
      droneSub.type = 'sine';
      droneSub.frequency.value = 36.5;
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 115;

      droneOsc.connect(droneFilter);
      droneSub.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(master);
      droneOsc.start();
      droneSub.start();
      this.droneGain = droneGain;
      this.droneOsc = droneOsc;

      // 3. Eerie filtered noise / whispering static in deep corridors
      const bufLen = ctx.sampleRate * 3;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.02) * 0.5;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const whisperFilter = ctx.createBiquadFilter();
      whisperFilter.type = 'bandpass';
      whisperFilter.frequency.value = 720;
      whisperFilter.Q.value = 4.5;

      const whisperGain = ctx.createGain();
      whisperGain.gain.value = 0.008;

      noiseSrc.connect(whisperFilter);
      whisperFilter.connect(whisperGain);
      whisperGain.connect(master);
      noiseSrc.start();
      this.whisperGain = whisperGain;
      this.whisperFilter = whisperFilter;

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore WebAudio failures on restricted devices
    }
  }

  public update(closeness: number, flickerFactor: number, dt: number): void {
    if (!this.ctx || !this.humGain || !this.droneGain || !this.whisperGain || !this.whisperFilter || !this.droneOsc) return;
    const now = this.ctx.currentTime;

    // Fluorescent buzz dims & sputters as the lights die deeper in the maze
    const humTarget = Math.max(0.015, (0.14 * (1 - closeness * 0.65)) * (0.45 + 0.55 * flickerFactor));
    this.humGain.gain.setTargetAtTime(humTarget, now, 0.08);

    // Dread drone swells and drops in pitch near the goal
    const droneTarget = 0.01 + Math.pow(closeness, 1.6) * 0.28;
    this.droneGain.gain.setTargetAtTime(droneTarget, now, 0.2);
    this.droneOsc.frequency.setTargetAtTime(42 - closeness * 11, now, 0.3);

    // Whispering air/static rises and sweeps eerily
    const whisperTarget = 0.008 + Math.pow(closeness, 1.4) * 0.14;
    this.whisperGain.gain.setTargetAtTime(whisperTarget, now, 0.25);
    const sweep = 520 + Math.sin(now * 0.45) * 260 + closeness * 380;
    this.whisperFilter.frequency.setTargetAtTime(sweep, now, 0.2);

    // Subtle slow heartbeat when deep in the maze
    if (closeness > 0.55) {
      const interval = Math.max(0.62, 1.35 - (closeness - 0.55) * 1.4);
      this.heartbeatTimer += dt;
      if (this.heartbeatTimer >= interval) {
        this.heartbeatTimer = 0;
        this.playHeartbeat(0.08 + (closeness - 0.55) * 0.45);
      }
    }
  }

  public playFootstep(closeness: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Damp carpet thud: short low-passed noise burst + subtle low thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const startFreq = 95 + Math.random() * 25 - closeness * 18;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.09);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.16, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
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
    osc.frequency.exponentialRampToValueAtTime(78, now + 0.65);
    osc2.frequency.setValueAtTime(227, now); // dissonant minor 2nd beating
    osc2.frequency.exponentialRampToValueAtTime(73, now + 0.65);

    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 540;
    f.Q.value = 3;

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.24, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.75);

    osc.connect(f);
    osc2.connect(f);
    f.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.78);
    osc2.stop(now + 0.78);
  }

  public playCollectSequence(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    // Kill fluorescent hum abruptly
    if (this.humGain) {
      this.humGain.gain.cancelScheduledValues(now);
      this.humGain.gain.setValueAtTime(0.0001, now + 0.05);
    }

    // Deep cinematic sub-drop + eerie hollow chime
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
