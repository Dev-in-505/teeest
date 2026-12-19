import type { PublicWish } from "../shared/wishes";
import { categoryLabel, t, type Lang } from "./i18n";

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) {
      current = next;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 10);
}

export async function downloadWishCard(wish: PublicWish, lang: Lang, author: string): Promise<void> {
  await document.fonts.ready;
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const rtl = lang === "ar";
  ctx.direction = rtl ? "rtl" : "ltr";
  const gradient = ctx.createLinearGradient(0, 0, 1080, 1350);
  gradient.addColorStop(0, "#0b1c16");
  gradient.addColorStop(0.55, "#07110d");
  gradient.addColorStop(1, "#1a1408");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1080, 1350);

  ctx.strokeStyle = "rgba(228, 195, 122, 0.55)";
  ctx.lineWidth = 8;
  ctx.strokeRect(48, 48, 984, 1254);
  ctx.strokeStyle = "rgba(61, 255, 176, 0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(72, 72, 936, 1206);

  ctx.fillStyle = "#e4c37a";
  ctx.font = rtl ? "700 42px Cairo, sans-serif" : "700 42px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(t(lang).brand, 540, 180);

  ctx.fillStyle = "#3dffb0";
  ctx.font = rtl ? "600 32px Cairo, sans-serif" : "600 32px Outfit, sans-serif";
  ctx.fillText(categoryLabel(lang, wish.category), 540, 250);

  ctx.fillStyle = "#f4f7f2";
  ctx.font = rtl ? "700 52px Cairo, sans-serif" : "700 48px Outfit, sans-serif";
  const lines = wrapText(ctx, wish.text, 820);
  const startY = 430;
  lines.forEach((line, index) => {
    ctx.fillText(line, 540, startY + index * 74);
  });

  ctx.fillStyle = "#c9d7cf";
  ctx.font = rtl ? "600 34px Cairo, sans-serif" : "600 34px Outfit, sans-serif";
  ctx.fillText(author, 540, 1080);

  ctx.fillStyle = "#e4c37a";
  ctx.font = rtl ? "700 30px Cairo, sans-serif" : "700 30px Outfit, sans-serif";
  ctx.fillText(lang === "ar" ? "ابو قحط" : "Abu Qaht", 540, 1210);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `wish-${wish.id.slice(0, 8)}.png`;
  link.click();
  URL.revokeObjectURL(url);
}
