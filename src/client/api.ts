import type { PaymentConfig } from "../shared/payments";
import type { StoreLinks, StorePerk } from "../shared/store";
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
  store: StoreLinks;
  developer: { nameAr: string; nameEn: string; x: string };
}

export interface WishListResponse {
  ok: true;
  total: number;
  filteredTotal: number;
  totalLikes: number;
  todayCount: number;
  wishes: PublicWish[];
  suggestions: string[];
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
  const data = await parse<ConfigResponse>(await fetch("/api/config"));
  return {
    ...data,
    store: data.store ?? {
      url: "https://maktoub.rmz.gg",
      pin: "https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1",
      royal: "https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6",
      vip: "https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6",
      seal: "https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1",
      ready: true,
      platform: "rmz",
    },
  };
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
  recipient?: string;
  mode?: "name" | "username";
}): Promise<WishListResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.sort) search.set("sort", params.sort);
  if (params.name) search.set("name", params.name);
  if (params.handle) search.set("handle", params.handle);
  if (params.platform) search.set("platform", params.platform);
  if (params.recipient) search.set("recipient", params.recipient);
  if (params.mode) search.set("mode", params.mode);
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
  vipToken?: string;
}): Promise<{ wish: PublicWish; deleteToken: string; total: number }> {
  return parse(
    await fetch("/api/wishes", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...deviceHeaders(),
        ...(input.vipToken ? { "x-vip-token": input.vipToken } : {}),
      },
      body: JSON.stringify(input),
    }),
  );
}

export async function likeWish(id: string): Promise<{ id: string; likes: number }> {
  return parse(
    await fetch(`/api/wishes/${encodeURIComponent(id)}/like`, {
      method: "POST",
      credentials: "same-origin",
    }),
  );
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

export async function fetchHighlights(): Promise<{ pinned: PublicWish[]; loved: PublicWish[]; trending: TrendName[] }> {
  return parse(await fetch("/api/highlights"));
}

export async function redeemStoreCode(input: { code: string; wishId?: string }): Promise<{
  perk: StorePerk;
  wish?: PublicWish;
  vipToken?: string;
  pinsRemaining?: number;
  message: string;
}> {
  return parse(
    await fetch("/api/store/redeem", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
}

export async function useVipPerk(input: { vipToken: string; wishId: string; action: "pin" | "royal" | "seal" }): Promise<{
  wish: PublicWish;
  pinsRemaining: number;
}> {
  return parse(
    await fetch("/api/store/vip", {
      method: "POST",
      headers: { "content-type": "application/json", "x-vip-token": input.vipToken },
      body: JSON.stringify(input),
    }),
  );
}

function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  return fetch(path, { ...init, headers, credentials: "same-origin" });
}

export async function loginAdmin(secret: string): Promise<void> {
  await parse(
    await adminFetch("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ secret }),
    }),
  );
}

export async function logoutAdmin(): Promise<void> {
  await parse(await adminFetch("/api/admin/logout", { method: "POST" }));
}

export async function fetchAdminSession(): Promise<boolean> {
  try {
    const data = await parse<{ ok: true; authenticated?: boolean }>(await adminFetch("/api/admin/session"));
    return data.authenticated !== false;
  } catch {
    return false;
  }
}

export async function fetchAdminCodes(perk?: string): Promise<{
  stats: { total: number; redeemed: number; active: number; revoked: number };
  unused: Array<{ id: string; code: string; preview: string; perk: StorePerk; expiresAt: number | null; maxUses: number; usedCount: number }>;
}> {
  const search = perk ? `?perk=${encodeURIComponent(perk)}` : "";
  return parse(await adminFetch(`/api/admin/codes${search}`));
}

export async function generateAdminCodes(input: {
  perk: StorePerk;
  count: number;
  expiresInDays?: number;
  maxUses?: number;
}): Promise<{ perk: StorePerk; codes: string[]; expiresAt: number | null }> {
  return parse(
    await adminFetch("/api/admin/codes", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}

export async function revokeAdminCodes(input: { codes?: string[]; ids?: string[] }): Promise<{ revoked: number }> {
  return parse(
    await adminFetch("/api/admin/codes/revoke", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  );
}
