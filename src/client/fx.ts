export function burstConfetti(host: HTMLElement): void {
  const canvas = document.createElement("canvas");
  canvas.className = "fx-canvas";
  const rect = host.getBoundingClientRect();
  canvas.width = Math.max(320, Math.floor(rect.width));
  canvas.height = Math.max(320, Math.floor(rect.height));
  host.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }
  const colors = ["#3dffb0", "#e4c37a", "#8dffc8", "#ffffff", "#1ad48a"];
  const parts = Array.from({ length: 90 }, () => ({
    x: canvas.width / 2,
    y: canvas.height * 0.35,
    vx: (Math.random() - 0.5) * 10,
    vy: Math.random() * -9 - 2,
    size: Math.random() * 6 + 3,
    color: colors[Math.floor(Math.random() * colors.length)]!,
    rot: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 0.3,
    life: 1,
  }));
  let frame = 0;
  const tick = () => {
    frame += 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of parts) {
      p.vy += 0.18;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      p.life -= 0.012;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      ctx.restore();
    }
    if (frame < 90) requestAnimationFrame(tick);
    else canvas.remove();
  };
  requestAnimationFrame(tick);
}

export function burstEmoji(host: HTMLElement, emoji: string, fromYou: boolean): void {
  const node = document.createElement("div");
  node.className = `emoji-burst ${fromYou ? "from-you" : "from-them"}`;
  node.textContent = emoji;
  host.appendChild(node);
  window.setTimeout(() => node.remove(), 1600);
}

export function burstPhrase(host: HTMLElement, text: string, fromYou: boolean): void {
  const node = document.createElement("div");
  node.className = `phrase-burst ${fromYou ? "from-you" : "from-them"}`;
  node.textContent = text;
  host.appendChild(node);
  window.setTimeout(() => node.remove(), 1800);
}
