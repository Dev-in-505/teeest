import type { AvatarId } from "../shared/avatars";
import type { GameId, GameOptions, Seat } from "../shared/types";
import type { RoomSnapshot, ServerMatchMessage, ServerRoomMessage } from "../shared/protocol";

export function makeToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function roomToken(code: string): string {
  const key = `saha:token:${code}`;
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const token = makeToken();
  sessionStorage.setItem(key, token);
  return token;
}

function wsUrl(path: string): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}${path}`;
}

export async function createRoom(gameId: GameId, options: GameOptions): Promise<{ code: string }> {
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId, options }),
  });
  const data = (await res.json()) as { ok?: boolean; code?: string };
  if (!res.ok || !data.ok || !data.code) throw new Error("create_failed");
  return { code: data.code };
}

export async function lookupRoom(code: string): Promise<{
  code: string;
  gameId: GameId;
  options: GameOptions;
  status: string;
  players: number;
}> {
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`);
  const data = (await res.json()) as {
    ok?: boolean;
    code: string;
    gameId: GameId;
    options: GameOptions;
    status: string;
    players: number;
  };
  if (!res.ok || !data.ok) throw new Error("not_found");
  return data;
}

type RoomHandlers = {
  onWelcome: (you: Seat, snapshot: RoomSnapshot) => void;
  onState: (snapshot: RoomSnapshot) => void;
  onReaction: (from: Seat, emoji?: string, preset?: string) => void;
  onError: (code: string, message: string) => void;
  onStatus: (status: "open" | "reconnecting" | "closed") => void;
};

export class RoomSocket {
  private ws: WebSocket | null = null;
  private closed = false;
  private tries = 0;
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;

  constructor(
    private code: string,
    private token: string,
    private name: string,
    private avatar: AvatarId,
    private handlers: RoomHandlers,
  ) {}

  connect(): void {
    this.closed = false;
    this.open();
  }

  sendMove(move: unknown): void {
    this.send({ type: "move", move });
  }

  rematch(): void {
    this.send({ type: "rematch" });
  }

  react(emoji?: string, preset?: string): void {
    this.send({ type: "react", emoji, preset });
  }

  close(): void {
    this.closed = true;
    if (this.pingTimer) window.clearInterval(this.pingTimer);
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  private open(): void {
    this.handlers.onStatus(this.tries === 0 ? "open" : "reconnecting");
    const ws = new WebSocket(wsUrl(`/ws/room/${this.code}`));
    this.ws = ws;
    ws.addEventListener("open", () => {
      this.tries = 0;
      this.handlers.onStatus("open");
      this.send({ type: "hello", token: this.token, name: this.name, avatar: this.avatar });
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => this.send({ type: "ping", t: Date.now() }), 15000);
    });
    ws.addEventListener("message", (event) => {
      let data: ServerRoomMessage;
      try {
        data = JSON.parse(String(event.data)) as ServerRoomMessage;
      } catch {
        return;
      }
      if (data.type === "welcome") this.handlers.onWelcome(data.you, data.snapshot);
      if (data.type === "state") this.handlers.onState(data.snapshot);
      if (data.type === "reaction") this.handlers.onReaction(data.from, data.emoji, data.preset);
      if (data.type === "error") this.handlers.onError(data.code, data.message);
    });
    ws.addEventListener("close", () => {
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      if (this.closed) {
        this.handlers.onStatus("closed");
        return;
      }
      this.tries += 1;
      if (this.tries > 8) {
        this.handlers.onStatus("closed");
        return;
      }
      this.handlers.onStatus("reconnecting");
      this.reconnectTimer = window.setTimeout(() => this.open(), Math.min(4000, 300 * this.tries));
    });
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }
}

type MatchHandlers = {
  onQueued: () => void;
  onMatched: (code: string, seat: Seat, gameId: GameId, options: GameOptions) => void;
  onError: (message: string) => void;
  onClose: () => void;
};

export class MatchSocket {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private closed = false;

  constructor(
    private gameId: GameId,
    private options: GameOptions,
    private token: string,
    private name: string,
    private avatar: AvatarId,
    private handlers: MatchHandlers,
  ) {}

  connect(): void {
    const params = new URLSearchParams();
    if (this.options.tttMode) params.set("tttMode", this.options.tttMode);
    const qs = params.toString();
    this.ws = new WebSocket(wsUrl(`/ws/match/${this.gameId}${qs ? `?${qs}` : ""}`));
    this.ws.addEventListener("open", () => {
      this.send({ type: "hello", token: this.token, name: this.name, avatar: this.avatar, options: this.options });
      this.pingTimer = window.setInterval(() => this.send({ type: "ping", t: Date.now() }), 12000);
    });
    this.ws.addEventListener("message", (event) => {
      let data: ServerMatchMessage;
      try {
        data = JSON.parse(String(event.data)) as ServerMatchMessage;
      } catch {
        return;
      }
      if (data.type === "queued") this.handlers.onQueued();
      if (data.type === "matched") this.handlers.onMatched(data.code, data.seat, data.gameId, data.options);
      if (data.type === "error") this.handlers.onError(data.message);
    });
    this.ws.addEventListener("close", () => {
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      if (!this.closed) this.handlers.onClose();
    });
  }

  cancel(): void {
    this.closed = true;
    this.send({ type: "cancel" });
    this.ws?.close();
    if (this.pingTimer) window.clearInterval(this.pingTimer);
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }
}
