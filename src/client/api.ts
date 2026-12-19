import type { PaymentConfig } from "../shared/payments";
import type {
  HintUnlock,
  PrivateReply,
  PublicReply,
  PublicWish,
  SocialPlatform,
  TrendName,
  VipCard,
  WishCategory,
  WishSort,
  WishTheme,
} from "../shared/wishes";

export interface ConfigResponse {
  ok: true;
  payments: PaymentConfig;
  developer: { nameAr: string; nameEn: string; x: string };
}

export interface WishListResponse {
  ok: true;
  total: number;
  filteredTotal: number;
  totalLikes: number;
  todayCount: number;
  wishes: PublicWish[];
}

async function parse<T>(response: Response): Promise<T> {
  const data = (await response.json()) as T & { ok?: boolean; error?: string };
  if (!response.ok || data.ok === false) {
    const error = new Error(data.error || "request_failed") as Error & { status: number; code?: string };
    error.status = response.status;
    error.code = data.error;
    throw error;
  }
  return data;
}

function deviceHeaders(): HeadersInit {
  return { "x-device-id": deviceId() };
}

export function deviceId(): string {
  const key = "saha_device_id";
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem(key, created);
  return created;
}

export async function fetchConfig(): Promise<ConfigResponse> {
  return parse(await fetch("/api/config"));
}

export async function fetchWishes(params: {
  q?: string;
  category?: string;
  sort?: WishSort;
  limit?: number;
  offset?: number;
  name?: string;
  handle?: string;
  platform?: string;
}): Promise<WishListResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.sort) search.set("sort", params.sort);
  if (params.name) search.set("name", params.name);
  if (params.handle) search.set("handle", params.handle);
  if (params.platform) search.set("platform", params.platform);
  search.set("limit", String(params.limit ?? 30));
  search.set("offset", String(params.offset ?? 0));
  return parse(await fetch(`/api/wishes?${search}`));
}

export async function fetchWish(id: string): Promise<PublicWish> {
  const data = await parse<{ ok: true; wish: PublicWish }>(await fetch(`/api/wishes/${encodeURIComponent(id)}`));
  return data.wish;
}

export async function fetchRandomWish(excludeId?: string): Promise<PublicWish> {
  const search = excludeId ? `?exclude=${encodeURIComponent(excludeId)}` : "";
  const data = await parse<{ ok: true; wish: PublicWish }>(await fetch(`/api/wishes/random${search}`));
  return data.wish;
}

export async function createWish(input: {
  text: string;
  authorName?: string;
  isAnonymous: boolean;
  category: WishCategory;
  theme: WishTheme;
  recipientName?: string;
  recipientHandle?: string;
  recipientPlatform?: SocialPlatform | "";
  withReplyCode?: boolean;
  hintHandle?: string;
  hintName?: string;
  hintPhone?: string;
  hintUnlock?: HintUnlock;
  quizQuestion?: string;
  quizAnswer?: string;
}): Promise<{ wish: PublicWish; deleteToken: string; total: number }> {
  return parse(
    await fetch("/api/wishes", {
      method: "POST",
      headers: { "content-type": "application/json", ...deviceHeaders() },
      body: JSON.stringify(input),
    }),
  );
}

export async function likeWish(id: string): Promise<{ id: string; likes: number }> {
  return parse(await fetch(`/api/wishes/${encodeURIComponent(id)}/like`, { method: "POST" }));
}

export async function deleteWish(id: string, deleteToken: string): Promise<{ id: string; total: number }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { "x-delete-token": deleteToken },
    }),
  );
}

export async function deleteWishByToken(deleteToken: string): Promise<{ id: string; total: number }> {
  return parse(
    await fetch("/api/wishes/delete-by-token", {
      method: "POST",
      headers: { "content-type": "application/json", "x-delete-token": deleteToken },
      body: JSON.stringify({ deleteToken }),
    }),
  );
}

export async function fetchReplies(wishId: string): Promise<PublicReply[]> {
  const data = await parse<{ ok: true; replies: PublicReply[] }>(
    await fetch(`/api/wishes/${encodeURIComponent(wishId)}/replies`),
  );
  return data.replies;
}

export async function createReply(
  wishId: string,
  input: { text: string; authorName?: string; isAnonymous: boolean },
): Promise<{ reply: PublicReply; deleteToken: string; replyCount: number }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(wishId)}/replies`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function deleteReply(wishId: string, replyId: string, deleteToken: string): Promise<{ replyCount: number }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(wishId)}/replies/${encodeURIComponent(replyId)}`, {
      method: "DELETE",
      headers: { "x-delete-token": deleteToken },
    }),
  );
}

export async function hideReply(wishId: string, replyId: string, deleteToken: string): Promise<{ replyCount: number }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(wishId)}/replies/${encodeURIComponent(replyId)}?hide=1`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-delete-token": deleteToken },
      body: JSON.stringify({ deleteToken }),
    }),
  );
}

export async function reportWish(id: string, reason: string): Promise<void> {
  await parse(
    await fetch(`/api/wishes/${encodeURIComponent(id)}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function reportReply(wishId: string, replyId: string, reason: string): Promise<void> {
  await parse(
    await fetch(`/api/wishes/${encodeURIComponent(wishId)}/replies/${encodeURIComponent(replyId)}/report`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reason }),
    }),
  );
}

export async function unlockHint(id: string, guess: string): Promise<{ matched: boolean; revealed: { handle?: string; name?: string; phone?: string } | null }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(id)}/hint`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ guess }),
    }),
  );
}

export async function answerQuiz(id: string, answer: string): Promise<{ matched: boolean }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(id)}/quiz`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answer }),
    }),
  );
}

export async function sendPrivateReply(code: string, text: string): Promise<{ reply: PrivateReply; deleteToken: string }> {
  return parse(
    await fetch("/api/codes/reply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, text }),
    }),
  );
}

export async function fetchPrivateInbox(code: string): Promise<PrivateReply[]> {
  const data = await parse<{ ok: true; replies: PrivateReply[] }>(await fetch(`/api/codes/inbox?code=${encodeURIComponent(code)}`));
  return data.replies;
}

export async function fetchTrend(): Promise<{ names: TrendName[]; vip: VipCard[] }> {
  return parse(await fetch("/api/trend"));
}

export async function fetchVip(): Promise<VipCard[]> {
  const data = await parse<{ ok: true; cards: VipCard[] }>(await fetch("/api/vip"));
  return data.cards;
}

export async function checkCoupon(code: string): Promise<{ valid: boolean }> {
  return parse(
    await fetch("/api/vip/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code }),
    }),
  );
}

export async function redeemCoupon(input: {
  code: string;
  name: string;
  handle?: string;
  platform?: string;
  message?: string;
}): Promise<{ card: VipCard }> {
  return parse(
    await fetch("/api/vip/redeem", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function sendSupport(kind: string, text: string): Promise<void> {
  await parse(
    await fetch("/api/support", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, text }),
    }),
  );
}
