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
  return lines.slice(0, 12);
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
  ctx.fillStyle = "#faf7f2";
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(64, 64, 952, 1222);
  ctx.strokeStyle = "#b8893a";
  ctx.lineWidth = 6;
  ctx.strokeRect(88, 88, 904, 1174);
  ctx.strokeStyle = "rgba(15, 76, 92, 0.18)";
  ctx.lineWidth = 2;
  ctx.strokeRect(112, 112, 856, 1126);

  ctx.fillStyle = "#0f4c5c";
  ctx.font = rtl ? "700 46px Amiri, Noto Naskh Arabic, serif" : "700 42px Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(t(lang).pageTitle, 540, 190);

  ctx.fillStyle = "#b8893a";
  ctx.font = rtl ? "600 30px IBM Plex Sans Arabic, sans-serif" : "600 30px Outfit, sans-serif";
  ctx.fillText(categoryLabel(lang, wish.category), 540, 250);

  if (wish.recipientName) {
    ctx.fillStyle = "#556770";
    ctx.font = rtl ? "500 28px IBM Plex Sans Arabic, sans-serif" : "500 28px Outfit, sans-serif";
    ctx.fillText(`${t(lang).toLabel} ${wish.recipientName}`, 540, 300);
  }

  ctx.fillStyle = "#17262d";
  ctx.font = rtl ? "700 48px Amiri, Noto Naskh Arabic, serif" : "700 44px Outfit, sans-serif";
  const lines = wrapText(ctx, wish.text, 780);
  const startY = 420;
  lines.forEach((line, index) => {
    ctx.fillText(line, 540, startY + index * 68);
  });

  ctx.fillStyle = "#556770";
  ctx.font = rtl ? "600 32px IBM Plex Sans Arabic, sans-serif" : "600 32px Outfit, sans-serif";
  ctx.fillText(author, 540, 1100);

  ctx.fillStyle = "#0f4c5c";
  ctx.font = rtl ? "700 30px IBM Plex Sans Arabic, sans-serif" : "700 30px Outfit, sans-serif";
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
