import { DurableObject } from "cloudflare:workers";
import { sanitizeAvatar, type AvatarId } from "../shared/avatars";
import { isRoomCode, sanitizeName, sanitizeToken } from "../shared/codes";
import {
  applyGameMove,
  createGame,
  gameAlarmAt,
  gameOnAlarm,
  gameWinner,
  viewGame,
  type AnyState,
} from "../shared/games/index";
import { isPreset, isReaction, parseJson, type PublicPlayer, type RoomSnapshot } from "../shared/protocol";
import { cryptoRng } from "../shared/rng";
import { isGameId, normalizeOptions, type GameId, type GameOptions, type Seat, type Winner } from "../shared/types";
import { hubStub } from "./account-hub";
import type { Env } from "./env";

const DISCONNECT_GRACE_MS = 30_000;
const RESERVED_JOIN_MS = 25_000;
const IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const REACTION_GAP_MS = 700;

interface PlayerRecord {
  token: string;
  name: string;
  avatar: AvatarId;
  connected: boolean;
  reserved: boolean;
  userId?: string;
}

interface SocketAttachment {
  token: string;
  seat: Seat;
  userId: string;
  msgCount: number;
  windowStart: number;
}

interface RoomRecord {
  code: string;
  gameId: GameId;
  options: GameOptions;
  createdAt: number;
  updatedAt: number;
  players: [PlayerRecord | null, PlayerRecord | null];
  game: AnyState | null;
  series: [number, number];
  status: "waiting" | "playing" | "finished" | "abandoned";
  rematch: [boolean, boolean];
  winner: Winner;
  disconnectAt: [number | null, number | null];
  joinDeadline: number | null;
  lastReactionAt: [number, number];
  scored: boolean;
  origin: "friend" | "random";
}

export interface RoomInit {
  code: string;
  gameId: GameId;
  options?: GameOptions;
  reserved?: Array<{ token: string; name: string; avatar?: string; seat: Seat }>;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function closeSocket(ws: WebSocket, code: number, reason: string): void {
  try {
    if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code)) ws.close(code, reason);
    else ws.close();
  } catch {
    // already closed
  }
}

export class GameRoom extends DurableObject<Env> {
  private rng = cryptoRng();

  async init(payload: RoomInit): Promise<{ ok: true; code: string } | { ok: false; error: string }> {
    const existing = await this.load();
    if (existing) return { ok: true, code: existing.code };
    if (!isRoomCode(payload.code) || !isGameId(payload.gameId)) return { ok: false, error: "bad_init" };

    const now = Date.now();
    const players: [PlayerRecord | null, PlayerRecord | null] = [null, null];
    if (payload.reserved) {
      for (const entry of payload.reserved) {
        const token = sanitizeToken(entry.token);
        if (!token || (entry.seat !== 0 && entry.seat !== 1)) continue;
        players[entry.seat] = {
          token,
          name: sanitizeName(entry.name, entry.seat === 0 ? "لاعب ١" : "لاعب ٢"),
          avatar: sanitizeAvatar(entry.avatar, entry.seat === 0 ? "falcon" : "lion"),
          connected: false,
          reserved: true,
        };
      }
    }

    const room: RoomRecord = {
      code: payload.code,
      gameId: payload.gameId,
      options: normalizeOptions(payload.gameId, payload.options ?? {}),
      createdAt: now,
      updatedAt: now,
      players,
      game: null,
      series: [0, 0],
      status: "waiting",
      rematch: [false, false],
      winner: null,
      disconnectAt: [null, null],
      joinDeadline: payload.reserved ? now + RESERVED_JOIN_MS : null,
      lastReactionAt: [0, 0],
      scored: false,
      origin: payload.reserved?.length ? "random" : "friend",
    };
    await this.save(room);
    await this.schedule(room);
    try {
      await hubStub(this.env).roomOpened(room.code);
    } catch {
      // presence is best-effort
    }
    return { ok: true, code: room.code };
  }

  async snapshot(): Promise<RoomSnapshot | null> {
    const room = await this.load();
    if (!room) return null;
    return this.toSnapshot(room, null);
  }

  async info(): Promise<{
    code: string;
    gameId: GameId;
    options: GameOptions;
    status: RoomRecord["status"];
    players: number;
  } | null> {
    const room = await this.load();
    if (!room) return null;
    return {
      code: room.code,
      gameId: room.gameId,
      options: room.options,
      status: room.status,
      players: room.players.filter(Boolean).length,
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      const room = await this.load();
      if (!room) return json({ ok: false, error: "not_found" }, 404);
      return json({ ok: true, room: this.publicInfo(room) });
    }

    const room = await this.load();
    if (!room || room.status === "abandoned") {
      return json({ ok: false, error: "not_found" }, 404);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    let userId = "";
    try {
      const session = await hubStub(this.env).resolveSession(request.headers.get("Cookie"));
      if (session) userId = session.id;
    } catch {
      userId = "";
    }
    server.serializeAttachment({ token: "", seat: 0, userId, msgCount: 0, windowStart: Date.now() } satisfies SocketAttachment);
    void url;
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const raw = typeof message === "string" ? message : new TextDecoder().decode(message);
    if (raw.length > 4000) {
      closeSocket(ws, 4009, "too_large");
      return;
    }
    const attachmentNow = (ws.deserializeAttachment() as SocketAttachment | null) ?? {
      token: "",
      seat: 0 as Seat,
      userId: "",
      msgCount: 0,
      windowStart: Date.now(),
    };
    const now = Date.now();
    if (now - attachmentNow.windowStart > 10_000) {
      attachmentNow.msgCount = 0;
      attachmentNow.windowStart = now;
    }
    attachmentNow.msgCount += 1;
    ws.serializeAttachment(attachmentNow);
    if (attachmentNow.msgCount > 40) {
      closeSocket(ws, 4008, "rate");
      return;
    }

    const data = parseJson(raw);
    if (!data || typeof data !== "object") {
      this.send(ws, { type: "error", code: "bad_message", message: "رسالة غير صالحة" });
      return;
    }
    const msg = data as Record<string, unknown>;
    const room = await this.load();
    if (!room) {
      this.send(ws, { type: "error", code: "not_found", message: "الغرفة غير موجودة" });
      closeSocket(ws, 4004, "not_found");
      return;
    }

    await this.tick(room);

    if (msg.type === "ping") {
      this.send(ws, { type: "pong", t: typeof msg.t === "number" ? msg.t : undefined });
      return;
    }

    if (msg.type === "hello") {
      await this.handleHello(ws, room, msg);
      return;
    }

    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    if (!attachment?.token) {
      this.send(ws, { type: "error", code: "unauth", message: "سجّل دخولك أولاً" });
      return;
    }

    if (msg.type === "move") {
      await this.handleMove(ws, room, attachment.seat, msg.move);
      return;
    }
    if (msg.type === "rematch") {
      await this.handleRematch(room, attachment.seat);
      return;
    }
    if (msg.type === "react") {
      await this.handleReact(room, attachment.seat, msg.emoji, msg.preset);
      return;
    }

    this.send(ws, { type: "error", code: "unknown", message: "طلب غير معروف" });
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    closeSocket(ws, code, reason);
    await this.handleGone(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleGone(ws);
  }

  async alarm(): Promise<void> {
    const room = await this.load();
    if (!room) return;
    await this.tick(room);
    await this.schedule(room);
  }

  private async handleHello(ws: WebSocket, room: RoomRecord, msg: Record<string, unknown>): Promise<void> {
    const token = sanitizeToken(msg.token);
    if (!token) {
      this.send(ws, { type: "error", code: "bad_token", message: "رمز اللاعب غير صالح" });
      closeSocket(ws, 4001, "bad_token");
      return;
    }

    const existingSeat = this.seatForToken(room, token);
    let seat: Seat;
    if (existingSeat !== null) {
      seat = existingSeat;
    } else {
      const open = room.players[0] === null ? 0 : room.players[1] === null ? 1 : null;
      if (open === null) {
        this.send(ws, { type: "error", code: "room_full", message: "الغرفة ممتلئة" });
        closeSocket(ws, 4003, "room_full");
        return;
      }
      seat = open;
      room.players[seat] = {
        token,
        name: sanitizeName(msg.name, seat === 0 ? "لاعب ١" : "لاعب ٢"),
        avatar: sanitizeAvatar(msg.avatar, seat === 0 ? "falcon" : "lion"),
        connected: true,
        reserved: false,
        userId: (ws.deserializeAttachment() as SocketAttachment | null)?.userId || undefined,
      };
    }

    const player = room.players[seat]!;
    player.connected = true;
    player.reserved = false;
    if (typeof msg.name === "string") player.name = sanitizeName(msg.name, player.name);
    if (msg.avatar !== undefined) player.avatar = sanitizeAvatar(msg.avatar, player.avatar);
    const helloUser = (ws.deserializeAttachment() as SocketAttachment | null)?.userId;
    if (helloUser) player.userId = helloUser;
    room.disconnectAt[seat] = null;

    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) continue;
      const att = other.deserializeAttachment() as SocketAttachment | null;
      if (att?.token === token) closeSocket(other, 4000, "replaced");
    }

    const prev = (ws.deserializeAttachment() as SocketAttachment | null) ?? {
      token: "",
      seat,
      userId: "",
      msgCount: 0,
      windowStart: Date.now(),
    };
    ws.serializeAttachment({ ...prev, token, seat } satisfies SocketAttachment);
    this.maybeStart(room);
    room.updatedAt = Date.now();
    await this.save(room);
    this.send(ws, { type: "welcome", you: seat, snapshot: this.toSnapshot(room, seat) });
    this.broadcast(room, ws);
    await this.schedule(room);
  }

  private async handleMove(ws: WebSocket, room: RoomRecord, seat: Seat, move: unknown): Promise<void> {
    if (room.status !== "playing" || !room.game) {
      this.send(ws, { type: "error", code: "not_playing", message: "المباراة لم تبدأ" });
      return;
    }
    const result = applyGameMove(room.gameId, room.game, seat, move, Date.now(), this.rng);
    if (!result.ok) {
      this.send(ws, { type: "error", code: result.error, message: "حركة غير مسموحة" });
      return;
    }
    room.game = result.state;
    const justFinished = this.settleIfNeeded(room);
    room.updatedAt = Date.now();
    await this.save(room);
    if (justFinished) await this.persistProgress(room);
    this.broadcast(room);
    await this.schedule(room);
  }

  private async handleRematch(room: RoomRecord, seat: Seat): Promise<void> {
    if (room.status !== "finished") return;
    if (!room.players[0]?.connected || !room.players[1]?.connected) return;
    room.rematch[seat] = true;
    if (room.rematch[0] && room.rematch[1]) {
      room.game = createGame(room.gameId, room.options, this.rng, Date.now());
      room.status = "playing";
      room.winner = null;
      room.rematch = [false, false];
      room.scored = false;
    }
    room.updatedAt = Date.now();
    await this.save(room);
    this.broadcast(room);
    await this.schedule(room);
  }

  private async handleReact(room: RoomRecord, seat: Seat, emoji: unknown, preset: unknown): Promise<void> {
    const reaction = isReaction(emoji) ? emoji : undefined;
    const phrase = isPreset(preset) ? preset : undefined;
    if (!reaction && !phrase) return;
    const now = Date.now();
    if (now - room.lastReactionAt[seat] < REACTION_GAP_MS) return;
    room.lastReactionAt[seat] = now;
    await this.save(room);
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { type: "reaction", from: seat, emoji: reaction, preset: phrase });
    }
  }

  private async handleGone(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as SocketAttachment | null;
    const room = await this.load();
    if (!room || !attachment?.token) return;
    const stillHere = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const att = other.deserializeAttachment() as SocketAttachment | null;
      return att?.token === attachment.token;
    });
    if (stillHere) return;
    const seat = this.seatForToken(room, attachment.token);
    if (seat === null) return;
    const player = room.players[seat];
    if (!player) return;
    player.connected = false;
    room.disconnectAt[seat] = Date.now() + DISCONNECT_GRACE_MS;
    room.updatedAt = Date.now();
    await this.save(room);
    this.broadcast(room);
    await this.schedule(room);
  }

  private maybeStart(room: RoomRecord): void {
    if (room.status !== "waiting") return;
    if (!room.players[0] || !room.players[1]) return;
    if (!room.players[0].connected || !room.players[1].connected) return;
    room.game = createGame(room.gameId, room.options, this.rng, Date.now());
    room.status = "playing";
    room.joinDeadline = null;
    room.winner = null;
    room.scored = false;
  }

  private settleIfNeeded(room: RoomRecord): boolean {
    if (!room.game || room.status !== "playing") return false;
    const winner = gameWinner(room.gameId, room.game);
    if (winner === null) return false;
    room.status = "finished";
    room.winner = winner;
    room.rematch = [false, false];
    if (!room.scored) {
      if (winner === 0) room.series[0] += 1;
      if (winner === 1) room.series[1] += 1;
      room.scored = true;
      return true;
    }
    return false;
  }

  private async persistProgress(room: RoomRecord): Promise<void> {
    const winner = room.winner;
    if (winner === null) return;
    for (const seat of [0, 1] as const) {
      const player = room.players[seat];
      if (!player?.userId) continue;
      const result = winner === "draw" ? "draw" : winner === seat ? "win" : "loss";
      try {
        await hubStub(this.env).recordMatch(player.userId, { gameId: room.gameId, result, mode: room.origin });
      } catch {
        // keep the match playable even if account persistence fails
      }
    }
  }

  private async tick(room: RoomRecord): Promise<void> {
    const now = Date.now();
    let changed = false;

    if (room.game && room.status === "playing") {
      const alarmAt = gameAlarmAt(room.gameId, room.game);
      if (alarmAt !== null && now >= alarmAt) {
        room.game = gameOnAlarm(room.gameId, room.game, now, this.rng);
        if (this.settleIfNeeded(room)) await this.persistProgress(room);
        changed = true;
      }
    }

    if (room.joinDeadline !== null && now >= room.joinDeadline && room.status === "waiting") {
      const missing = !room.players[0]?.connected || !room.players[1]?.connected;
      if (missing) {
        room.status = "abandoned";
        changed = true;
        try {
          await hubStub(this.env).roomClosed(room.code);
        } catch {
          // ignore
        }
      }
    }

    for (const seat of [0, 1] as const) {
      const deadline = room.disconnectAt[seat];
      if (deadline !== null && now >= deadline && room.players[seat] && !room.players[seat]!.connected) {
        if (room.status === "playing") {
          room.status = "finished";
          room.winner = seat === 0 ? 1 : 0;
          if (!room.scored) {
            room.series[room.winner] += 1;
            room.scored = true;
            await this.persistProgress(room);
          }
        } else if (room.status === "waiting" && room.players[0] && room.players[1]) {
          room.status = "abandoned";
          try {
            await hubStub(this.env).roomClosed(room.code);
          } catch {
            // ignore
          }
        }
        room.disconnectAt[seat] = null;
        changed = true;
      }
    }

    if (now - room.updatedAt > IDLE_TTL_MS) {
      room.status = "abandoned";
      changed = true;
      try {
        await hubStub(this.env).roomClosed(room.code);
      } catch {
        // ignore
      }
    }

    if (changed) {
      room.updatedAt = now;
      await this.save(room);
      this.broadcast(room);
    }
  }

  private async schedule(room: RoomRecord): Promise<void> {
    const times: number[] = [];
    if (room.game && room.status === "playing") {
      const alarmAt = gameAlarmAt(room.gameId, room.game);
      if (alarmAt !== null) times.push(alarmAt);
    }
    if (room.joinDeadline !== null) times.push(room.joinDeadline);
    for (const deadline of room.disconnectAt) if (deadline !== null) times.push(deadline);
    times.push(room.updatedAt + IDLE_TTL_MS);
    const next = Math.min(...times);
    await this.ctx.storage.setAlarm(next);
  }

  private seatForToken(room: RoomRecord, token: string): Seat | null {
    if (room.players[0]?.token === token) return 0;
    if (room.players[1]?.token === token) return 1;
    return null;
  }

  private publicInfo(room: RoomRecord) {
    return {
      code: room.code,
      gameId: room.gameId,
      options: room.options,
      status: room.status,
      players: room.players.filter(Boolean).length,
    };
  }

  private toSnapshot(room: RoomRecord, seat: Seat | null): RoomSnapshot {
    const players: [PublicPlayer | null, PublicPlayer | null] = [
      room.players[0]
        ? { seat: 0, name: room.players[0].name, avatar: room.players[0].avatar ?? "falcon", connected: room.players[0].connected }
        : null,
      room.players[1]
        ? { seat: 1, name: room.players[1].name, avatar: room.players[1].avatar ?? "lion", connected: room.players[1].connected }
        : null,
    ];
    return {
      code: room.code,
      gameId: room.gameId,
      options: room.options,
      status: room.status,
      players,
      you: seat,
      series: [room.series[0], room.series[1]],
      rematch: [room.rematch[0], room.rematch[1]],
      winner: room.winner,
      game: room.game ? viewGame(room.gameId, room.game, seat) : null,
      serverNow: Date.now(),
    };
  }

  private broadcast(room: RoomRecord, except?: WebSocket): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (except && ws === except) continue;
      const att = ws.deserializeAttachment() as SocketAttachment | null;
      if (!att?.token) continue;
      this.send(ws, { type: "state", snapshot: this.toSnapshot(room, att.seat) });
    }
  }

  private send(ws: WebSocket, payload: unknown): void {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // socket gone
    }
  }

  private async load(): Promise<RoomRecord | null> {
    const room = (await this.ctx.storage.get<RoomRecord>("room")) ?? null;
    if (room && room.origin !== "random") room.origin = "friend";
    return room;
  }

  private async save(room: RoomRecord): Promise<void> {
    await this.ctx.storage.put("room", room);
  }
}
