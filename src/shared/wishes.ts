export const WISH_WALL_NAME = "saha-wish-wall";

export const WISH_CATEGORIES = ["wish", "message", "prayer", "advice", "thought"] as const;
export type WishCategory = (typeof WISH_CATEGORIES)[number];

export const WISH_THEMES = ["emerald", "gold", "rose", "sky", "violet"] as const;
export type WishTheme = (typeof WISH_THEMES)[number];

export const WISH_SORTS = ["newest", "popular"] as const;
export type WishSort = (typeof WISH_SORTS)[number];

export const WISH_TEXT_MIN = 3;
export const WISH_TEXT_MAX = 500;
export const REPLY_TEXT_MIN = 2;
export const REPLY_TEXT_MAX = 300;
export const AUTHOR_NAME_MAX = 40;
export const SEARCH_QUERY_MAX = 80;
export const LIST_LIMIT_MAX = 50;
export const LIST_LIMIT_DEFAULT = 30;

export const CATEGORY_ALIASES: Record<string, WishCategory> = {
  wish: "wish",
  wishes: "wish",
  أمنية: "wish",
  امنية: "wish",
  message: "message",
  messages: "message",
  رسالة: "message",
  رساله: "message",
  prayer: "prayer",
  دعوة: "prayer",
  دعوه: "prayer",
  advice: "advice",
  نصيحة: "advice",
  نصيحه: "advice",
  thought: "thought",
  thoughts: "thought",
  فضفضة: "thought",
  فضفضه: "thought",
};

export interface PublicWish {
  id: string;
  text: string;
  authorName: string | null;
  isAnonymous: boolean;
  category: WishCategory;
  theme: WishTheme;
  likes: number;
  replyCount: number;
  createdAt: number;
}

export interface PublicReply {
  id: string;
  wishId: string;
  text: string;
  authorName: string | null;
  isAnonymous: boolean;
  createdAt: number;
}

export interface WishListResult {
  total: number;
  filteredTotal: number;
  totalLikes: number;
  todayCount: number;
  wishes: PublicWish[];
}

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export function isWishCategory(value: unknown): value is WishCategory {
  return typeof value === "string" && (WISH_CATEGORIES as readonly string[]).includes(value);
}

export function isWishTheme(value: unknown): value is WishTheme {
  return typeof value === "string" && (WISH_THEMES as readonly string[]).includes(value);
}

export function isWishSort(value: unknown): value is WishSort {
  return typeof value === "string" && (WISH_SORTS as readonly string[]).includes(value);
}

export function sanitizePlainText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!value || value.length > max) return null;
  return value;
}

export function sanitizeWishText(raw: unknown): string | null {
  const value = sanitizePlainText(raw, WISH_TEXT_MAX);
  if (!value || value.length < WISH_TEXT_MIN) return null;
  return value;
}

export function sanitizeReplyText(raw: unknown): string | null {
  const value = sanitizePlainText(raw, REPLY_TEXT_MAX);
  if (!value || value.length < REPLY_TEXT_MIN) return null;
  return value;
}

export function sanitizeAuthorName(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  return sanitizePlainText(raw, AUTHOR_NAME_MAX);
}

export function sanitizeSearchQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim().slice(0, SEARCH_QUERY_MAX);
}

export function sanitizeCategory(raw: unknown): WishCategory | null {
  if (raw == null || raw === "" || raw === "all") return null;
  return isWishCategory(raw) ? raw : null;
}

export function sanitizeTheme(raw: unknown): WishTheme {
  return isWishTheme(raw) ? raw : "emerald";
}

export function sanitizeSort(raw: unknown): WishSort {
  return isWishSort(raw) ? raw : "newest";
}

export function parseLimit(raw: unknown): number {
  const value = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : LIST_LIMIT_DEFAULT;
  if (!Number.isFinite(value)) return LIST_LIMIT_DEFAULT;
  return Math.min(LIST_LIMIT_MAX, Math.max(1, Math.floor(value)));
}

export function parseOffset(raw: unknown): number {
  const value = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : 0;
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(10_000, Math.floor(value));
}

export function categoryFromQuery(query: string): WishCategory | null {
  const key = query.trim().toLowerCase();
  return CATEGORY_ALIASES[key] ?? CATEGORY_ALIASES[query.trim()] ?? null;
}

export function likePattern(query: string): string {
  return `%${query.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_")}%`;
}

export function isWishId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9-]{16,64}$/i.test(value);
}

export function isDeleteToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

export function startOfUtcDay(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}
