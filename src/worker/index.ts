import { publicPaymentUrl, publicStcPayInfo, type PaymentConfig } from "../shared/payments";
import { isWishId } from "../shared/wishes";
import type { Env } from "./env";
import { AccountHub, GameRoom, Matchmaker } from "./legacy";
import { applySecurityHeaders, clientIp, isolateRateLimit } from "./security";
import { readJsonBody } from "./validate";
import { WishWall, wallStub } from "./wish-wall";

export { GameRoom, Matchmaker, AccountHub, WishWall };

function json(data: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(data), { status, headers });
}

function paymentConfig(env: Env): PaymentConfig {
  return {
    stripe: publicPaymentUrl(env.STRIPE_PAYMENT_LINK),
    paypal: publicPaymentUrl(env.PAYPAL_ME_URL),
    moyasar: publicPaymentUrl(env.MOYASAR_PAYMENT_URL),
    buyMeACoffee: publicPaymentUrl(env.BUYMEACOFFEE_URL),
    stcPay: publicStcPayInfo(env.STC_PAY_INFO),
  };
}

async function limit(env: Env, request: Request, bucket: string, max: number, windowMs: number): Promise<boolean> {
  const ip = clientIp(request);
  if (!isolateRateLimit(`${bucket}:${ip}`, max, windowMs)) return false;
  return wallStub(env).rateLimit(`${bucket}:${ip}`, max, windowMs);
}

function deleteTokenFrom(request: Request, body: Record<string, unknown>): string | null {
  const header = request.headers.get("x-delete-token");
  if (header) return header.trim();
  return typeof body.deleteToken === "string" ? body.deleteToken.trim() : null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const response = await handle(request, env);
      return applySecurityHeaders(response);
    } catch (error) {
      console.error(JSON.stringify({ msg: "unhandled", error: error instanceof Error ? error.message : "unknown" }));
      return applySecurityHeaders(json({ ok: false, error: "server_error" }, 500));
    }
  },
} satisfies ExportedHandler<Env>;

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === "/api/health") {
    return json({ ok: true, service: "saha-arcade", version: "3.0.0", app: "wishes-wall" });
  }

  if (url.pathname === "/api/config" && request.method === "GET") {
    return json({
      ok: true,
      payments: paymentConfig(env),
      developer: { nameAr: "ابو قحط", nameEn: "Abu Qaht", x: "https://x.com/plhkla?s=11" },
    });
  }

  if (url.pathname === "/api/wishes" && request.method === "GET") {
    const result = await wallStub(env).list({
      q: url.searchParams.get("q"),
      category: url.searchParams.get("category"),
      sort: url.searchParams.get("sort"),
      limit: url.searchParams.get("limit"),
      offset: url.searchParams.get("offset"),
    });
    return json({ ok: true, ...result });
  }

  if (url.pathname === "/api/wishes" && request.method === "POST") {
    if (!(await limit(env, request, "wish-create", 6, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const created = await wallStub(env).createWish({
      text: body.text,
      authorName: body.authorName,
      isAnonymous: body.isAnonymous,
      category: body.category,
      theme: body.theme,
    });
    if (!created.ok) return json({ ok: false, error: created.error }, 400);
    return json({ ok: true, wish: created.wish, deleteToken: created.deleteToken, total: created.total });
  }

  if (url.pathname === "/api/wishes/random" && request.method === "GET") {
    const exclude = url.searchParams.get("exclude");
    const wish = await wallStub(env).randomWish(exclude && isWishId(exclude) ? exclude : null);
    if (!wish) return json({ ok: false, error: "empty" }, 404);
    return json({ ok: true, wish });
  }

  const repliesMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/replies(?:\/([^/]+))?$/);
  if (repliesMatch) {
    const wishId = decodeURIComponent(repliesMatch[1] ?? "");
    const replyId = repliesMatch[2] ? decodeURIComponent(repliesMatch[2]) : null;
    if (!isWishId(wishId) || (replyId && !isWishId(replyId))) return json({ ok: false, error: "bad_id" }, 400);

    if (!replyId && request.method === "GET") {
      const replies = await wallStub(env).listReplies(wishId);
      if (!replies) return json({ ok: false, error: "not_found" }, 404);
      return json({ ok: true, replies });
    }

    if (!replyId && request.method === "POST") {
      if (!(await limit(env, request, "wish-reply", 12, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
      const body = await readJsonBody(request);
      const created = await wallStub(env).createReply(wishId, {
        text: body.text,
        authorName: body.authorName,
        isAnonymous: body.isAnonymous,
      });
      if (!created.ok) return json({ ok: false, error: created.error }, created.error === "not_found" ? 404 : 400);
      return json({ ok: true, reply: created.reply, deleteToken: created.deleteToken, replyCount: created.replyCount });
    }

    if (replyId && request.method === "DELETE") {
      if (!(await limit(env, request, "wish-delete", 20, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
      const body = request.headers.get("content-type")?.includes("application/json") ? await readJsonBody(request) : {};
      const deleted = await wallStub(env).deleteReply(wishId, replyId, deleteTokenFrom(request, body));
      if (!deleted.ok) {
        const status = deleted.error === "not_found" ? 404 : deleted.error === "forbidden" ? 403 : 400;
        return json({ ok: false, error: deleted.error }, status);
      }
      return json({ ok: true, id: deleted.id, replyCount: deleted.replyCount });
    }
  }

  const likeMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/like$/);
  if (likeMatch && request.method === "POST") {
    const wishId = decodeURIComponent(likeMatch[1] ?? "");
    if (!isWishId(wishId)) return json({ ok: false, error: "bad_id" }, 400);
    if (!(await limit(env, request, "wish-like", 40, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const liked = await wallStub(env).likeWish(wishId, `ip:${clientIp(request)}`);
    if (!liked.ok) return json({ ok: false, error: liked.error }, 404);
    return json({ ok: true, id: liked.id, likes: liked.likes });
  }

  const wishMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)$/);
  if (wishMatch) {
    const wishId = decodeURIComponent(wishMatch[1] ?? "");
    if (!isWishId(wishId)) return json({ ok: false, error: "bad_id" }, 400);

    if (request.method === "GET") {
      const wish = await wallStub(env).getWish(wishId);
      if (!wish) return json({ ok: false, error: "not_found" }, 404);
      return json({ ok: true, wish });
    }

    if (request.method === "DELETE") {
      if (!(await limit(env, request, "wish-delete", 20, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
      const body = request.headers.get("content-type")?.includes("application/json") ? await readJsonBody(request) : {};
      const deleted = await wallStub(env).deleteWish(wishId, deleteTokenFrom(request, body));
      if (!deleted.ok) {
        const status = deleted.error === "not_found" ? 404 : deleted.error === "forbidden" ? 403 : 400;
        return json({ ok: false, error: deleted.error }, status);
      }
      return json({ ok: true, id: deleted.id, total: deleted.total });
    }
  }

  if (url.pathname.startsWith("/api/")) {
    return json({ ok: false, error: "not_found" }, 404);
  }

  return env.ASSETS.fetch(request);
}
