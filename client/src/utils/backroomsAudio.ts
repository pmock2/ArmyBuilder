/**
 * Procedural WebAudio API soundscape for Backrooms Mode.
 *
 * Features "Hot / Cold" directional horror audio:
 * - Subtle Level 0 fluorescent ballast hum (constant background)
 * - Eerie Guiding Bus (spectral detuned choir pad, breathy formant whispers,
 *   deepening dread drone, and periodic eerie echoing chimes / knocks / sighs)
 *   that comes alive when the player is heading the RIGHT way toward the relic,
 *   and abruptly cuts to dead silence when the player makes a WRONG turn!
 */
export class BackroomsAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private humGain: GainNode | null = null;

  // Guiding ("right way") eerie audio bus
  private guidingGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private droneOsc: OscillatorNode | null = null;
  private choirGain: GainNode | null = null;
  private whisperGain: GainNode | null = null;
  private whisperFilter: BiquadFilterNode | null = null;

  private heartbeatTimer = 0;
  private eerieCueTimer = 1.4;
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
      master.gain.exponentialRampToValueAtTime(0.62, ctx.currentTime + 1.0);
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Classic Backrooms 60Hz + 120Hz + 180Hz fluorescent ballast hum (quiet baseline)
      const humGain = ctx.createGain();
      humGain.gain.value = 0.085;
      const humFilter = ctx.createBiquadFilter();
      humFilter.type = 'lowpass';
      humFilter.frequency.value = 390;
      humGain.connect(humFilter);
      humFilter.connect(master);
      this.humGain = humGain;

      const humFreqs: Array<[number, OscillatorType, number]> = [
        [60, 'sawtooth', 0.42],
        [120, 'triangle', 0.34],
        [180, 'sine', 0.16]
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

      // 2. Guiding Eerie Bus — cuts to silence on wrong turns, swells on the right path!
      const guidingGain = ctx.createGain();
      guidingGain.gain.value = 0.001;
      guidingGain.connect(master);
      this.guidingGain = guidingGain;

      // 2a. Deep ominous sub-bass dread drone
      const droneGain = ctx.createGain();
      droneGain.gain.value = 0.06;
      const droneOsc = ctx.createOscillator();
      droneOsc.type = 'sawtooth';
      droneOsc.frequency.value = 44;
      const droneSub = ctx.createOscillator();
      droneSub.type = 'sine';
      droneSub.frequency.value = 37;
      const droneFilter = ctx.createBiquadFilter();
      droneFilter.type = 'lowpass';
      droneFilter.frequency.value = 125;

      droneOsc.connect(droneFilter);
      droneSub.connect(droneFilter);
      droneFilter.connect(droneGain);
      droneGain.connect(guidingGain);
      droneOsc.start();
      droneSub.start();
      this.droneGain = droneGain;
      this.droneOsc = droneOsc;

      // 2b. Haunting spectral minor-interval choir pad (hollow eerie singing in the dark)
      const choirGain = ctx.createGain();
      choirGain.gain.value = 0.05;
      const choirFilter = ctx.createBiquadFilter();
      choirFilter.type = 'bandpass';
      choirFilter.frequency.value = 480;
      choirFilter.Q.value = 2.6;
      choirFilter.connect(choirGain);
      choirGain.connect(guidingGain);
      this.choirGain = choirGain;

      const choirNotes = [196.0, 233.08, 293.66, 311.13]; // G3, Bb3, D4, Eb4 (eerie minor/b6 cluster)
      for (const freq of choirNotes) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'triangle';
        o.frequency.value = freq;
        o.detune.value = (Math.random() - 0.5) * 18;
        g.gain.value = 0.16;
        o.connect(g);
        g.connect(choirFilter);
        o.start();
      }

      // 2c. Breathy whispering formant static (sweeps like faint distant voices)
      const bufLen = ctx.sampleRate * 3;
      const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < bufLen; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.02) * 0.55;
      }
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      noiseSrc.loop = true;

      const whisperFilter = ctx.createBiquadFilter();
      whisperFilter.type = 'bandpass';
      whisperFilter.frequency.value = 820;
      whisperFilter.Q.value = 5.5;

      const whisperGain = ctx.createGain();
      whisperGain.gain.value = 0.06;

      noiseSrc.connect(whisperFilter);
      whisperFilter.connect(whisperGain);
      whisperGain.connect(guidingGain);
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

  public update(closeness: number, flickerFactor: number, rightWayFactor: number, dt: number): void {
    if (
      !this.ctx ||
      !this.humGain ||
      !this.guidingGain ||
      !this.droneGain ||
      !this.choirGain ||
      !this.whisperGain ||
      !this.whisperFilter ||
      !this.droneOsc
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const onRightPath = Math.max(0, Math.min(1, rightWayFactor));

    // Fluorescent hum dims deeper in the maze AND quiets slightly on wrong turns so the emptiness feels colder
    const humBase = 0.095 * (1 - closeness * 0.62) * (0.45 + 0.55 * flickerFactor);
    const humTarget = Math.max(0.012, humBase * (0.55 + 0.45 * onRightPath));
    this.humGain.gain.setTargetAtTime(humTarget, now, 0.1);

    // Master Guiding Bus: swells strongly when heading right, drops abruptly to dead silence on wrong turns!
    const guideTarget = onRightPath > 0.28 ? Math.pow(onRightPath, 1.15) : 0.0001;
    const guideTimeConst = onRightPath > 0.28 ? 0.28 : 0.14; // fast eerie cut-out when turning wrong!
    this.guidingGain.gain.setTargetAtTime(guideTarget, now, guideTimeConst);

    // Dread drone deepens as you get closer to the relic
    const droneTarget = 0.08 + Math.pow(closeness, 1.35) * 0.3;
    this.droneGain.gain.setTargetAtTime(droneTarget, now, 0.2);
    this.droneOsc.frequency.setTargetAtTime(44 - closeness * 12, now, 0.3);

    // Spectral choir pulses softly & grows eerier closer to the end
    const choirPulse = 0.72 + 0.28 * Math.sin(now * 0.85);
    const choirTarget = (0.065 + closeness * 0.14) * choirPulse;
    this.choirGain.gain.setTargetAtTime(choirTarget, now, 0.22);

    // Whispering static rises and sweeps across voice-like formant bands
    const whisperTarget = 0.075 + Math.pow(closeness, 1.1) * 0.18;
    this.whisperGain.gain.setTargetAtTime(whisperTarget, now, 0.2);
    const sweep = 620 + Math.sin(now * 0.65) * 320 + Math.sin(now * 1.9) * 140 + closeness * 300;
    this.whisperFilter.frequency.setTargetAtTime(sweep, now, 0.16);

    // Periodic eerie directional cues (distant chime, hollow metal knock, breathy sigh) ONLY when going the right way!
    if (onRightPath > 0.42) {
      this.eerieCueTimer -= dt;
      if (this.eerieCueTimer <= 0) {
        this.eerieCueTimer = Math.max(1.65, 3.4 - closeness * 1.45) + Math.random() * 1.2;
        this.playEerieGuideCue(closeness, onRightPath);
      }
    } else {
      // Reset quickly so turning back onto the right path rewards you promptly with an eerie sound
      this.eerieCueTimer = Math.min(this.eerieCueTimer, 0.55);
    }

    // Heartbeat thumps when deep in the maze AND heading toward the relic
    if (closeness > 0.45 && onRightPath > 0.35) {
      const interval = Math.max(0.58, 1.3 - (closeness - 0.45) * 1.25);
      this.heartbeatTimer += dt;
      if (this.heartbeatTimer >= interval) {
        this.heartbeatTimer = 0;
        this.playHeartbeat((0.08 + (closeness - 0.45) * 0.42) * onRightPath);
      }
    }
  }

  /**
   * Plays one of 3 randomized eerie directional cues (distant hollow chime, metallic pipe knock,
   * or creepy descending whisper tone) routed through guidingGain so wrong turns silence it too.
   */
  private playEerieGuideCue(closeness: number, strength: number): void {
    if (!this.ctx || !this.guidingGain) return;
    const now = this.ctx.currentTime;
    const roll = Math.random();
    const vol = (0.14 + closeness * 0.18) * strength;

    if (roll < 0.38) {
      // Distant haunted bell / metallic chime (slightly detuned)
      const freqs = [587.33, 622.25, 466.16, 415.3];
      const base = freqs[Math.floor(Math.random() * freqs.length)];
      for (const mult of [1, 2.012]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * mult, now);
        osc.frequency.exponentialRampToValueAtTime(base * mult * 0.985, now + 1.9);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(mult === 1 ? vol : vol * 0.32, now + 0.04);
        g.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
        osc.connect(g);
        g.connect(this.guidingGain);
        osc.start(now);
        osc.stop(now + 2.15);
      }
    } else if (roll < 0.72) {
      // Distant hollow double-knock down the hallway
      for (const offset of [0, 0.24]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const f = this.ctx.createBiquadFilter();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(165 + Math.random() * 40, now + offset);
        osc.frequency.exponentialRampToValueAtTime(62, now + offset + 0.14);
        f.type = 'bandpass';
        f.frequency.value = 320;
        f.Q.value = 4;
        g.gain.setValueAtTime(0.001, now + offset);
        g.gain.linearRampToValueAtTime(vol * 1.35, now + offset + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.28);
        osc.connect(f);
        f.connect(g);
        g.connect(this.guidingGain);
        osc.start(now + offset);
        osc.stop(now + offset + 0.3);
      }
    } else {
      // Eerie ghostly sigh / pitch-bending groan
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const f = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      const startF = 290 + Math.random() * 80;
      osc.frequency.setValueAtTime(startF, now);
      osc.frequency.exponentialRampToValueAtTime(startF * 0.72, now + 1.5);
      f.type = 'bandpass';
      f.frequency.setValueAtTime(750, now);
      f.frequency.exponentialRampToValueAtTime(340, now + 1.5);
      f.Q.value = 6;
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(vol * 0.85, now + 0.4);
      g.gain.exponentialRampToValueAtTime(0.001, now + 1.6);
      osc.connect(f);
      f.connect(g);
      g.connect(this.guidingGain);
      osc.start(now);
      osc.stop(now + 1.65);
    }
  }

  public playFootstep(closeness: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const startFreq = 95 + Math.random() * 25 - closeness * 18;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.09);

    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.15, now + 0.012);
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
    osc2.frequency.setValueAtTime(227, now);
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
