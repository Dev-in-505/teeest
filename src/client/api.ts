import type { PaymentConfig } from "../shared/payments";
import type { PublicReply, PublicWish, WishCategory, WishSort, WishTheme } from "../shared/wishes";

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

export async function fetchConfig(): Promise<ConfigResponse> {
  return parse(await fetch("/api/config"));
}

export async function fetchWishes(params: {
  q?: string;
  category?: string;
  sort?: WishSort;
  limit?: number;
  offset?: number;
}): Promise<WishListResponse> {
  const search = new URLSearchParams();
  if (params.q) search.set("q", params.q);
  if (params.category) search.set("category", params.category);
  if (params.sort) search.set("sort", params.sort);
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
}): Promise<{ wish: PublicWish; deleteToken: string; total: number }> {
  return parse(
    await fetch("/api/wishes", {
      method: "POST",
      headers: { "content-type": "application/json" },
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
