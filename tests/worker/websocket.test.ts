import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function createRoom(gameId = "tictactoe") {
  const response = await exports.default.fetch("https://saha.test/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${Math.floor(Math.random() * 200) + 1}` },
    body: JSON.stringify({ gameId, options: { tttMode: "infinite" } }),
  });
  expect(response.status).toBe(200);
  return (await response.json()) as { ok: boolean; code: string };
}

function upgradeHeaders(ip: string): HeadersInit {
  return {
    Upgrade: "websocket",
    Connection: "Upgrade",
    "cf-connecting-ip": ip,
  };
}

describe("worker websocket upgrades", () => {
  it("upgrades /ws/room/:code through the main Worker fetch handler", async () => {
    const created = await createRoom();
    const response = await exports.default.fetch(`https://saha.test/ws/room/${created.code}`, {
      headers: upgradeHeaders(`198.51.100.${Math.floor(Math.random() * 200) + 1}`),
    });
    expect(response.status).toBe(101);
    expect(response.webSocket).toBeTruthy();
    response.webSocket!.accept();
    response.webSocket!.close();
  });

  it("upgrades /ws/match/:gameId through the main Worker fetch handler", async () => {
    const response = await exports.default.fetch("https://saha.test/ws/match/connect4", {
      headers: upgradeHeaders(`198.51.100.${Math.floor(Math.random() * 200) + 1}`),
    });
    expect(response.status).toBe(101);
    expect(response.webSocket).toBeTruthy();
    response.webSocket!.accept();
    response.webSocket!.close();
  });

  it("keeps security headers on normal HTTP responses", async () => {
    const health = await exports.default.fetch("https://saha.test/api/health");
    expect(health.status).toBe(200);
    expect(health.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.headers.get("x-frame-options")).toBe("DENY");
    expect(health.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(health.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(health.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });
});
