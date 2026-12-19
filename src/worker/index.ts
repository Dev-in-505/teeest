import { generateRoomCode, isRoomCode, normalizeRoomCode } from "../shared/codes";
import { cryptoRng } from "../shared/rng";
import { isGameId, normalizeOptions } from "../shared/types";
import type { Env } from "./env";
import { GameRoom } from "./room";
import { Matchmaker } from "./matchmaker";

export { GameRoom, Matchmaker };

const rng = cryptoRng();

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const data = (await request.json()) as unknown;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return json({ ok: true, service: "saha-arcade", now: Date.now() });
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const body = await readBody(request);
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

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
