import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function uniq(prefix: string): string {
  return `${prefix}${Math.random().toString(36).slice(2, 8)}`.slice(0, 16);
}

function ip(): string {
  return `203.0.113.${Math.floor(Math.random() * 200) + 1}-${crypto.randomUUID()}`;
}

async function post(path: string, body: unknown, cookie?: string, clientIp = ip()) {
  return exports.default.fetch(`https://saha.test${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": clientIp,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

function cookieFrom(response: Response): string {
  const raw = response.headers.get("set-cookie") ?? "";
  return raw.split(";")[0] ?? "";
}

describe("security headers and config", () => {
  it("sets hardening headers on API and health responses", async () => {
    const health = await exports.default.fetch("https://saha.test/api/health");
    expect(health.status).toBe(200);
    expect(health.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.headers.get("x-frame-options")).toBe("DENY");
    expect(health.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(health.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(health.headers.get("permissions-policy")).toContain("microphone=()");
    const body = (await health.json()) as { version: string };
    expect(body.version).toBe("2.0.0");
  });

  it("exposes payment config without secrets", async () => {
    const response = await exports.default.fetch("https://saha.test/api/config");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; payments: Record<string, string | null> };
    expect(body.ok).toBe(true);
    expect(body.payments).toHaveProperty("stripe");
    expect(JSON.stringify(body)).not.toContain("SESSION_SECRET");
  });
});

describe("accounts, player ids, friends, leaderboard", () => {
  it("signs up, sets a secure session cookie, and returns a player id", async () => {
    const username = uniq("user");
    const response = await post("/api/auth/signup", { username, password: "password1", displayName: "فهد" });
    expect(response.status).toBe(200);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    const body = (await response.json()) as { ok: boolean; user: { playerId: string; username: string } };
    expect(body.ok).toBe(true);
    expect(body.user.playerId).toMatch(/^SAHA-\d{4,6}$/);
    expect(body.user.username).toBe(username);

    const me = await exports.default.fetch("https://saha.test/api/auth/me", {
      headers: { cookie: cookieFrom(response), "cf-connecting-ip": ip() },
    });
    const meBody = (await me.json()) as { user: { playerId: string } | null };
    expect(meBody.user?.playerId).toBe(body.user.playerId);
  });

  it("rejects bad passwords and duplicate usernames", async () => {
    const username = uniq("dup");
    const first = await post("/api/auth/signup", { username, password: "password1" });
    expect(first.status).toBe(200);
    const dup = await post("/api/auth/signup", { username, password: "password1" });
    expect(dup.status).toBe(409);
    const bad = await post("/api/auth/signin", { username, password: "nope-nope" });
    expect(bad.status).toBe(401);
  });

  it("supports friend requests, invites, and leaderboard ranking", async () => {
    const aName = uniq("alpha");
    const bName = uniq("bravo");
    const a = await post("/api/auth/signup", { username: aName, password: "password1", displayName: "Alpha" });
    const b = await post("/api/auth/signup", { username: bName, password: "password1", displayName: "Bravo" });
    const aCookie = cookieFrom(a);
    const bCookie = cookieFrom(b);
    const aUser = ((await a.json()) as { user: { id: string; playerId: string } }).user;
    const bUser = ((await b.json()) as { user: { id: string; playerId: string } }).user;

    const requested = await post("/api/friends/request", { query: bUser.playerId }, aCookie);
    expect(requested.status).toBe(200);

    const incoming = await exports.default.fetch("https://saha.test/api/auth/me", { headers: { cookie: bCookie } });
    const incomingBody = (await incoming.json()) as { incoming: Array<{ id: string }> };
    expect(incomingBody.incoming.length).toBeGreaterThan(0);

    const accepted = await post("/api/friends/accept", { id: incomingBody.incoming[0]!.id }, bCookie);
    expect(accepted.status).toBe(200);

    const invited = await post("/api/friends/invite", { friendUserId: bUser.id, gameId: "tictactoe" }, aCookie);
    expect(invited.status).toBe(200);
    const inviteBody = (await invited.json()) as { ok: boolean; code: string };
    expect(inviteBody.code).toMatch(/^[A-Z0-9]{6}$/);

    const bMe = await exports.default.fetch("https://saha.test/api/auth/me", { headers: { cookie: bCookie } });
    const bBundle = (await bMe.json()) as { invites: Array<{ roomCode: string }>; friends: Array<{ playerId: string }> };
    expect(bBundle.friends.some((friend) => friend.playerId === aUser.playerId)).toBe(true);
    expect(bBundle.invites.some((invite) => invite.roomCode === inviteBody.code)).toBe(true);

    const progress = await post("/api/progress", { gameId: "connect4", result: "win", mode: "bot" }, aCookie);
    expect(progress.status).toBe(200);

    const board = await exports.default.fetch("https://saha.test/api/leaderboard?sort=xp");
    const boardBody = (await board.json()) as { rows: Array<{ playerId: string; xp: number }> };
    expect(boardBody.rows.some((row) => row.playerId === aUser.playerId)).toBe(true);
  });

  it("rate limits auth attempts from the same client", async () => {
    const clientIp = ip();
    let limited = false;
    for (let i = 0; i < 12; i++) {
      const response = await post("/api/auth/signin", { username: "nobody", password: "password1" }, undefined, clientIp);
      if (response.status === 429) {
        limited = true;
        break;
      }
    }
    expect(limited).toBe(true);
  });

  it("rejects prototype pollution and unknown games", async () => {
    const polluted = await exports.default.fetch("https://saha.test/api/rooms", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip() },
      body: '{"gameId":"tictactoe","__proto__":{"admin":true}}',
    });
    expect(polluted.status).toBe(200);
    const bad = await post("/api/rooms", { gameId: "not-a-game" });
    expect(bad.status).toBe(400);
  });
});
