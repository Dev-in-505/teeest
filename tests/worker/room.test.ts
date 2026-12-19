import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function createRoom(gameId = "tictactoe") {
  const response = await exports.default.fetch("https://saha.test/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gameId, options: { tttMode: "infinite" } }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { ok: boolean; code: string };
}

function waitForMessage(ws: WebSocket, predicate: (data: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), 4000);
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(String(event.data)) as Record<string, unknown>;
      if (predicate(data)) {
        clearTimeout(timer);
        resolve(data);
      }
    });
  });
}

async function openRoom(code: string, token: string, name: string) {
  const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromName(code));
  const response = await stub.fetch("https://saha.test/ws", { headers: { Upgrade: "websocket" } });
  expect(response.status).toBe(101);
  const ws = response.webSocket;
  expect(ws).toBeTruthy();
  ws!.accept();
  const welcome = waitForMessage(ws!, (data) => data.type === "welcome" || data.type === "error");
  ws!.send(JSON.stringify({ type: "hello", token, name, avatar: "falcon" }));
  const message = await welcome;
  return { ws: ws!, message };
}

describe("worker http", () => {
  it("reports health", async () => {
    const response = await exports.default.fetch("https://saha.test/api/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    const body = (await response.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });

  it("creates a room and rejects unknown codes", async () => {
    const created = await createRoom();
    expect(created.ok).toBe(true);
    expect(created.code).toMatch(/^[A-Z0-9]{6}$/);

    const found = await exports.default.fetch(`https://saha.test/api/rooms/${created.code}`);
    expect(found.status).toBe(200);

    const missing = await exports.default.fetch("https://saha.test/api/rooms/ZZZZZZ");
    expect(missing.status).toBe(404);

    const bad = await exports.default.fetch("https://saha.test/api/rooms/NOPE");
    expect(bad.status).toBe(400);
  });
});

describe("game room durable object", () => {
  it("starts a match when two players join and accepts a legal move", async () => {
    const created = await createRoom("tictactoe");
    const host = await openRoom(created.code, "hosttoken1", "فهد");
    expect(host.message.type).toBe("welcome");

    const guestReady = openRoom(created.code, "guesttoken", "سارة");
    const guest = await guestReady;
    expect(guest.message.type).toBe("welcome");

    const started = await waitForMessage(host.ws, (data) => {
      const snapshot = data.snapshot as { status?: string } | undefined;
      return data.type === "state" && snapshot?.status === "playing";
    });
    const snapshot = started.snapshot as { status: string; players: Array<{ name: string } | null> };
    expect(snapshot.status).toBe("playing");

    const afterMove = waitForMessage(host.ws, (data) => {
      const game = (data.snapshot as { game?: { board?: Array<number | null> } } | undefined)?.game;
      return data.type === "state" && game?.board?.[0] === 0;
    });
    host.ws.send(JSON.stringify({ type: "move", move: { cell: 0 } }));
    const moved = await afterMove;
    const game = (moved.snapshot as { game: { board: Array<number | null>; turn: number } }).game;
    expect(game.board[0]).toBe(0);
    expect(game.turn).toBe(1);

    host.ws.close();
    guest.ws.close();
  });

  it("rejects a third player", async () => {
    const created = await createRoom("connect4");
    const a = await openRoom(created.code, "playeraaa", "A");
    const b = await openRoom(created.code, "playerbbb", "B");
    const c = await openRoom(created.code, "playerccc", "C");
    expect(c.message.type).toBe("error");
    expect(c.message.code).toBe("room_full");
    a.ws.close();
    b.ws.close();
    c.ws.close();
  });
});

describe("matchmaker", () => {
  it("pairs two queued players into a room", async () => {
    const stub = env.MATCHMAKER.get(env.MATCHMAKER.idFromName("connect4"));
    const open = async (token: string) => {
      const response = await stub.fetch("https://saha.test/ws?game=connect4", { headers: { Upgrade: "websocket" } });
      const ws = response.webSocket!;
      ws.accept();
      return ws;
    };
    const a = await open("matchaaa1");
    const b = await open("matchbbb2");
    const matchedA = waitForMessage(a, (data) => data.type === "matched");
    const matchedB = waitForMessage(b, (data) => data.type === "matched");
    a.send(JSON.stringify({ type: "hello", token: "matchaaa1", name: "A", avatar: "lion" }));
    b.send(JSON.stringify({ type: "hello", token: "matchbbb2", name: "B", avatar: "cat" }));
    const [ma, mb] = await Promise.all([matchedA, matchedB]);
    expect(ma.code).toBe(mb.code);
    expect(ma.gameId).toBe("connect4");
    a.close();
    b.close();
  });
});
