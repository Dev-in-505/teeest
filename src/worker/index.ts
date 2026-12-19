import { publicPaymentUrl, publicStcPayInfo, type PaymentConfig } from "../shared/payments";
import { storeLinksFromEnv } from "../shared/store";
import { isWishId } from "../shared/wishes";
import { HASH_DOMAINS, domainHash, hmacSha256Hex, readAdminSession, secretsMatch, signAdminSession } from "./crypto";
import type { Env } from "./env";
import { AccountHub, GameRoom, Matchmaker } from "./legacy";
import { applyCors, applySecurityHeaders, clientIp, csrfRejected, isolateRateLimit } from "./security";
import {
  applyAssetCacheHeaders,
  googleVerificationResponse,
  htmlDocumentResponse,
  isGoogleVerificationPath,
  isHtmlDocumentPath,
  isSeoFilePath,
  seoFileResponse,
} from "./seo";
import {
  ADMIN_COOKIE,
  ADMIN_SESSION_TTL_SEC,
  HttpError,
  adminSessionCookie,
  clearAdminSessionCookie,
  parseCookie,
  readJsonBody,
  readOptionalJsonBody,
  readWebhookBody,
} from "./validate";
import { WishWall, wallStub } from "./wish-wall";

export { GameRoom, Matchmaker, AccountHub, WishWall };

const ADMIN_FAIL_MAX = 5;
const ADMIN_FAIL_WINDOW_MS = 15 * 60_000;
const REDEEM_FAIL_MAX = 5;
const REDEEM_FAIL_WINDOW_MS = 15 * 60_000;

function json(data: unknown, status = 200, extra?: HeadersInit): Response {
  const headers = new Headers(extra);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store, max-age=0");
  return new Response(JSON.stringify(data), { status, headers });
}

function tooMany(retryAfter: number): Response {
  return json({ ok: false, error: "rate_limited" }, 429, { "retry-after": String(Math.max(1, retryAfter)) });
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

async function hashedIp(request: Request): Promise<string> {
  return domainHash(HASH_DOMAINS.clientIp, clientIp(request));
}

async function limit(env: Env, request: Request, bucket: string, max: number, windowMs: number): Promise<Response | null> {
  const ipHash = await hashedIp(request);
  const isolate = isolateRateLimit(`${bucket}:${ipHash}`, max, windowMs);
  if (!isolate.ok) return tooMany(isolate.retryAfter);
  const durable = await wallStub(env).slidingRateLimit(`${bucket}:${ipHash}`, max, windowMs);
  if (!durable.ok) return tooMany(durable.retryAfter);
  return null;
}

function couponCodes(env: Env): string[] {
  return (env.VIP_COUPON_CODES || "")
    .split(/[,\s]+/)
    .map((code) => code.replace(/[^A-Za-z0-9]/g, "").toUpperCase())
    .filter((code) => code.length === 12);
}

function deleteTokenFrom(request: Request, body: Record<string, unknown>): string | null {
  const header = request.headers.get("x-delete-token");
  if (header) return header.trim();
  return typeof body.deleteToken === "string" ? body.deleteToken.trim() : null;
}

function configuredSecret(value: string | undefined): string | null {
  const secret = value?.trim() ?? "";
  return secret ? secret : null;
}

function adminCredential(request: Request): string {
  const header = request.headers.get("authorization");
  if (header?.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return request.headers.get("x-admin-secret")?.trim() ?? "";
}

async function adminLocked(env: Env, request: Request): Promise<Response | null> {
  const ipHash = await hashedIp(request);
  const state = await wallStub(env).failureState("admin-auth", ipHash, ADMIN_FAIL_MAX, ADMIN_FAIL_WINDOW_MS);
  if (!state.ok) return tooMany(state.retryAfter);
  return null;
}

async function recordAdminFailure(env: Env, request: Request, event: string): Promise<void> {
  const ipHash = await hashedIp(request);
  await wallStub(env).recordFailure("admin-auth", ipHash);
  await wallStub(env).audit(event, ipHash);
}

async function requireAdmin(request: Request, env: Env): Promise<Response | null> {
  const secret = configuredSecret(env.ADMIN_SECRET);
  if (!secret) return json({ ok: false, error: "admin_unconfigured" }, 503);
  const locked = await adminLocked(env, request);
  if (locked) return locked;

  const provided = adminCredential(request);
  if (provided && (await secretsMatch(provided, secret))) return null;

  const cookie = parseCookie(request.headers.get("cookie"), ADMIN_COOKIE);
  if (cookie) {
    const claims = await readAdminSession(secret, cookie);
    if (claims && (await wallStub(env).adminSessionValid(claims.n))) return null;
  }

  if (provided || cookie) await recordAdminFailure(env, request, "admin_auth_failed");
  const after = await adminLocked(env, request);
  if (after) return after;
  return json({ ok: false, error: "unauthorized" }, 401);
}

async function verifyWebhook(request: Request, env: Env, raw: string): Promise<Response | null> {
  const secret = configuredSecret(env.STORE_WEBHOOK_SECRET);
  if (!secret) return json({ ok: false, error: "webhook_unconfigured" }, 503);
  const shared = request.headers.get("x-store-webhook-secret")?.trim() ?? "";
  if (shared && (await secretsMatch(shared, secret))) return null;
  const signature = (request.headers.get("signature") || request.headers.get("x-store-signature") || "").trim().toLowerCase();
  if (signature) {
    const expected = await hmacSha256Hex(secret, raw);
    if (await secretsMatch(signature, expected)) return null;
  }
  return json({ ok: false, error: "unauthorized" }, 401);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      if (request.method === "OPTIONS" && new URL(request.url).pathname.startsWith("/api/")) {
        const headers = new Headers();
        applyCors(headers, request);
        headers.set("cache-control", "no-store, max-age=0");
        return applySecurityHeaders(new Response(null, { status: 204, headers }), request);
      }
      const response = await handle(request, env);
      return applySecurityHeaders(response, request);
    } catch (error) {
      if (error instanceof HttpError) {
        const extra = error.retryAfter ? { "retry-after": String(error.retryAfter) } : undefined;
        return applySecurityHeaders(json({ ok: false, error: error.code }, error.status, extra), request);
      }
      console.error(JSON.stringify({ msg: "unhandled", error: error instanceof Error ? error.message : "unknown" }));
      return applySecurityHeaders(json({ ok: false, error: "server_error" }, 500), request);
    }
  },
} satisfies ExportedHandler<Env>;

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (csrfRejected(request)) return json({ ok: false, error: "forbidden_origin" }, 403);

  if ((request.method === "GET" || request.method === "HEAD") && isSeoFilePath(url.pathname)) {
    return seoFileResponse(url.pathname, request.method);
  }

  if ((request.method === "GET" || request.method === "HEAD") && isGoogleVerificationPath(url.pathname)) {
    return googleVerificationResponse(request.method);
  }

  if (url.pathname === "/api/health") {
    return json({ ok: true, service: "saha-arcade", version: "3.0.0", app: "wishes-wall" });
  }

  if (url.pathname === "/api/config" && request.method === "GET") {
    return json({
      ok: true,
      payments: paymentConfig(env),
      store: storeLinksFromEnv(env),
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
      name: url.searchParams.get("name"),
      handle: url.searchParams.get("handle"),
      platform: url.searchParams.get("platform"),
      recipient: url.searchParams.get("recipient") || url.searchParams.get("to"),
      mode: url.searchParams.get("mode"),
    });
    return json({ ok: true, ...result });
  }

  if (url.pathname === "/api/wishes" && request.method === "POST") {
    const limited = await limit(env, request, "wish-create", 6, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const ipHash = await hashedIp(request);
    const created = await wallStub(env).createWish({
      text: body.text,
      authorName: body.authorName,
      isAnonymous: body.isAnonymous,
      category: body.category,
      theme: body.theme,
      recipientName: body.recipientName,
      recipientHandle: body.recipientHandle,
      recipientPlatform: body.recipientPlatform,
      withReplyCode: body.withReplyCode,
      hintHandle: body.hintHandle,
      hintName: body.hintName,
      hintPhone: body.hintPhone,
      hintUnlock: body.hintUnlock,
      quizQuestion: body.quizQuestion,
      quizAnswer: body.quizAnswer,
      deviceId: request.headers.get("x-device-id") || body.deviceId,
      vipToken: request.headers.get("x-vip-token") || body.vipToken,
      actorKey: `ip:${ipHash}`,
    });
    if (!created.ok) return json({ ok: false, error: created.error }, created.error === "duplicate" ? 409 : 400);
    return json({ ok: true, wish: created.wish, deleteToken: created.deleteToken, total: created.total });
  }

  if (url.pathname === "/api/trend" && request.method === "GET") {
    return json({ ok: true, ...((await wallStub(env).trend()) as object) });
  }

  if (url.pathname === "/api/highlights" && request.method === "GET") {
    return json({ ok: true, ...(await wallStub(env).highlights()) });
  }

  if (url.pathname === "/api/vip" && request.method === "GET") {
    return json({ ok: true, cards: await wallStub(env).listVip() });
  }

  if (url.pathname === "/api/vip/check" && request.method === "POST") {
    const limited = await limit(env, request, "vip-check", 12, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const checked = await wallStub(env).checkCoupon(body.code, couponCodes(env));
    if (!checked.ok) return json({ ok: false, error: checked.error }, 400);
    return json({ ok: true, valid: checked.valid });
  }

  if (url.pathname === "/api/vip/redeem" && request.method === "POST") {
    const limited = await limit(env, request, "vip-redeem", 6, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const redeemed = await wallStub(env).redeemCoupon(body, couponCodes(env));
    if (!redeemed.ok) return json({ ok: false, error: redeemed.error }, 400);
    return json({ ok: true, card: redeemed.card });
  }

  if (url.pathname === "/api/store/redeem" && request.method === "POST") {
    const ipHash = await hashedIp(request);
    const locked = await wallStub(env).failureState("store-redeem", ipHash, REDEEM_FAIL_MAX, REDEEM_FAIL_WINDOW_MS);
    if (!locked.ok) return tooMany(locked.retryAfter);
    const limited = await limit(env, request, "store-redeem", 8, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const redeemed = await wallStub(env).redeemStoreCode({
      code: body.code,
      wishId: body.wishId,
      vipToken: body.vipToken,
    });
    if (!redeemed.ok) {
      if (redeemed.error === "invalid_code" || redeemed.error === "bad_code") {
        await wallStub(env).recordFailure("store-redeem", ipHash);
        const after = await wallStub(env).failureState("store-redeem", ipHash, REDEEM_FAIL_MAX, REDEEM_FAIL_WINDOW_MS);
        if (!after.ok) return tooMany(after.retryAfter);
      }
      return json({ ok: false, error: redeemed.error }, 400);
    }
    return json({
      ok: true,
      perk: redeemed.perk,
      wish: redeemed.wish,
      vipToken: redeemed.vipToken,
      pinsRemaining: redeemed.pinsRemaining,
      message: redeemed.message,
    });
  }

  if (url.pathname === "/api/store/vip" && request.method === "POST") {
    const limited = await limit(env, request, "store-vip", 12, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const used = await wallStub(env).useVipPerk({
      vipToken: request.headers.get("x-vip-token") || body.vipToken,
      wishId: body.wishId,
      action: body.action,
    });
    if (!used.ok) return json({ ok: false, error: used.error }, used.error === "not_found" ? 404 : 400);
    return json({ ok: true, wish: used.wish, pinsRemaining: used.pinsRemaining });
  }

  if ((url.pathname === "/api/store/webhook" || url.pathname === "/api/webhooks/rmz") && request.method === "POST") {
    const limited = await limit(env, request, "store-webhook", 40, 10 * 60_000);
    if (limited) return limited;
    const payload = await readWebhookBody(request);
    if (!payload) return json({ ok: false, error: "bad_body" }, 400);
    const denied = await verifyWebhook(request, env, payload.raw);
    if (denied) return denied;
    const minted = await wallStub(env).handleStoreWebhook({
      requestId: request.headers.get("x-rmz-request-id"),
      body: payload.body,
    });
    if (!minted.ok) return json({ ok: false, error: minted.error }, 400);
    return json(minted);
  }

  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    const secret = configuredSecret(env.ADMIN_SECRET);
    if (!secret) return json({ ok: false, error: "admin_unconfigured" }, 503);
    const locked = await adminLocked(env, request);
    if (locked) return locked;
    const limited = await limit(env, request, "admin-login", 10, 15 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const provided = typeof body.secret === "string" ? body.secret : adminCredential(request);
    if (!provided || !(await secretsMatch(provided, secret))) {
      await recordAdminFailure(env, request, "admin_login_failed");
      const after = await adminLocked(env, request);
      if (after) return after;
      return json({ ok: false, error: "unauthorized" }, 401);
    }
    const session = await signAdminSession(secret, ADMIN_SESSION_TTL_SEC * 1000);
    await wallStub(env).createAdminSession(session.id, session.exp);
    await wallStub(env).audit("admin_login", await hashedIp(request));
    return json({ ok: true }, 200, { "set-cookie": adminSessionCookie(session.token, request, ADMIN_SESSION_TTL_SEC) });
  }

  if (url.pathname === "/api/admin/logout" && request.method === "POST") {
    const secret = configuredSecret(env.ADMIN_SECRET);
    const cookie = parseCookie(request.headers.get("cookie"), ADMIN_COOKIE);
    if (secret && cookie) {
      const claims = await readAdminSession(secret, cookie);
      if (claims) await wallStub(env).revokeAdminSession(claims.n);
    }
    await wallStub(env).audit("admin_logout", await hashedIp(request));
    return json({ ok: true }, 200, { "set-cookie": clearAdminSessionCookie(request) });
  }

  if (url.pathname === "/api/admin/session" && request.method === "GET") {
    const secret = configuredSecret(env.ADMIN_SECRET);
    if (!secret) return json({ ok: true, authenticated: false });
    const provided = adminCredential(request);
    const cookie = parseCookie(request.headers.get("cookie"), ADMIN_COOKIE);
    if (!provided && !cookie) return json({ ok: true, authenticated: false });
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    return json({ ok: true, authenticated: true });
  }

  if (url.pathname === "/api/admin/codes" && request.method === "GET") {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    const limited = await limit(env, request, "admin-read", 30, 10 * 60_000);
    if (limited) return limited;
    return json({ ok: true, ...(await wallStub(env).listCodes(url.searchParams.get("perk"))) });
  }

  if (url.pathname === "/api/admin/codes" && request.method === "POST") {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    const limited = await limit(env, request, "admin-write", 20, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const generated = await wallStub(env).generateCodes({
      perk: body.perk,
      count: body.count,
      expiresAt: body.expiresAt,
      expiresInDays: body.expiresInDays,
      maxUses: body.maxUses,
      source: "admin",
    });
    if (!generated.ok) return json({ ok: false, error: generated.error }, 400);
    await wallStub(env).audit("admin_codes_generated", await hashedIp(request), generated.perk);
    return json({ ok: true, perk: generated.perk, codes: generated.codes, expiresAt: generated.expiresAt });
  }

  if (url.pathname === "/api/admin/codes/revoke" && request.method === "POST") {
    const denied = await requireAdmin(request, env);
    if (denied) return denied;
    const limited = await limit(env, request, "admin-write", 20, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const revoked = await wallStub(env).revokeCodes(body);
    if (!revoked.ok) return json({ ok: false, error: revoked.error }, 400);
    await wallStub(env).audit("admin_codes_revoked", await hashedIp(request), String(revoked.revoked));
    return json({ ok: true, revoked: revoked.revoked });
  }

  if (url.pathname === "/api/support" && request.method === "POST") {
    const limited = await limit(env, request, "support", 6, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const saved = await wallStub(env).support(body.kind, body.text);
    if (!saved.ok) return json({ ok: false, error: saved.error }, 400);
    return json({ ok: true });
  }

  if (url.pathname === "/api/codes/reply" && request.method === "POST") {
    const limited = await limit(env, request, "code-reply", 12, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const created = await wallStub(env).createPrivateReply(body.code, body.text);
    if (!created.ok) return json({ ok: false, error: created.error }, created.error === "not_found" ? 404 : 400);
    return json({ ok: true, reply: created.reply, deleteToken: created.deleteToken });
  }

  if (url.pathname === "/api/codes/inbox" && request.method === "GET") {
    const replies = await wallStub(env).listPrivateReplies(url.searchParams.get("code"));
    if (!replies) return json({ ok: false, error: "not_found" }, 404);
    return json({ ok: true, replies });
  }

  if (url.pathname === "/api/wishes/delete-by-token" && request.method === "POST") {
    const limited = await limit(env, request, "wish-delete", 20, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const deleted = await wallStub(env).deleteWishByToken(deleteTokenFrom(request, body));
    if (!deleted.ok) {
      const status = deleted.error === "not_found" ? 404 : deleted.error === "forbidden" ? 403 : 400;
      return json({ ok: false, error: deleted.error }, status);
    }
    return json({ ok: true, id: deleted.id, total: deleted.total });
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
      const limited = await limit(env, request, "wish-reply", 12, 10 * 60_000);
      if (limited) return limited;
      const body = await readJsonBody(request);
      const created = await wallStub(env).createReply(wishId, {
        text: body.text,
        authorName: body.authorName,
        isAnonymous: body.isAnonymous,
      });
      if (!created.ok) return json({ ok: false, error: created.error }, created.error === "not_found" ? 404 : 400);
      return json({ ok: true, reply: created.reply, deleteToken: created.deleteToken, replyCount: created.replyCount });
    }

    if (replyId && request.method === "POST" && url.searchParams.get("hide") === "1") {
      const limited = await limit(env, request, "wish-reply-hide", 20, 10 * 60_000);
      if (limited) return limited;
      const body = await readJsonBody(request);
      const hidden = await wallStub(env).hideReply(wishId, replyId, deleteTokenFrom(request, body));
      if (!hidden.ok) {
        const status = hidden.error === "not_found" ? 404 : hidden.error === "forbidden" ? 403 : 400;
        return json({ ok: false, error: hidden.error }, status);
      }
      return json({ ok: true, replyCount: hidden.replyCount });
    }

    if (replyId && request.method === "DELETE") {
      const limited = await limit(env, request, "wish-delete", 20, 10 * 60_000);
      if (limited) return limited;
      const body = await readOptionalJsonBody(request);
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
    const limited = await limit(env, request, "wish-like", 40, 10 * 60_000);
    if (limited) return limited;
    const liked = await wallStub(env).likeWish(wishId, `ip:${await hashedIp(request)}`);
    if (!liked.ok) return json({ ok: false, error: liked.error }, 404);
    return json({ ok: true, id: liked.id, likes: liked.likes });
  }

  const hintMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/hint$/);
  if (hintMatch && request.method === "POST") {
    const wishId = decodeURIComponent(hintMatch[1] ?? "");
    if (!isWishId(wishId)) return json({ ok: false, error: "bad_id" }, 400);
    const limited = await limit(env, request, "wish-hint", 20, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const unlocked = await wallStub(env).unlockHint(wishId, body.guess);
    if (!unlocked.ok) {
      const status = unlocked.error === "not_found" ? 404 : unlocked.error === "hint_locked" ? 423 : 400;
      return json({ ok: false, error: unlocked.error }, status);
    }
    return json({ ok: true, matched: unlocked.matched, revealed: unlocked.revealed ?? null });
  }

  const quizMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/quiz$/);
  if (quizMatch && request.method === "POST") {
    const wishId = decodeURIComponent(quizMatch[1] ?? "");
    if (!isWishId(wishId)) return json({ ok: false, error: "bad_id" }, 400);
    const limited = await limit(env, request, "wish-quiz", 20, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const answered = await wallStub(env).answerQuiz(wishId, body.answer);
    if (!answered.ok) return json({ ok: false, error: answered.error }, answered.error === "not_found" ? 404 : 400);
    return json({ ok: true, matched: answered.matched });
  }

  const reportMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/report$/);
  if (reportMatch && request.method === "POST") {
    const wishId = decodeURIComponent(reportMatch[1] ?? "");
    if (!isWishId(wishId)) return json({ ok: false, error: "bad_id" }, 400);
    const limited = await limit(env, request, "wish-report", 12, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const reported = await wallStub(env).report("wish", wishId, body.reason);
    if (!reported.ok) return json({ ok: false, error: reported.error }, 404);
    return json({ ok: true });
  }

  const replyReportMatch = url.pathname.match(/^\/api\/wishes\/([^/]+)\/replies\/([^/]+)\/report$/);
  if (replyReportMatch && request.method === "POST") {
    const wishId = decodeURIComponent(replyReportMatch[1] ?? "");
    const replyId = decodeURIComponent(replyReportMatch[2] ?? "");
    if (!isWishId(wishId) || !isWishId(replyId)) return json({ ok: false, error: "bad_id" }, 400);
    const limited = await limit(env, request, "reply-report", 12, 10 * 60_000);
    if (limited) return limited;
    const body = await readJsonBody(request);
    const reported = await wallStub(env).report("reply", replyId, body.reason);
    if (!reported.ok) return json({ ok: false, error: reported.error }, 404);
    return json({ ok: true });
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
      const limited = await limit(env, request, "wish-delete", 20, 10 * 60_000);
      if (limited) return limited;
      const body = await readOptionalJsonBody(request);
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

  if ((request.method === "GET" || request.method === "HEAD") && isHtmlDocumentPath(url.pathname)) {
    return htmlDocumentResponse(request, env);
  }

  const asset = await env.ASSETS.fetch(request);
  if (url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
    const headers = new Headers(asset.headers);
    headers.set("cache-control", "no-store, max-age=0");
    headers.set("x-robots-tag", "noindex, nofollow");
    return new Response(asset.body, { status: asset.status, statusText: asset.statusText, headers });
  }
  return applyAssetCacheHeaders(asset, url.pathname);
}
