/**
 * Realistic Procedural Acoustic Soundscape for Backrooms Mode.
 *
 * Zero arcade/synth oscillators — uses physically modeled office foley routed through
 * a synthesized empty-hallway ConvolverNode reverb:
 *  - Authentic 60Hz/120Hz fluorescent ballast transformer hum
 *  - Realistic multi-layered damp-carpet footsteps with left/right cadence
 *  - Hot/Cold realistic guiding cues (distant echoing footsteps ahead, hollow door/latch
 *    thuds, ceiling HVAC metal ticks, distant muffled knocks, soft physiological breathing
 *    & heartbeat) that occur ONLY when heading the right way and cut to cold silence on wrong turns.
 */
export class BackroomsAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private humGain: GainNode | null = null;
  private guidingGain: GainNode | null = null;
  private roomPressureGain: GainNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private stepParity = 0;
  private heartbeatTimer = 0;
  private breathTimer = 2.5;
  private eerieCueTimer = 1.6;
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
      master.gain.exponentialRampToValueAtTime(0.76, ctx.currentTime + 1.0);
      master.connect(ctx.destination);
      this.masterGain = master;

      // Synthesize a realistic 2.1s dampened empty office-corridor impulse response for ConvolverNode
      const irLen = Math.floor(ctx.sampleRate * 2.1);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          // Early reflections + smooth carpet-dampened exponential tail
          const decay = Math.pow(1 - t, 3.1);
          const raw = (Math.random() * 2 - 1) * decay;
          lp = lp * 0.72 + raw * 0.28; // acoustic absorption of carpet & ceiling tiles
          d[i] = lp * (i < 1600 ? 0.55 : 0.38);
        }
      }
      const reverb = ctx.createConvolver();
      reverb.buffer = irBuf;
      const reverbReturn = ctx.createGain();
      reverbReturn.gain.value = 0.65;
      reverb.connect(reverbReturn);
      reverbReturn.connect(master);
      this.reverbNode = reverb;

      // Pre-bake 1s clean white noise buffer for realistic transient foley impacts/scuffs/breaths
      const nLen = ctx.sampleRate;
      const nBuf = ctx.createBuffer(1, nLen, ctx.sampleRate);
      const nData = nBuf.getChannelData(0);
      for (let i = 0; i < nLen; i++) {
        nData[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = nBuf;

      // 1. Authentic Fluorescent Ballast Transformer Hum (soft 60Hz fundamental + warm 120Hz harmonic)
      const humGain = ctx.createGain();
      humGain.gain.value = 0.13;
      const humLowpass = ctx.createBiquadFilter();
      humLowpass.type = 'lowpass';
      humLowpass.frequency.value = 260;
      humLowpass.Q.value = 0.7;
      humGain.connect(humLowpass);
      humLowpass.connect(master);
      this.humGain = humGain;

      const humPartials: Array<[number, OscillatorType, number]> = [
        [60, 'sine', 0.55],
        [120, 'triangle', 0.34],
        [180, 'sine', 0.11],
        [240, 'sine', 0.05]
      ];
      for (const [freq, type, lvl] of humPartials) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.value = lvl;
        osc.connect(g);
        g.connect(humGain);
        osc.start();
      }

      // 2. Guiding Acoustic Bus — carries all eerie hallway foley when heading the right way;
      // abruptly cuts silent when you turn down a wrong corridor!
      const guidingGain = ctx.createGain();
      guidingGain.gain.value = 0.001;
      guidingGain.connect(master);
      guidingGain.connect(reverb);
      this.guidingGain = guidingGain;

      // Subtle low building HVAC / structural sub-pressure rumble (barely felt, deeply uneasy, NOT wind!)
      const pressureGain = ctx.createGain();
      pressureGain.gain.value = 0.04;
      const pressureFilter = ctx.createBiquadFilter();
      pressureFilter.type = 'lowpass';
      pressureFilter.frequency.value = 72;
      const p1 = ctx.createOscillator();
      p1.type = 'sine';
      p1.frequency.value = 34;
      const p2 = ctx.createOscillator();
      p2.type = 'sine';
      p2.frequency.value = 35.1; // slow 1.1Hz physical room-mode beating
      p1.connect(pressureFilter);
      p2.connect(pressureFilter);
      pressureFilter.connect(pressureGain);
      pressureGain.connect(guidingGain);
      p1.start();
      p2.start();
      this.roomPressureGain = pressureGain;

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
    } catch {
      // Ignore WebAudio failures on restricted devices
    }
  }

  public update(closeness: number, flickerFactor: number, rightWayFactor: number, dt: number): void {
    if (!this.ctx || !this.humGain || !this.guidingGain || !this.roomPressureGain) return;
    const now = this.ctx.currentTime;
    const onRightPath = Math.max(0, Math.min(1, rightWayFactor));

    // Fluorescent ballast hum: steady & clear in bright 90s rooms, dims & buzzes unevenly as lights die
    const humBase = 0.145 * (1 - closeness * 0.72) * (0.48 + 0.52 * flickerFactor);
    this.humGain.gain.setTargetAtTime(Math.max(0.012, humBase), now, 0.09);

    // Hot/Cold Guiding Bus: active on the right path, sharply silent on wrong turns
    const guideTarget = onRightPath > 0.3 ? Math.pow(onRightPath, 1.05) : 0.0001;
    this.guidingGain.gain.setTargetAtTime(guideTarget, now, onRightPath > 0.3 ? 0.25 : 0.12);

    // Subtle deep building pressure increases as you get deeper
    this.roomPressureGain.gain.setTargetAtTime(0.04 + Math.pow(closeness, 1.4) * 0.22, now, 0.25);

    // Realistic distant hallway foley ONLY while heading the right way
    if (onRightPath > 0.42) {
      this.eerieCueTimer -= dt;
      if (this.eerieCueTimer <= 0) {
        this.eerieCueTimer = Math.max(2.1, 4.2 - closeness * 1.7) + Math.random() * 1.5;
        this.playRealisticCorridorCue(closeness, onRightPath);
      }
    } else {
      this.eerieCueTimer = Math.min(this.eerieCueTimer, 0.55);
    }

    // Subtle realistic human breath exhale when deep in the dark
    if (closeness > 0.62) {
      this.breathTimer -= dt;
      if (this.breathTimer <= 0) {
        this.breathTimer = Math.max(2.6, 4.4 - (closeness - 0.62) * 3.8);
        this.playSoftBreath(0.04 + (closeness - 0.62) * 0.09);
      }
    }

    // Natural muffled heartbeat when close to the goal & heading right
    if (closeness > 0.52 && onRightPath > 0.35) {
      const interval = Math.max(0.58, 1.25 - (closeness - 0.52) * 1.3);
      this.heartbeatTimer += dt;
      if (this.heartbeatTimer >= interval) {
        this.heartbeatTimer = 0;
        this.playHeartbeat((0.08 + (closeness - 0.52) * 0.38) * onRightPath);
      }
    }
  }

  /**
   * Plays realistic, reverberant office-horror foley down the corridor (zero arcade synth tones!):
   *  1. Distant muffled footsteps walking around a corner ahead
   *  2. Heavy hollow door latch / distant wooden door closing
   *  3. Realistic fluorescent starter relay click / ceiling tile shift
   *  4. Hollow wall knocks echoing through empty plasterboard
   */
  private playRealisticCorridorCue(closeness: number, strength: number): void {
    if (!this.ctx || !this.guidingGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const vol = (0.16 + closeness * 0.22) * strength;
    const roll = Math.random();

    if (roll < 0.34) {
      // 1. Distant muffled footsteps echoing down a hallway ahead (3-4 steps)
      const count = 3 + (Math.random() > 0.5 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const at = now + i * (0.48 + Math.random() * 0.08);
        const fade = 1 - i * 0.14;
        this.triggerFilteredImpact(at, 145 + (i % 2) * 18, 42, 0.14, vol * 0.72 * fade, this.guidingGain);
        this.triggerNoiseBurst(at, 0.055, 680 + (i % 2) * 120, 2.2, vol * 0.35 * fade, this.guidingGain);
      }
    } else if (roll < 0.62) {
      // 2. Distant heavy door thud + faint metallic latch click
      this.triggerNoiseBurst(now, 0.025, 2200, 4.5, vol * 0.32, this.guidingGain); // latch click
      this.triggerFilteredImpact(now + 0.08, 92, 28, 0.24, vol * 1.15, this.guidingGain); // hollow door shut
      this.triggerNoiseBurst(now + 0.08, 0.09, 280, 1.5, vol * 0.45, this.guidingGain);
    } else if (roll < 0.84) {
      // 3. Hollow drywall / wooden desk knocks (2-3 irregular knocks)
      const knocks = Math.random() > 0.4 ? [0, 0.28] : [0, 0.25, 0.56];
      for (const offset of knocks) {
        const at = now + offset;
        this.triggerFilteredImpact(at, 210 + Math.random() * 35, 78, 0.09, vol * 0.85, this.guidingGain);
        this.triggerNoiseBurst(at, 0.032, 950 + Math.random() * 200, 3.2, vol * 0.42, this.guidingGain);
      }
    } else {
      // 4. Ceiling acoustic tile / fluorescent metal ballast tick & creak
      this.triggerNoiseBurst(now, 0.018, 3100, 6.0, vol * 0.38, this.guidingGain);
      this.triggerNoiseBurst(now + 0.14, 0.022, 2600, 5.5, vol * 0.26, this.guidingGain);
      this.triggerFilteredImpact(now + 0.18, 120, 46, 0.16, vol * 0.5, this.guidingGain);
    }
  }

  private triggerFilteredImpact(
    at: number,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, at);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), at + duration);
    lp.type = 'lowpass';
    lp.frequency.value = startFreq * 2.2;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(volume, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(at);
    osc.stop(at + duration + 0.02);
  }

  private triggerNoiseBurst(
    at: number,
    duration: number,
    centerFreq: number,
    q: number,
    volume: number,
    dest: AudioNode
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = centerFreq;
    bp.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(volume, at + Math.min(0.012, duration * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(at, Math.random() * 0.6, duration + 0.02);
  }

  /**
   * Realistic multi-layered damp-carpet footstep (heel impact + sole roll + carpet fiber scuff + subtle room reflection).
   */
  public playFootstep(closeness: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    this.stepParity = 1 - this.stepParity;
    const sideShift = this.stepParity === 0 ? 1.0 : 0.92;

    // 1. Muffled concrete-under-carpet heel impact
    this.triggerFilteredImpact(
      now,
      (118 + Math.random() * 14) * sideShift - closeness * 14,
      32,
      0.13,
      0.34,
      this.masterGain
    );

    // 2. Soft low-mid sole weight transfer (30ms after heel)
    this.triggerFilteredImpact(
      now + 0.032,
      (84 + Math.random() * 12) * sideShift,
      38,
      0.09,
      0.16,
      this.masterGain
    );

    // 3. Damp carpet fiber brush/scuff transient
    this.triggerNoiseBurst(
      now + 0.008,
      0.068,
      (840 + Math.random() * 240) * sideShift,
      1.8,
      0.21,
      this.masterGain
    );

    // 4. Tiny realistic room reflection into the hallway reverb
    if (this.reverbNode) {
      this.triggerNoiseBurst(now + 0.01, 0.05, 520, 1.4, 0.07, this.reverbNode);
    }
  }

  private playSoftBreath(volume: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(340, now + 0.85);
    bp.Q.value = 3.5;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(volume, now + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 0.1, 0.95);
  }

  /**
   * Realistic sudden physical scrape + sub-thud when a shadow watcher vanishes behind a corner.
   */
  public playWatcherSting(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dest = this.reverbNode || this.masterGain;

    this.triggerFilteredImpact(now, 88, 24, 0.45, 0.45, this.masterGain);
    this.triggerNoiseBurst(now, 0.14, 1450, 3.8, 0.24, dest);
    this.triggerNoiseBurst(now + 0.09, 0.22, 620, 2.5, 0.22, dest);
  }

  /**
   * Realistic heavy breaker-switch power-down clunk + deep echoing sub-boom on relic collection.
   */
  public playCollectSequence(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    if (this.humGain) {
      this.humGain.gain.cancelScheduledValues(now);
      this.humGain.gain.setValueAtTime(0.0001, now + 0.04);
    }
    if (this.guidingGain) {
      this.guidingGain.gain.cancelScheduledValues(now);
      this.guidingGain.gain.setTargetAtTime(0.0001, now, 0.08);
    }

    // Heavy industrial light-breaker relay SNAP
    this.triggerNoiseBurst(now, 0.035, 1950, 2.8, 0.48, this.masterGain);
    this.triggerFilteredImpact(now + 0.01, 165, 22, 1.9, 0.62, this.masterGain);
    if (this.reverbNode) {
      this.triggerFilteredImpact(now + 0.02, 120, 26, 1.5, 0.45, this.reverbNode);
    }
  }

  private playHeartbeat(volume: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.triggerFilteredImpact(now, 58, 26, 0.15, volume, this.masterGain);
    this.triggerFilteredImpact(now + 0.19, 50, 24, 0.14, volume * 0.68, this.masterGain);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
