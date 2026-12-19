export const WISH_WALL_NAME = "saha-wish-wall";

export const WISH_CATEGORIES = ["wish", "message", "prayer", "advice", "thought"] as const;
export type WishCategory = (typeof WISH_CATEGORIES)[number];

export const WISH_THEMES = ["emerald", "gold", "rose", "sky", "violet", "royal", "pearl"] as const;
export const VIP_THEMES = ["royal", "pearl"] as const;
export type WishTheme = (typeof WISH_THEMES)[number];

export const WISH_SORTS = ["newest", "popular"] as const;
export type WishSort = (typeof WISH_SORTS)[number];

export const SOCIAL_PLATFORMS = ["snapchat", "x", "tiktok", "instagram", "telegram"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];

export const HINT_UNLOCKS = ["now", "day", "quiz"] as const;
export type HintUnlock = (typeof HINT_UNLOCKS)[number];

export const WISH_TEXT_MIN = 3;
export const WISH_TEXT_MAX = 2000;
export const REPLY_TEXT_MIN = 2;
export const REPLY_TEXT_MAX = 500;
export const AUTHOR_NAME_MAX = 40;
export const RECIPIENT_NAME_MAX = 50;
export const HANDLE_MAX = 31;
export const SEARCH_QUERY_MAX = 80;
export const LIST_LIMIT_MAX = 50;
export const LIST_LIMIT_DEFAULT = 30;
export const HINT_VALUE_MAX = 80;
export const QUIZ_TEXT_MAX = 140;
export const SUPPORT_TEXT_MAX = 1200;
export const REPORT_REASON_MAX = 80;
export const VIP_NAME_MAX = 50;
export const VIP_MESSAGE_MAX = 80;
export const COUPON_LENGTH = 12;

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
  recipientName: string;
  recipientHandle: string;
  recipientPlatform: SocialPlatform | "";
  replyCode: string | null;
  hasHint: boolean;
  hintUnlock: HintUnlock | null;
  hintAvailableAt: number | null;
  quizQuestion: string | null;
  hidden: boolean;
  isPinned: boolean;
  pinnedUntil: number | null;
  isRoyal: boolean;
  sealStyle: string | null;
  vipBadge: boolean;
}

export interface PublicReply {
  id: string;
  wishId: string;
  text: string;
  authorName: string | null;
  isAnonymous: boolean;
  createdAt: number;
  hidden: boolean;
}

export interface PrivateReply {
  id: string;
  wishId: string;
  replyCode: string;
  text: string;
  createdAt: number;
}

export interface TrendName {
  name: string;
  count: number;
  previousCount: number;
  movement: "up" | "down" | "same" | "new";
}

export interface VipCard {
  id: string;
  name: string;
  handle: string;
  platform: SocialPlatform | "";
  message: string;
  createdAt: number;
  expiresAt: number;
}

export interface WishListResult {
  total: number;
  filteredTotal: number;
  totalLikes: number;
  todayCount: number;
  wishes: PublicWish[];
  suggestions: string[];
}

export function isVipTheme(value: unknown): boolean {
  return value === "royal" || value === "pearl";
}

const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const HANDLE_RE = /^[A-Za-z0-9._]{2,31}$/;
const REPLY_CODE_RE = /^[A-Z]{4}-[0-9]{4}$/;
const COUPON_RE = /^[A-Z0-9]{12}$/;
const DEVICE_RE = /^[a-f0-9-]{16,80}$/i;

export function isWishCategory(value: unknown): value is WishCategory {
  return typeof value === "string" && (WISH_CATEGORIES as readonly string[]).includes(value);
}

export function isWishTheme(value: unknown): value is WishTheme {
  return typeof value === "string" && (WISH_THEMES as readonly string[]).includes(value);
}

export function isWishSort(value: unknown): value is WishSort {
  return typeof value === "string" && (WISH_SORTS as readonly string[]).includes(value);
}

export function isSocialPlatform(value: unknown): value is SocialPlatform {
  return typeof value === "string" && (SOCIAL_PLATFORMS as readonly string[]).includes(value);
}

export function isHintUnlock(value: unknown): value is HintUnlock {
  return typeof value === "string" && (HINT_UNLOCKS as readonly string[]).includes(value);
}

export function sanitizePlainText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (!value || value.length > max) return null;
  return value;
}

export function sanitizeMultilineText(raw: unknown, max: number, min = 1): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(CONTROL_CHARS, "").replace(/\r\n/g, "\n").trim();
  if (value.length < min || value.length > max) return null;
  return value;
}

export function sanitizeWishText(raw: unknown): string | null {
  const value = sanitizeMultilineText(raw, WISH_TEXT_MAX, WISH_TEXT_MIN);
  return value;
}

export function sanitizeReplyText(raw: unknown): string | null {
  const value = sanitizeMultilineText(raw, REPLY_TEXT_MAX, REPLY_TEXT_MIN);
  return value;
}

export function sanitizeAuthorName(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  return sanitizePlainText(raw, AUTHOR_NAME_MAX);
}

export function sanitizeRecipientName(raw: unknown): string {
  if (raw == null || raw === "") return "";
  return sanitizePlainText(raw, RECIPIENT_NAME_MAX) ?? "";
}

export function sanitizeHandle(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.replace(CONTROL_CHARS, "").trim().replace(/^@+/, "");
  return HANDLE_RE.test(value) ? value : "";
}

export function sanitizePlatform(raw: unknown): SocialPlatform | "" {
  return isSocialPlatform(raw) ? raw : "";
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

export function sanitizeHintValue(raw: unknown): string | null {
  return sanitizePlainText(raw, HINT_VALUE_MAX);
}

export function sanitizeQuizText(raw: unknown): string | null {
  return sanitizePlainText(raw, QUIZ_TEXT_MAX);
}

export function sanitizeSupportText(raw: unknown): string | null {
  return sanitizeMultilineText(raw, SUPPORT_TEXT_MAX, 3);
}

export function sanitizeReportReason(raw: unknown): string {
  return sanitizePlainText(raw, REPORT_REASON_MAX) ?? "بلاغ";
}

export function sanitizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (/^05\d{8}$/.test(digits)) return digits;
  if (/^\+9665\d{8}$/.test(digits)) return `0${digits.slice(4)}`;
  if (/^9665\d{8}$/.test(digits)) return `0${digits.slice(3)}`;
  return null;
}

const TASHKEEL = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export type RecipientSearchMode = "name" | "username";

export function normalizeRecipientName(value: string): string {
  return value
    .replace(CONTROL_CHARS, "")
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/^@+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function normalizeRecipientUsername(value: string): string {
  return value.replace(CONTROL_CHARS, "").replace(/^@+/, "").replace(/\s+/g, "").trim().toLowerCase();
}

export function sanitizeRecipientMode(raw: unknown): RecipientSearchMode | null {
  if (raw === "name") return "name";
  if (raw === "username" || raw === "handle") return "username";
  return null;
}

export function normalizeGuess(value: string): string {
  return normalizeRecipientName(value);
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

export function isReplyCode(value: unknown): value is string {
  return typeof value === "string" && REPLY_CODE_RE.test(value.trim().toUpperCase());
}

export function normalizeReplyCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return REPLY_CODE_RE.test(code) ? code : null;
}

export function normalizeCoupon(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const code = value.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return COUPON_RE.test(code) ? code : null;
}

export function isDeviceId(value: unknown): value is string {
  return typeof value === "string" && DEVICE_RE.test(value);
}

export function startOfUtcDay(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function makeReplyCode(random: () => number = Math.random): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let code = "";
  for (let i = 0; i < 4; i++) code += letters[Math.floor(random() * letters.length)]!;
  const digits = String(Math.floor(1000 + random() * 9000));
  return `${code}-${digits}`;
}
