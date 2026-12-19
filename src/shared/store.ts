import { isHttpsUrl } from "./payments";
import type { WishCategory } from "./wishes";

export const STORE_PERKS = ["pin", "royal", "vip", "seal"] as const;
export type StorePerk = (typeof STORE_PERKS)[number];

export const STORE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const STORE_CODE_RE = /^MKT-(PIN|ROYAL|VIP|SEAL)-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
export const PIN_DURATION_MS = 7 * 24 * 60 * 60_000;
export const VIP_PIN_ALLOWANCE = 3;
export const VIP_PASS_TTL_MS = 365 * 24 * 60 * 60_000;
export const DUPLICATE_WINDOW_MS = 10 * 60_000;
export const ADMIN_BATCH_MAX = 100;
export const SEAL_STYLE_SIGNATURE = "signature";

export const PERK_CODE_TAGS: Record<StorePerk, string> = {
  pin: "PIN",
  royal: "ROYAL",
  vip: "VIP",
  seal: "SEAL",
};

export const DEFAULT_STORE_ORIGIN = "https://maktoub.rmz.gg";

export const DEFAULT_PRODUCT_URLS: Record<StorePerk, string> = {
  pin: "https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1",
  royal: "https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6",
  vip: "https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6",
  seal: "https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1",
};

export const STORE_PRODUCTS: Array<{
  perk: StorePerk;
  icon: string;
  nameAr: string;
  nameEn: string;
  blurbAr: string;
  blurbEn: string;
  priceSar: string;
  badgeAr: string;
  badgeEn: string;
}> = [
  {
    perk: "pin",
    icon: "📌",
    nameAr: "تثبيت الرسالة في الأعلى",
    nameEn: "Pin a letter to the top",
    blurbAr: "تثبيت رسالة أو أمنية أعلى الجدار مع شارة ذهبية لمدة 7 أيام.",
    blurbEn: "Pin a letter or wish to the top of the wall with a golden badge for 7 days.",
    priceSar: "9",
    badgeAr: "٧ أيام",
    badgeEn: "7 days",
  },
  {
    perk: "royal",
    icon: "👑",
    nameAr: "بطاقة ملكية فاخرة",
    nameEn: "Royal gold card",
    blurbAr: "حوّل الرسالة إلى بطاقة ملكية ذهبية لامعة مع تاج موثّق.",
    blurbEn: "Upgrade a letter into a shimmering Royal Gold card with a verified crown.",
    priceSar: "12",
    badgeAr: "مذهّبة",
    badgeEn: "Gold",
  },
  {
    perk: "vip",
    icon: "✨",
    nameAr: "باقة VIP الشاملة",
    nameEn: "Full VIP pack",
    blurbAr: "عضوية VIP على جهازك: إطارات ملكية، شارة أولوية، ثيمات حصرية، و3 تثبيتات.",
    blurbEn: "VIP on this device: royal frames, a priority badge, exclusive themes, and 3 pins.",
    priceSar: "29",
    badgeAr: "الأشمل",
    badgeEn: "Complete",
  },
  {
    perk: "seal",
    icon: "🖋️",
    nameAr: "ختم شمعي وإطار خاص",
    nameEn: "Wax seal and signature frame",
    blurbAr: "ختم توقيع حصري وإطار خاص لرسالة واحدة.",
    blurbEn: "An exclusive signature seal and frame for one letter.",
    priceSar: "15",
    badgeAr: "موثّق",
    badgeEn: "Verified",
  },
];

export interface StoreLinks {
  url: string | null;
  pin: string | null;
  royal: string | null;
  vip: string | null;
  seal: string | null;
  ready: boolean;
  platform: "rmz";
}

export interface PublicStoreConfig {
  store: StoreLinks;
}

const PERK_HINTS: Record<StorePerk, string[]> = {
  pin: ["pin", "pinned", "تثبيت", "مثبت", "مثبّت"],
  royal: ["royal", "ملكية", "ملكيه", "ملكي", "تاج"],
  vip: ["vip", "باقة vip", "عضوية"],
  seal: ["seal", "ختم", "شمع"],
};

export function isStorePerk(value: unknown): value is StorePerk {
  return typeof value === "string" && (STORE_PERKS as readonly string[]).includes(value);
}

export function publicStoreUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 500) return null;
  return isHttpsUrl(value) ? value : null;
}

export function storeLinksFromEnv(env: {
  STORE_URL?: string;
  STORE_PIN_URL?: string;
  STORE_ROYAL_URL?: string;
  STORE_VIP_URL?: string;
  STORE_SEAL_URL?: string;
}): StoreLinks {
  const url = publicStoreUrl(env.STORE_URL) ?? DEFAULT_STORE_ORIGIN;
  const pin = publicStoreUrl(env.STORE_PIN_URL) ?? DEFAULT_PRODUCT_URLS.pin;
  const royal = publicStoreUrl(env.STORE_ROYAL_URL) ?? DEFAULT_PRODUCT_URLS.royal;
  const vip = publicStoreUrl(env.STORE_VIP_URL) ?? DEFAULT_PRODUCT_URLS.vip;
  const seal = publicStoreUrl(env.STORE_SEAL_URL) ?? DEFAULT_PRODUCT_URLS.seal;
  return {
    url,
    pin,
    royal,
    vip,
    seal,
    ready: true,
    platform: "rmz",
  };
}

export function perkBuyUrl(store: StoreLinks, perk: StorePerk): string | null {
  return store[perk] ?? store.url ?? DEFAULT_PRODUCT_URLS[perk];
}

export function normalizeRedeemCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const compact = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  const match = compact.match(/^MKT(PIN|ROYAL|VIP|SEAL)([A-Z0-9]{8})$/);
  if (!match) return null;
  return `MKT-${match[1]}-${match[2]!.slice(0, 4)}-${match[2]!.slice(4)}`;
}

export function perkFromCode(code: string): StorePerk | null {
  const normalized = normalizeRedeemCode(code);
  if (!normalized) return null;
  if (normalized.startsWith("MKT-PIN-")) return "pin";
  if (normalized.startsWith("MKT-ROYAL-")) return "royal";
  if (normalized.startsWith("MKT-VIP-")) return "vip";
  if (normalized.startsWith("MKT-SEAL-")) return "seal";
  return null;
}

export function formatStoreCode(perk: StorePerk, entropy: string): string {
  const body = entropy.replace(/[^A-Z0-9]/gi, "").toUpperCase().padEnd(8, "X").slice(0, 8);
  return `MKT-${PERK_CODE_TAGS[perk]}-${body.slice(0, 4)}-${body.slice(4)}`;
}

export function perkFromProductName(raw: unknown): StorePerk | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (isStorePerk(value)) return value;
  for (const perk of STORE_PERKS) {
    if (PERK_HINTS[perk].some((hint) => value.includes(hint))) return perk;
  }
  return null;
}

export function needsWishId(perk: StorePerk): boolean {
  return perk === "pin" || perk === "royal" || perk === "seal";
}

const CATEGORY_HINTS: Array<{ category: WishCategory; words: string[] }> = [
  {
    category: "prayer",
    words: ["اللهم", "يارب", "يا رب", "دعاء", "دعوة", "آمين", "امين", "ارزق", "اغفر", "اشف", "pray", "prayer", "allah", "ameen", "god bless"],
  },
  {
    category: "advice",
    words: ["نصيحة", "نصيحه", "أنصح", "انصح", "لا تنس", "تذكر أن", "advice", "remember to", "you should"],
  },
  {
    category: "thought",
    words: ["فضفضة", "فضفضه", "تعبت", "ضايق", "زعلان", "مكتئب", "وحيد", "أبكي", "ابكي", "vent", "tired", "lonely", "sad"],
  },
  {
    category: "wish",
    words: ["أتمنى", "اتمنى", "أمنية", "امنية", "يا ليت", "ياليت", "wish", "i hope", "hope you"],
  },
  {
    category: "message",
    words: ["شكرا", "شكرًا", "أحبك", "احبك", "رسالة", "رساله", "مبروك", "love you", "thank", "congrats"],
  },
];

export function suggestCategory(text: string): WishCategory | null {
  const value = text.replace(/\s+/g, " ").trim().toLowerCase();
  if (value.length < 6) return null;
  let best: { category: WishCategory; score: number } | null = null;
  for (const entry of CATEGORY_HINTS) {
    let score = 0;
    for (const word of entry.words) {
      if (value.includes(word.toLowerCase())) score += word.length > 4 ? 2 : 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { category: entry.category, score };
  }
  return best?.category ?? null;
}

export function normalizeWishFingerprint(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

export function rmzCodesTxt(codes: string[]): string {
  return codes.map((code) => code.trim()).filter(Boolean).join("\n") + (codes.length ? "\n" : "");
}
