type SfxName = "tap" | "place" | "drop" | "flip" | "win" | "lose" | "draw" | "match" | "tick" | "reveal" | "react" | "join";

export class ArcadeAudio {
  private ctx: AudioContext | null = null;
  muted = localStorage.getItem("saha:mute") === "1";

  unlock(): void {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  toggle(): boolean {
    this.muted = !this.muted;
    localStorage.setItem("saha:mute", this.muted ? "1" : "0");
    if (!this.muted) this.play("tap");
    return this.muted;
  }

  play(name: SfxName): void {
    if (this.muted) return;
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
