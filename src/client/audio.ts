type SfxName = "tap" | "place" | "drop" | "flip" | "win" | "lose" | "draw" | "match" | "tick" | "reveal" | "react" | "join";

const MELODY = [392, 440, 523, 494, 440, 392, 349, 392, 440, 523, 587, 523, 494, 440, 392, 330];

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicGain: GainNode | null = null;
  sfxMuted = localStorage.getItem("saha:sfx") === "1" || localStorage.getItem("saha:mute") === "1";
  musicMuted = localStorage.getItem("saha:music") === "1";
  private started = false;

  get muted(): boolean {
    return this.sfxMuted;
  }

  unlock(): void {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    if (!this.started) {
      this.started = true;
      this.startMusic();
    }
  }

  toggle(): boolean {
    return this.toggleSfx();
  }

  toggleSfx(): boolean {
    this.sfxMuted = !this.sfxMuted;
    localStorage.setItem("saha:sfx", this.sfxMuted ? "1" : "0");
    localStorage.setItem("saha:mute", this.sfxMuted ? "1" : "0");
    if (!this.sfxMuted) this.play("tap");
    return this.sfxMuted;
  }

  toggleMusic(): boolean {
    this.musicMuted = !this.musicMuted;
    localStorage.setItem("saha:music", this.musicMuted ? "1" : "0");
    if (this.musicMuted) this.stopMusic();
    else this.startMusic();
    return this.musicMuted;
  }

  play(name: SfxName): void {
    if (this.sfxMuted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (name === "tap") this.tone(now, 520, 0.05, "triangle", 0.04);
    if (name === "place") this.tone(now, 640, 0.08, "square", 0.05);
    if (name === "drop") {
      this.tone(now, 280, 0.16, "sine", 0.06);
      this.tone(now + 0.08, 180, 0.12, "sine", 0.05);
    }
    if (name === "flip") this.tone(now, 740, 0.07, "triangle", 0.04);
    if (name === "tick") this.tone(now, 880, 0.04, "square", 0.03);
    if (name === "join") {
      this.tone(now, 420, 0.08, "sine", 0.05);
      this.tone(now + 0.08, 630, 0.1, "sine", 0.05);
    }
    if (name === "match") {
      this.tone(now, 523, 0.08, "triangle", 0.05);
      this.tone(now + 0.07, 659, 0.08, "triangle", 0.05);
      this.tone(now + 0.14, 784, 0.12, "triangle", 0.05);
    }
    if (name === "reveal") {
      this.tone(now, 300, 0.12, "sawtooth", 0.03);
      this.tone(now + 0.1, 500, 0.14, "triangle", 0.05);
    }
    if (name === "react") this.tone(now, 760, 0.09, "sine", 0.05);
    if (name === "win") {
      [523, 659, 784, 1046].forEach((freq, i) => this.tone(now + i * 0.09, freq, 0.16, "triangle", 0.06));
    }
    if (name === "lose") {
      [392, 330, 262].forEach((freq, i) => this.tone(now + i * 0.12, freq, 0.18, "sine", 0.05));
    }
    if (name === "draw") {
      this.tone(now, 440, 0.12, "triangle", 0.05);
      this.tone(now + 0.12, 440, 0.16, "triangle", 0.04);
    }
  }

  private startMusic(): void {
    if (this.musicMuted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    if (!this.musicGain) {
      this.musicGain = ctx.createGain();
      this.musicGain.gain.value = 0.035;
      this.musicGain.connect(ctx.destination);
    }
    if (this.musicTimer) return;
    const tick = () => {
      if (this.musicMuted || !this.ctx || !this.musicGain) return;
      const now = this.ctx.currentTime;
      const freq = MELODY[this.musicStep % MELODY.length]!;
      this.musicStep += 1;
      this.pad(now, freq, 0.42, 0.05);
      this.pad(now, freq / 2, 0.5, 0.03);
      if (this.musicStep % 4 === 0) this.pad(now, freq * 1.5, 0.18, 0.02);
    };
    tick();
    this.musicTimer = window.setInterval(tick, 420);
  }

  private stopMusic(): void {
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  private pad(start: number, freq: number, dur: number, gainValue: number): void {
    const ctx = this.ctx;
    const dest = this.musicGain;
    if (!ctx || !dest) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  private tone(start: number, freq: number, dur: number, type: OscillatorType, gainValue: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }
}
