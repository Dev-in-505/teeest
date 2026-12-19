import type { PublicWish } from "../shared/wishes";
import { hasLuxuryPerk } from "../shared/bio-link";
import { textLooksRtl, wrapCanvasText } from "../shared/canvas-text";
import { t, type Lang } from "./i18n";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;
const PAPER = "#FAF7F2";
const INK = "#0F4C5C";
const GOLD = "#B8893A";
const MUTED = "#556770";
const BODY = "#17262D";

export type ShareCardResult = "shared" | "downloaded" | "cancelled" | "failed";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawDotGrid(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "rgba(15, 76, 92, 0.08)";
  for (let y = 20; y < CARD_HEIGHT; y += 22) {
    for (let x = 20; x < CARD_WIDTH; x += 22) {
      ctx.beginPath();
      ctx.arc(x, y, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBotanical(ctx: CanvasRenderingContext2D, x: number, y: number, flip = false): void {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.scale(-1, 1);
  ctx.strokeStyle = "#5D7A4A";
  ctx.fillStyle = "#6F8B57";
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, 46);
  ctx.quadraticCurveTo(10, 18, 18, -8);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(28, -2, 16, 8, -0.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#7D9862";
  ctx.beginPath();
  ctx.ellipse(4, 16, 15, 7, 0.8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#5D7A4A";
  ctx.beginPath();
  ctx.ellipse(22, 28, 14, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawWaxSeal(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number): void {
  const glow = ctx.createRadialGradient(cx - radius * 0.32, cy - radius * 0.36, radius * 0.08, cx, cy, radius);
  glow.addColorStop(0, "#F3D79A");
  glow.addColorStop(0.42, GOLD);
  glow.addColorStop(1, "#0F4C5C");
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = glow;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = "#C9A15A";
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 10, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(248, 237, 210, 0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#F8EDD2";
  ctx.font = "700 54px 'Aref Ruqaa', Amiri, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("م", cx, cy + 4);
  ctx.textBaseline = "alphabetic";
}

function drawVerifiedBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  ctx.beginPath();
  ctx.arc(cx, cy, 28, 0, Math.PI * 2);
  ctx.fillStyle = GOLD;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#F3D79A";
  ctx.stroke();
  ctx.strokeStyle = "#F8EDD2";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(cx - 11, cy + 1);
  ctx.lineTo(cx - 3, cy + 10);
  ctx.lineTo(cx + 13, cy - 9);
  ctx.stroke();
}

function drawFrames(ctx: CanvasRenderingContext2D, luxury: boolean): void {
  if (luxury) {
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 10;
    ctx.strokeRect(42, 42, CARD_WIDTH - 84, CARD_HEIGHT - 84);
    ctx.lineWidth = 3;
    ctx.strokeRect(62, 62, CARD_WIDTH - 124, CARD_HEIGHT - 124);
    ctx.strokeStyle = "rgba(15, 76, 92, 0.16)";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(78, 78, CARD_WIDTH - 156, CARD_HEIGHT - 156);
    return;
  }
  ctx.strokeStyle = "rgba(184, 137, 58, 0.55)";
  ctx.lineWidth = 3;
  ctx.strokeRect(56, 56, CARD_WIDTH - 112, CARD_HEIGHT - 112);
  ctx.strokeStyle = "rgba(15, 76, 92, 0.12)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(74, 74, CARD_WIDTH - 148, CARD_HEIGHT - 148);
}

function recipientLine(wish: PublicWish, lang: Lang): string {
  const copy = t(lang);
  if (wish.recipientName) return `${copy.toLabel}: ${wish.recipientName}`;
  if (wish.recipientHandle) return `${copy.toLabel}: @${wish.recipientHandle}`;
  return "";
}

export async function renderWishCardBlob(wish: PublicWish, lang: Lang, author: string): Promise<Blob | null> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const copy = t(lang);
  const luxury = hasLuxuryPerk(wish);
  const rtl = lang === "ar" || textLooksRtl(wish.text);
  ctx.direction = rtl ? "rtl" : "ltr";

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  drawDotGrid(ctx);

  ctx.fillStyle = "rgba(255, 253, 248, 0.78)";
  roundRect(ctx, 88, 88, CARD_WIDTH - 176, CARD_HEIGHT - 176, 28);
  ctx.fill();

  drawFrames(ctx, luxury);
  drawBotanical(ctx, 118, CARD_HEIGHT - 168);
  drawBotanical(ctx, CARD_WIDTH - 118, CARD_HEIGHT - 168, true);

  ctx.fillStyle = MUTED;
  ctx.font = rtl ? "600 26px 'IBM Plex Sans Arabic', sans-serif" : "600 24px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(copy.homeKicker, CARD_WIDTH / 2, 158);

  ctx.fillStyle = INK;
  ctx.font = "700 78px 'Aref Ruqaa', Amiri, serif";
  ctx.fillText(copy.brand, CARD_WIDTH / 2, 268);

  ctx.strokeStyle = "rgba(184, 137, 58, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(340, 304);
  ctx.lineTo(740, 304);
  ctx.stroke();

  const toLine = recipientLine(wish, lang);
  if (toLine) {
    ctx.fillStyle = INK;
    ctx.font = rtl ? "600 30px 'IBM Plex Sans Arabic', sans-serif" : "600 28px Outfit, sans-serif";
    ctx.fillText(toLine, CARD_WIDTH / 2, 356);
  }

  const bodyTop = toLine ? 412 : 384;
  const bodyBottom = 980;
  let fontSize = 46;
  let lineHeight = 78;
  let lines: string[] = [];
  for (; fontSize >= 30; fontSize -= 2) {
    lineHeight = Math.round(fontSize * 1.7);
    ctx.font = rtl ? `700 ${fontSize}px Amiri, 'Noto Naskh Arabic', serif` : `700 ${fontSize}px Outfit, sans-serif`;
    const maxLines = Math.max(4, Math.floor((bodyBottom - bodyTop) / lineHeight));
    lines = wrapCanvasText(wish.text, 780, (value) => ctx.measureText(value).width, { maxLines });
    if (lines.length * lineHeight <= bodyBottom - bodyTop) break;
  }

  ctx.fillStyle = BODY;
  ctx.textAlign = "center";
  const blockHeight = lines.length * lineHeight;
  const startY = bodyTop + Math.max(0, (bodyBottom - bodyTop - blockHeight) / 2) + fontSize;
  lines.forEach((line, index) => {
    ctx.fillText(line, CARD_WIDTH / 2, startY + index * lineHeight);
  });

  const signature = `— ${author || copy.anonymousAuthor}`;
  ctx.fillStyle = MUTED;
  ctx.font = rtl ? "600 32px 'IBM Plex Sans Arabic', sans-serif" : "600 30px Outfit, sans-serif";
  ctx.fillText(signature, CARD_WIDTH / 2, 1048);

  drawWaxSeal(ctx, CARD_WIDTH / 2, 1148, 56);
  if (luxury) drawVerifiedBadge(ctx, CARD_WIDTH / 2 + 76, 1118);

  ctx.fillStyle = "#0F4C5C";
  ctx.font = "600 22px Outfit, sans-serif";
  ctx.fillText("maktoub.pages.dev", CARD_WIDTH / 2, 1244);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export async function shareWishCard(wish: PublicWish, lang: Lang, author: string): Promise<ShareCardResult> {
  const blob = await renderWishCardBlob(wish, lang, author);
  if (!blob) return "failed";
  const file = new File([blob], "maktoub-letter.png", { type: "image/png" });
  const title = t(lang).brand;
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return "shared";
    }
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
  }
  downloadBlob(blob, "maktoub-letter.png");
  return "downloaded";
}

export async function downloadWishCard(wish: PublicWish, lang: Lang, author: string): Promise<void> {
  await shareWishCard(wish, lang, author);
}
