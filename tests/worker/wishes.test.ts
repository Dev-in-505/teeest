import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

function ip(): string {
  return `203.0.113.${Math.floor(Math.random() * 200) + 1}-${crypto.randomUUID()}`;
}

async function post(path: string, body: unknown, clientIp = ip()) {
  return exports.default.fetch(`https://saha.test${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "cf-connecting-ip": clientIp,
    },
    body: JSON.stringify(body),
  });
}

async function get(path: string, clientIp = ip()) {
  return exports.default.fetch(`https://saha.test${path}`, {
    headers: { "cf-connecting-ip": clientIp },
  });
}

async function del(path: string, token?: string, clientIp = ip()) {
  return exports.default.fetch(`https://saha.test${path}`, {
    method: "DELETE",
    headers: {
      "cf-connecting-ip": clientIp,
      ...(token ? { "x-delete-token": token } : {}),
    },
  });
}

describe("security headers and config", () => {
  it("sets hardening headers and reports wishes-wall health", async () => {
    const health = await get("/api/health");
    expect(health.status).toBe(200);
    expect(health.headers.get("x-content-type-options")).toBe("nosniff");
    expect(health.headers.get("x-frame-options")).toBe("DENY");
    expect(health.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(health.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(health.headers.get("permissions-policy")).toContain("microphone=()");
    expect(health.headers.get("strict-transport-security")).toContain("max-age=31536000");
    expect(health.headers.get("strict-transport-security")).toContain("preload");
    expect(health.headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(health.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(health.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(health.headers.get("content-security-policy")).not.toContain("unsafe-eval");
    const body = (await health.json()) as { version: string; app: string; service: string };
    expect(body.version).toBe("3.0.0");
    expect(body.app).toBe("wishes-wall");
    expect(body.service).toBe("saha-arcade");
  });

  it("exposes payment config without secrets", async () => {
    const response = await get("/api/config");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; payments: Record<string, string | null>; developer: { x: string } };
    expect(body.ok).toBe(true);
    expect(body.payments).toHaveProperty("stripe");
    expect(body.developer.x).toContain("x.com/plhkla");
    expect(JSON.stringify(body)).not.toContain("SESSION_SECRET");
    expect(JSON.stringify(body)).not.toContain("ADMIN_SECRET");
    expect(JSON.stringify(body)).not.toContain("STORE_WEBHOOK_SECRET");
    expect(body).toHaveProperty("store");
  });
});

describe("wishes wall", () => {
  it("seeds starter wishes and lists totals", async () => {
    const response = await get("/api/wishes");
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; total: number; wishes: Array<{ text: string }>; totalLikes: number };
    expect(body.ok).toBe(true);
    expect(body.total).toBeGreaterThanOrEqual(4);
    expect(body.wishes.length).toBeGreaterThanOrEqual(4);
    expect(body.totalLikes).toBeGreaterThanOrEqual(0);
  });

  it("posts anonymous and named wishes and updates the total", async () => {
    const before = (await (await get("/api/wishes")).json()) as { total: number };
    const anonymous = await post("/api/wishes", {
      text: "أتمنى لك يوماً خفيفاً وجميلاً",
      isAnonymous: true,
      category: "wish",
      theme: "emerald",
    });
    expect(anonymous.status).toBe(200);
    const anonBody = (await anonymous.json()) as { wish: { isAnonymous: boolean; authorName: string | null }; deleteToken: string; total: number };
    expect(anonBody.wish.isAnonymous).toBe(true);
    expect(anonBody.wish.authorName).toBeNull();
    expect(anonBody.deleteToken).toMatch(/^[a-f0-9]{64}$/);
    expect(anonBody.total).toBe(before.total + 1);

    const named = await post("/api/wishes", {
      text: "رسالة خاصة من الاختبار للاسم الظاهر",
      isAnonymous: false,
      authorName: "سارة",
      category: "message",
      theme: "gold",
    });
    const namedBody = (await named.json()) as { wish: { isAnonymous: boolean; authorName: string | null }; total: number };
    expect(namedBody.wish.isAnonymous).toBe(false);
    expect(namedBody.wish.authorName).toBe("سارة");
    expect(namedBody.total).toBe(before.total + 2);
  });

  it("searches, filters by category, and sorts popular wishes", async () => {
    const marker = `بحثفريد${crypto.randomUUID().slice(0, 8)}`;
    await post("/api/wishes", { text: `رسالة ${marker} للبحث`, isAnonymous: false, authorName: "فهد", category: "advice", theme: "sky" });
    const search = (await (await get(`/api/wishes?q=${encodeURIComponent(marker)}`)).json()) as { filteredTotal: number; wishes: Array<{ text: string }> };
    expect(search.filteredTotal).toBeGreaterThanOrEqual(1);
    expect(search.wishes.some((wish) => wish.text.includes(marker))).toBe(true);

    const filtered = (await (await get("/api/wishes?category=prayer")).json()) as { wishes: Array<{ category: string }> };
    expect(filtered.wishes.every((wish) => wish.category === "prayer")).toBe(true);

    const popular = await get("/api/wishes?sort=popular");
    expect(popular.status).toBe(200);
  });

  it("stores an optional recipient and finds letters by name", async () => {
    const marker = `مستلم${crypto.randomUUID().slice(0, 6)}`;
    const created = await post("/api/wishes", {
      text: "رسالة مهدأة لاسم يمكن البحث عنه",
      recipientName: marker,
      category: "message",
      theme: "gold",
    });
    expect(created.status).toBe(200);
    const body = (await created.json()) as { wish: { recipientName: string } };
    expect(body.wish.recipientName).toBe(marker);
    const found = (await (await get(`/api/wishes?name=${encodeURIComponent(marker)}`)).json()) as {
      filteredTotal: number;
      wishes: Array<{ recipientName: string }>;
    };
    expect(found.filteredTotal).toBeGreaterThanOrEqual(1);
    expect(found.wishes.some((wish) => wish.recipientName === marker)).toBe(true);
  });

  it("finds letters by Arabic-normalized recipient and username modes", async () => {
    const created = await post("/api/wishes", {
      text: "رسالة لاسم عربي يحتاج تطبيعاً للبحث",
      recipientName: "أحمَد",
      recipientHandle: "Nora_22",
      category: "message",
    });
    expect(created.status).toBe(200);
    const byName = (await (await get(`/api/wishes?recipient=${encodeURIComponent("احمد")}&mode=name`)).json()) as {
      filteredTotal: number;
      wishes: Array<{ recipientName: string }>;
    };
    expect(byName.filteredTotal).toBeGreaterThanOrEqual(1);
    expect(byName.wishes.some((wish) => wish.recipientName === "أحمَد")).toBe(true);

    const byUser = (await (await get(`/api/wishes?recipient=${encodeURIComponent("@nora_22")}&mode=username`)).json()) as {
      filteredTotal: number;
      wishes: Array<{ recipientHandle: string }>;
    };
    expect(byUser.filteredTotal).toBeGreaterThanOrEqual(1);
    expect(byUser.wishes.some((wish) => wish.recipientHandle === "Nora_22")).toBe(true);

    const legacy = (await (await get(`/api/wishes?name=${encodeURIComponent("احمد")}`)).json()) as {
      wishes: Array<{ recipientName: string }>;
    };
    expect(legacy.wishes.some((wish) => wish.recipientName === "أحمَد")).toBe(true);
  });

  it("creates a private reply code and accepts a coded reply", async () => {
    const created = (await (
      await post("/api/wishes", { text: "رسالة برمز للرد الخاص", withReplyCode: true, recipientName: "فهد" })
    ).json()) as { wish: { replyCode: string | null } };
    expect(created.wish.replyCode).toMatch(/^[A-Z]{4}-[0-9]{4}$/);
    const reply = await post("/api/codes/reply", { code: created.wish.replyCode, text: "رد خاص لصاحب الرمز" });
    expect(reply.status).toBe(200);
    const inbox = await get(`/api/codes/inbox?code=${encodeURIComponent(created.wish.replyCode || "")}`);
    expect(inbox.status).toBe(200);
    const inboxBody = (await inbox.json()) as { replies: Array<{ text: string }> };
    expect(inboxBody.replies.some((item) => item.text.includes("رد خاص"))).toBe(true);
  });

  it("likes a wish, returns a random wish, and fetches by id", async () => {
    const created = (await (await post("/api/wishes", { text: "أمنية للتفاعل والعشوائية", category: "wish", theme: "rose" })).json()) as {
      wish: { id: string; likes: number };
    };
    const liked = await post(`/api/wishes/${created.wish.id}/like`, {});
    expect(liked.status).toBe(200);
    const likeBody = (await liked.json()) as { likes: number };
    expect(likeBody.likes).toBeGreaterThanOrEqual(1);

    const fetched = (await (await get(`/api/wishes/${created.wish.id}`)).json()) as { wish: { id: string } };
    expect(fetched.wish.id).toBe(created.wish.id);

    const random = await get("/api/wishes/random");
    expect(random.status).toBe(200);
    const randomBody = (await random.json()) as { wish: { id: string } };
    expect(randomBody.wish.id).toBeTruthy();
    const nextRandom = await get(`/api/wishes/random?exclude=${created.wish.id}`);
    expect(nextRandom.status).toBe(200);
    const nextBody = (await nextRandom.json()) as { wish: { id: string } };
    expect(nextBody.wish.id).not.toBe(created.wish.id);
  });

  it("rejects invalid wishes and rate limits noisy posters", async () => {
    const short = await post("/api/wishes", { text: "لا", category: "wish" });
    expect(short.status).toBe(400);
    const badCategory = await post("/api/wishes", { text: "نص صالح للرفض", category: "spam" });
    expect(badCategory.status).toBe(400);

    const noisyIp = ip();
    let lastStatus = 0;
    for (let i = 0; i < 7; i++) {
      const response = await post("/api/wishes", { text: `رسالة حد المعدل رقم ${i} للنص`, category: "thought" }, noisyIp);
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });

  it("deletes a wish with a valid token and rejects a bad token", async () => {
    const created = (await (await post("/api/wishes", { text: "رسالة قابلة للحذف من صاحبها", category: "message" })).json()) as {
      wish: { id: string };
      deleteToken: string;
      total: number;
    };
    const forbidden = await del(`/api/wishes/${created.wish.id}`, "a".repeat(64));
    expect(forbidden.status).toBe(403);

    const reply = await post(`/api/wishes/${created.wish.id}/replies`, { text: "رد سيُحذف مع الرسالة", isAnonymous: true });
    expect(reply.status).toBe(200);

    const deleted = await del(`/api/wishes/${created.wish.id}`, created.deleteToken);
    expect(deleted.status).toBe(200);
    const deletedBody = (await deleted.json()) as { ok: boolean; total: number };
    expect(deletedBody.ok).toBe(true);
    expect(deletedBody.total).toBe(created.total - 1);

    const missing = await get(`/api/wishes/${created.wish.id}`);
    expect(missing.status).toBe(404);
    const replies = await get(`/api/wishes/${created.wish.id}/replies`);
    expect(replies.status).toBe(404);
  });

  it("posts, lists, and deletes replies", async () => {
    const created = (await (await post("/api/wishes", { text: "رسالة مفتوحة للردود اللطيفة", category: "thought" })).json()) as {
      wish: { id: string };
    };
    const posted = await post(`/api/wishes/${created.wish.id}/replies`, {
      text: "رد جميل من الاختبار",
      isAnonymous: false,
      authorName: "ماجد",
    });
    expect(posted.status).toBe(200);
    const replyBody = (await posted.json()) as { reply: { id: string; authorName: string | null }; deleteToken: string; replyCount: number };
    expect(replyBody.reply.authorName).toBe("ماجد");
    expect(replyBody.replyCount).toBeGreaterThanOrEqual(1);

    const listed = (await (await get(`/api/wishes/${created.wish.id}/replies`)).json()) as { replies: Array<{ id: string }> };
    expect(listed.replies.some((reply) => reply.id === replyBody.reply.id)).toBe(true);

    const wall = (await (await get(`/api/wishes/${created.wish.id}`)).json()) as { wish: { replyCount: number } };
    expect(wall.wish.replyCount).toBeGreaterThanOrEqual(1);

    const badDelete = await del(`/api/wishes/${created.wish.id}/replies/${replyBody.reply.id}`, "b".repeat(64));
    expect(badDelete.status).toBe(403);
    const goodDelete = await del(`/api/wishes/${created.wish.id}/replies/${replyBody.reply.id}`, replyBody.deleteToken);
    expect(goodDelete.status).toBe(200);
  });
});

const ADMIN = "test-admin-secret-maktoub";
const WEBHOOK = "test-webhook-secret-maktoub";

async function admin(path: string, init: RequestInit = {}) {
  return exports.default.fetch(`https://saha.test${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${ADMIN}`,
      "cf-connecting-ip": ip(),
      ...(init.headers || {}),
    },
  });
}

async function hmacHex(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("store codes, RMZ webhook, and smart wall", () => {
  it("rejects admin generation without auth and validates batch input", async () => {
    const denied = await post("/api/admin/codes", { perk: "pin", count: 2 });
    expect(denied.status).toBe(401);
    const bad = await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "pin", count: 0 }) });
    expect(bad.status).toBe(400);
    const tooMany = await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "gold", count: 2 }) });
    expect(tooMany.status).toBe(400);
  });

  it("batch-generates codes, redeems pin and royal perks, and rejects reuse", async () => {
    const generated = await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "pin", count: 2, maxUses: 1 }) });
    expect(generated.status).toBe(200);
    const pinBody = (await generated.json()) as { codes: string[]; perk: string };
    expect(pinBody.codes).toHaveLength(2);
    expect(pinBody.codes[0]).toMatch(/^MKT-PIN-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    const created = (await (await post("/api/wishes", { text: `رسالة للتثبيت ${crypto.randomUUID()}`, category: "message" })).json()) as {
      wish: { id: string };
    };
    const redeem = await post("/api/store/redeem", { code: pinBody.codes[0]!.toLowerCase(), wishId: created.wish.id });
    expect(redeem.status).toBe(200);
    const redeemBody = (await redeem.json()) as { ok: boolean; perk: string; wish: { isPinned: boolean } };
    expect(redeemBody.ok).toBe(true);
    expect(redeemBody.perk).toBe("pin");
    expect(redeemBody.wish.isPinned).toBe(true);

    const reused = await post("/api/store/redeem", { code: pinBody.codes[0], wishId: created.wish.id });
    expect(reused.status).toBe(400);
    const invalid = await post("/api/store/redeem", { code: "MKT-PIN-ZZZZ-ZZZZ", wishId: created.wish.id });
    expect(invalid.status).toBe(400);

    const listed = (await (await get("/api/wishes?limit=10")).json()) as { wishes: Array<{ id: string; isPinned: boolean }> };
    expect(listed.wishes[0]?.id).toBe(created.wish.id);
    expect(listed.wishes[0]?.isPinned).toBe(true);

    const royalGen = (await (await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "royal", count: 1 }) })).json()) as {
      codes: string[];
    };
    const royalWish = (await (await post("/api/wishes", { text: `بطاقة ملكية ${crypto.randomUUID()}`, category: "wish" })).json()) as {
      wish: { id: string };
    };
    const royal = await post("/api/store/redeem", { code: royalGen.codes[0], wishId: royalWish.wish.id });
    expect(royal.status).toBe(200);
    const royalBody = (await royal.json()) as { wish: { isRoyal: boolean } };
    expect(royalBody.wish.isRoyal).toBe(true);
  });

  it("issues a VIP pass and rejects a second use of the same code", async () => {
    const generated = (await (await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "vip", count: 1 }) })).json()) as {
      codes: string[];
    };
    const redeem = await post("/api/store/redeem", { code: generated.codes[0] });
    expect(redeem.status).toBe(200);
    const body = (await redeem.json()) as { perk: string; vipToken: string };
    expect(body.perk).toBe("vip");
    expect(body.vipToken).toContain(".");
    const reused = await post("/api/store/redeem", { code: generated.codes[0] });
    expect(reused.status).toBe(400);
  });

  it("mints a webhook code once per RMZ request id and accepts HMAC signatures", async () => {
    const payload = JSON.stringify({ perk: "seal" });
    const signature = await hmacHex(WEBHOOK, payload);
    const requestId = `rmz-${crypto.randomUUID()}`;
    const first = await exports.default.fetch("https://saha.test/api/webhooks/rmz", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        signature,
        "x-rmz-webhooks": "1.2",
        "x-rmz-request-id": requestId,
        "cf-connecting-ip": ip(),
      },
      body: payload,
    });
    expect(first.status).toBe(200);
    const minted = (await first.json()) as { ok: boolean; code: string; perk: string; expiresAt: number | null };
    expect(minted.ok).toBe(true);
    expect(minted.perk).toBe("seal");
    expect(minted.code).toMatch(/^MKT-SEAL-/);

    const retry = await exports.default.fetch("https://saha.test/api/store/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        signature,
        "x-rmz-request-id": requestId,
        "cf-connecting-ip": ip(),
      },
      body: payload,
    });
    expect(retry.status).toBe(200);
    const again = (await retry.json()) as { code: string; duplicate?: boolean };
    expect(again.code).toBe(minted.code);
    expect(again.duplicate).toBe(true);

    const shared = await exports.default.fetch("https://saha.test/api/store/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-store-webhook-secret": WEBHOOK,
        "cf-connecting-ip": ip(),
      },
      body: JSON.stringify({ perk: "vip" }),
    });
    expect(shared.status).toBe(200);

    const badSig = await exports.default.fetch("https://saha.test/api/webhooks/rmz", {
      method: "POST",
      headers: { "content-type": "application/json", signature: "00".repeat(32), "cf-connecting-ip": ip() },
      body: payload,
    });
    expect(badSig.status).toBe(401);
  });

  it("acknowledges RMZ inventory codes without minting extras and blocks duplicate posts", async () => {
    const generated = (await (await admin("/api/admin/codes", { method: "POST", body: JSON.stringify({ perk: "pin", count: 1 }) })).json()) as {
      codes: string[];
    };
    const order = {
      event: "order.created",
      data: {
        id: 88001,
        current_status: 4,
        items: [
          {
            quantity: 1,
            item: { name: "تثبيت الرسالة في الأعلى", type: "code" },
            codes: [{ code: generated.codes[0], is_used: true }],
          },
        ],
        status: { status: 4 },
      },
    };
    const raw = JSON.stringify(order);
    const signature = await hmacHex(WEBHOOK, raw);
    const response = await exports.default.fetch("https://saha.test/api/webhooks/rmz", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        signature,
        "x-rmz-request-id": "88001-a",
        "cf-connecting-ip": ip(),
      },
      body: raw,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { code: string };
    expect(body.code).toBe(generated.codes[0]);

    const text = `نص مكرر للحارس ${crypto.randomUUID()}`;
    const first = await post("/api/wishes", { text, category: "thought" }, "dup-ip-1");
    expect(first.status).toBe(200);
    const second = await post("/api/wishes", { text, category: "thought" }, "dup-ip-1");
    expect(second.status).toBe(409);
  });
});
