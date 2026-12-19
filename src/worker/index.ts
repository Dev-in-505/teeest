import { generateRoomCode, isRoomCode, normalizeRoomCode } from "../shared/codes";
import {
  SESSION_COOKIE,
  publicPaymentUrl,
  publicStcPayInfo,
  type PaymentConfig,
} from "../shared/accounts";
import { cryptoRng } from "../shared/rng";
import { isGameId, normalizeOptions } from "../shared/types";
import { AccountHub, hubStub } from "./account-hub";
import type { Env } from "./env";
import { GameRoom } from "./room";
import { Matchmaker } from "./matchmaker";
import { applySecurityHeaders, clientIp, isolateRateLimit } from "./security";
import { clearSessionCookie, parseCookie, readJsonBody, sessionCookie } from "./validate";

export { GameRoom, Matchmaker, AccountHub };

const rng = cryptoRng();
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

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

async function currentUser(request: Request, env: Env) {
  return hubStub(env).resolveSession(request.headers.get("Cookie"));
}

async function requireUser(request: Request, env: Env) {
  const user = await currentUser(request, env);
  if (!user) return { user: null, error: json({ ok: false, error: "unauth" }, 401) };
  return { user, error: null };
}

async function limit(env: Env, request: Request, bucket: string, max: number, windowMs: number): Promise<boolean> {
  const ip = clientIp(request);
  if (!isolateRateLimit(`${bucket}:${ip}`, max, windowMs)) return false;
  return hubStub(env).rateLimit(`${bucket}:${ip}`, max, windowMs);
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
    return json({ ok: true, service: "saha-arcade", version: "2.0.0", now: Date.now() });
  }

  if (url.pathname === "/api/config" && request.method === "GET") {
    return json({ ok: true, payments: paymentConfig(env), developer: { nameAr: "ابو قحط", nameEn: "Abu Qaht", x: "https://x.com/plhkla?s=11" } });
  }

  if (url.pathname === "/api/presence" && request.method === "GET") {
    const stats = await hubStub(env).presenceStats();
    return json({ ok: true, ...stats });
  }

  if (url.pathname === "/api/presence/heartbeat" && request.method === "POST") {
    if (!(await limit(env, request, "heartbeat", 30, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const user = await currentUser(request, env);
    const body = await readJsonBody(request);
    const guestId = typeof body.guestId === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(body.guestId) ? `guest:${body.guestId}` : null;
    if (user && guestId) await hubStub(env).dropPresence(guestId);
    await hubStub(env).heartbeat(user?.id ?? guestId ?? `guest:${clientIp(request)}`);
    const stats = await hubStub(env).presenceStats();
    return json({ ok: true, ...stats });
  }

  if (url.pathname === "/api/leaderboard" && request.method === "GET") {
    const rows = await hubStub(env).leaderboard(url.searchParams.get("sort"));
    return json({ ok: true, rows });
  }

  if (url.pathname === "/api/auth/signup" && request.method === "POST") {
    if (!(await limit(env, request, "auth", 8, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const result = await hubStub(env).signup({
      username: body.username,
      password: body.password,
      displayName: body.displayName,
      avatar: body.avatar,
    });
    if (!result.ok) return json({ ok: false, error: result.error }, result.error === "username_taken" ? 409 : 400);
    return json({ ok: true, user: result.user }, 200, { "set-cookie": sessionCookie(result.cookieValue, request, SESSION_MAX_AGE) });
  }

  if (url.pathname === "/api/auth/signin" && request.method === "POST") {
    if (!(await limit(env, request, "auth", 8, 10 * 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const result = await hubStub(env).signin({ username: body.username, password: body.password });
    if (!result.ok) return json({ ok: false, error: result.error }, 401);
    return json({ ok: true, user: result.user }, 200, { "set-cookie": sessionCookie(result.cookieValue, request, SESSION_MAX_AGE) });
  }

  if (url.pathname === "/api/auth/signout" && request.method === "POST") {
    await hubStub(env).signout(request.headers.get("Cookie"));
    return json({ ok: true }, 200, { "set-cookie": clearSessionCookie(request) });
  }

  if (url.pathname === "/api/auth/me" && request.method === "GET") {
    const user = await currentUser(request, env);
    if (!user) return json({ ok: true, user: null });
    const bundle = await hubStub(env).meBundle(user.id);
    return json({ ok: true, ...bundle });
  }

  if (url.pathname === "/api/auth/profile" && request.method === "PATCH") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const body = await readJsonBody(request);
    const updated = await hubStub(env).updateProfile(auth.user.id, { displayName: body.displayName, avatar: body.avatar });
    if ("error" in updated) return json({ ok: false, error: updated.error }, 401);
    return json({ ok: true, user: updated });
  }

  if (url.pathname === "/api/progress" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    if (!(await limit(env, request, "progress", 20, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    if (body.mode !== "bot") return json({ ok: false, error: "bad_mode" }, 400);
    const recorded = await hubStub(env).recordMatch(auth.user.id, { gameId: body.gameId, result: body.result, mode: "bot" });
    if ("error" in recorded) return json({ ok: false, error: recorded.error }, 400);
    return json({ ok: true, ...recorded });
  }

  if (url.pathname === "/api/friends/search" && request.method === "GET") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const rows = await hubStub(env).searchPlayers(auth.user.id, url.searchParams.get("q"));
    return json({ ok: true, rows });
  }

  if (url.pathname === "/api/friends/request" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    if (!(await limit(env, request, "friends", 20, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const result = await hubStub(env).requestFriend(auth.user.id, body.query);
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true });
  }

  if (url.pathname === "/api/friends/accept" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const body = await readJsonBody(request);
    const result = await hubStub(env).respondFriend(auth.user.id, body.id, true);
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true });
  }

  if (url.pathname === "/api/friends/decline" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const body = await readJsonBody(request);
    const result = await hubStub(env).respondFriend(auth.user.id, body.id, false);
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true });
  }

  if (url.pathname === "/api/friends/remove" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const body = await readJsonBody(request);
    const result = await hubStub(env).removeFriend(auth.user.id, body.id);
    if (!result.ok) return json({ ok: false, error: result.error }, 400);
    return json({ ok: true });
  }

  if (url.pathname === "/api/friends/invite" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    if (!(await limit(env, request, "invite", 12, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const gameId = typeof body.gameId === "string" ? body.gameId : "";
    if (!isGameId(gameId)) return json({ ok: false, error: "bad_game" }, 400);
    const options = normalizeOptions(gameId, body.options);
    let code = "";
    for (let attempt = 0; attempt < 8; attempt++) {
      const next = generateRoomCode(rng);
      const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(next));
      const existing = await stub.info();
      if (existing) continue;
      const init = await stub.init({ code: next, gameId, options });
      if (init.ok) {
        code = next;
        break;
      }
    }
    if (!code) return json({ ok: false, error: "create_failed" }, 500);
    const invited = await hubStub(env).createInvite(auth.user.id, body.friendUserId, code, gameId);
    if (!invited.ok) return json({ ok: false, error: invited.error }, 400);
    return json({ ok: true, code, gameId, options, invite: invited.invite });
  }

  if (url.pathname === "/api/invites/dismiss" && request.method === "POST") {
    const auth = await requireUser(request, env);
    if (!auth.user) return auth.error!;
    const body = await readJsonBody(request);
    await hubStub(env).dismissInvite(auth.user.id, body.id);
    return json({ ok: true });
  }

  if (url.pathname === "/api/rooms" && request.method === "POST") {
    if (!(await limit(env, request, "rooms", 20, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const body = await readJsonBody(request);
    const gameId = typeof body.gameId === "string" ? body.gameId : "";
    if (!isGameId(gameId)) return json({ ok: false, error: "bad_game" }, 400);
    const options = normalizeOptions(gameId, body.options);

    for (let attempt = 0; attempt < 8; attempt++) {
      const code = generateRoomCode(rng);
      const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
      const existing = await stub.info();
      if (existing) continue;
      const init = await stub.init({ code, gameId, options });
      if (init.ok) return json({ ok: true, code, gameId, options });
    }
    return json({ ok: false, error: "create_failed" }, 500);
  }

  const roomApi = url.pathname.match(/^\/api\/rooms\/([^/]+)$/);
  if (roomApi && request.method === "GET") {
    const code = normalizeRoomCode(decodeURIComponent(roomApi[1] ?? ""));
    if (!isRoomCode(code)) return json({ ok: false, error: "bad_code" }, 400);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
    const snapshot = await stub.info();
    if (!snapshot || snapshot.status === "abandoned") return json({ ok: false, error: "not_found" }, 404);
    return json({
      ok: true,
      code: snapshot.code,
      gameId: snapshot.gameId,
      options: snapshot.options,
      status: snapshot.status,
      players: snapshot.players,
    });
  }

  const roomWs = url.pathname.match(/^\/ws\/room\/([^/]+)$/);
  if (roomWs) {
    if (!(await limit(env, request, "ws", 40, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const code = normalizeRoomCode(decodeURIComponent(roomWs[1] ?? ""));
    if (!isRoomCode(code)) return json({ ok: false, error: "bad_code" }, 400);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ ok: false, error: "expected_websocket" }, 426);
    }
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
    const snapshot = await stub.info();
    if (!snapshot || snapshot.status === "abandoned") return json({ ok: false, error: "not_found" }, 404);
    return stub.fetch(request);
  }

  const matchWs = url.pathname.match(/^\/ws\/match\/([^/]+)$/);
  if (matchWs) {
    if (!(await limit(env, request, "ws", 40, 60_000))) return json({ ok: false, error: "rate_limited" }, 429);
    const gameId = decodeURIComponent(matchWs[1] ?? "");
    if (!isGameId(gameId)) return json({ ok: false, error: "bad_game" }, 400);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ ok: false, error: "expected_websocket" }, 426);
    }
    const options = normalizeOptions(gameId, {
      tttMode: url.searchParams.get("tttMode") === "classic" ? "classic" : "infinite",
    });
    const key = gameId === "tictactoe" ? `tictactoe:${options.tttMode}` : gameId;
    const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName(key));
    const forward = new URL(request.url);
    forward.searchParams.set("game", gameId);
    return stub.fetch(new Request(forward, request));
  }

  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) {
    return json({ ok: false, error: "not_found" }, 404);
  }

  void parseCookie(request.headers.get("Cookie"), SESSION_COOKIE);
  return env.ASSETS.fetch(request);
}
