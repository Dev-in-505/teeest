import { DurableObject } from "cloudflare:workers";
import { sanitizeAvatar, type AvatarId } from "../shared/avatars";
import { generateRoomCode, sanitizeName, sanitizeToken } from "../shared/codes";
import { parseJson } from "../shared/protocol";
import { cryptoRng } from "../shared/rng";
import { isGameId, matchQueueKey, normalizeOptions, type GameId, type GameOptions } from "../shared/types";
import type { Env } from "./env";

const STALE_MS = 45_000;

interface QueueAttachment {
  token: string;
  name: string;
  avatar: AvatarId;
  gameId: GameId;
  options: GameOptions;
  joinedAt: number;
  lastSeen: number;
  ready: boolean;
  msgCount: number;
  windowStart: number;
}

function closeSocket(ws: WebSocket, code: number, reason: string): void {
  try {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
  } catch {
    // already closed
  }
}

export class Matchmaker extends DurableObject<Env> {
  private rng = cryptoRng();

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected websocket", { status: 426 });
    }
    const url = new URL(request.url);
    const gameId = url.searchParams.get("game") ?? "";
    if (!isGameId(gameId)) return new Response("Unknown game", { status: 400 });

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    const now = Date.now();
    server.serializeAttachment({
      token: "",
      name: "",
      avatar: "star",
      gameId,
      options: normalizeOptions(gameId, {}),
      joinedAt: now,
      lastSeen: now,
      ready: false,
      msgCount: 0,
      windowStart: now,
    } satisfies QueueAttachment);
    await this.ctx.storage.setAlarm(now + 10_000);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (raw.length > 4000) {
      closeSocket(ws, 4009, "too_large");
      return;
    }
    const current = (ws.deserializeAttachment() as QueueAttachment | null) ?? null;
    if (!current) return;
    const now = Date.now();
    if (now - (current.windowStart ?? now) > 10_000) {
      current.msgCount = 0;
      current.windowStart = now;
    }
    current.msgCount = (current.msgCount ?? 0) + 1;
    ws.serializeAttachment(current);
    if (current.msgCount > 30) {
      closeSocket(ws, 4008, "rate");
      return;
    }

    const data = parseJson(raw);
    if (!data || typeof data !== "object") return;
    const msg = data as Record<string, unknown>;

    if (msg.type === "ping") {
      current.lastSeen = Date.now();
      ws.serializeAttachment(current);
      this.send(ws, { type: "pong", t: typeof msg.t === "number" ? msg.t : undefined });
      return;
    }

    if (msg.type === "cancel") {
      closeSocket(ws, 1000, "cancel");
      await this.sweep();
      return;
    }

    if (msg.type === "hello") {
      const token = sanitizeToken(msg.token);
      if (!token) {
        this.send(ws, { type: "error", code: "bad_token", message: "رمز اللاعب غير صالح" });
        closeSocket(ws, 4001, "bad_token");
        return;
      }
      current.token = token;
      current.name = sanitizeName(msg.name, "لاعب");
      current.avatar = sanitizeAvatar(msg.avatar, "star");
      current.options = normalizeOptions(current.gameId, msg.options ?? current.options);
      current.ready = true;
      current.lastSeen = Date.now();
      ws.serializeAttachment(current);
      this.send(ws, { type: "queued", position: this.readySockets().length });
      await this.tryMatch();
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    closeSocket(ws, code, reason);
    await this.sweep();
  }

  async webSocketError(): Promise<void> {
    await this.sweep();
  }

  async alarm(): Promise<void> {
    await this.sweep();
    await this.tryMatch();
    if (this.ctx.getWebSockets().length > 0) {
      await this.ctx.storage.setAlarm(Date.now() + 10_000);
    }
  }

  private readySockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => {
      const att = ws.deserializeAttachment() as QueueAttachment | null;
      return Boolean(att?.ready && att.token);
    });
  }

  private async sweep(): Promise<void> {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as QueueAttachment | null;
      if (!att || now - att.lastSeen > STALE_MS) {
        closeSocket(ws, 4008, "stale");
      }
    }
  }

  private async tryMatch(): Promise<void> {
    const waiting = this.readySockets();
    const used = new Set<WebSocket>();
    for (let i = 0; i < waiting.length; i++) {
      const a = waiting[i]!;
      if (used.has(a)) continue;
      const attA = a.deserializeAttachment() as QueueAttachment;
      for (let j = i + 1; j < waiting.length; j++) {
        const b = waiting[j]!;
        if (used.has(b)) continue;
        const attB = b.deserializeAttachment() as QueueAttachment;
        if (attA.token === attB.token) continue;
        if (matchQueueKey(attA.gameId, attA.options) !== matchQueueKey(attB.gameId, attB.options)) continue;
        const paired = await this.pair(a, b, attA, attB);
        if (paired) {
          used.add(a);
          used.add(b);
        }
        break;
      }
    }
  }

  private async pair(a: WebSocket, b: WebSocket, attA: QueueAttachment, attB: QueueAttachment): Promise<boolean> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const code = generateRoomCode(this.rng);
      const stub = this.env.GAME_ROOM.get(this.env.GAME_ROOM.idFromName(code));
      const existing = await stub.info();
      if (existing) continue;
      const init = await stub.init({
        code,
        gameId: attA.gameId,
        options: attA.options,
        reserved: [
          { token: attA.token, name: attA.name, avatar: attA.avatar, seat: 0 },
          { token: attB.token, name: attB.name, avatar: attB.avatar, seat: 1 },
        ],
      });
      if (!init.ok) continue;
      this.send(a, { type: "matched", code, seat: 0, gameId: attA.gameId, options: attA.options });
      this.send(b, { type: "matched", code, seat: 1, gameId: attB.gameId, options: attB.options });
      closeSocket(a, 1000, "matched");
      closeSocket(b, 1000, "matched");
      return true;
    }
    this.send(a, { type: "error", code: "pair_failed", message: "تعذر إنشاء الغرفة" });
    this.send(b, { type: "error", code: "pair_failed", message: "تعذر إنشاء الغرفة" });
    return false;
  }

  private send(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // socket gone
    }
  }
}
