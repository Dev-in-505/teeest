import { DurableObject } from "cloudflare:workers";
import {
  WISH_WALL_NAME,
  categoryFromQuery,
  isHintUnlock,
  isSocialPlatform,
  isWishCategory,
  isWishTheme,
  likePattern,
  makeReplyCode,
  normalizeGuess,
  normalizeReplyCode,
  parseLimit,
  parseOffset,
  sanitizeAuthorName,
  sanitizeCategory,
  sanitizeHandle,
  sanitizeHintValue,
  sanitizePhone,
  sanitizePlatform,
  sanitizeQuizText,
  sanitizeRecipientName,
  sanitizeReplyText,
  sanitizeReportReason,
  sanitizeSearchQuery,
  sanitizeSort,
  sanitizeSupportText,
  sanitizeTheme,
  sanitizeWishText,
  startOfUtcDay,
  type HintUnlock,
  type PrivateReply,
  type PublicReply,
  type PublicWish,
  type SocialPlatform,
  type TrendName,
  type VipCard,
  type WishCategory,
  type WishListResult,
  type WishSort,
  type WishTheme,
} from "../shared/wishes";
import { randomHex, randomId, sha256Hex, timingSafeEqual } from "./crypto";
import type { Env } from "./env";

interface WishRow extends Record<string, SqlStorageValue> {
  id: string;
  text: string;
  author_name: string | null;
  is_anonymous: number;
  category: string;
  theme: string;
  likes: number;
  created_at: number;
  delete_token_hash: string;
  reply_count: number;
  recipient_name: string;
  recipient_handle: string;
  recipient_platform: string;
  reply_code: string | null;
  hint_unlock: string | null;
  hint_available_at: number | null;
  hint_handle_hash: string | null;
  hint_name_hash: string | null;
  hint_phone_hash: string | null;
  hint_handle: string | null;
  hint_name: string | null;
  hint_phone: string | null;
  quiz_question: string | null;
  quiz_answer_hash: string | null;
  hidden: number;
  device_hash: string | null;
}

interface ReplyRow extends Record<string, SqlStorageValue> {
  id: string;
  wish_id: string;
  text: string;
  author_name: string | null;
  is_anonymous: number;
  delete_token_hash: string;
  created_at: number;
  hidden: number;
}

interface PrivateReplyRow extends Record<string, SqlStorageValue> {
  id: string;
  wish_id: string;
  reply_code: string;
  text: string;
  created_at: number;
  delete_token_hash: string;
}

interface CountRow extends Record<string, SqlStorageValue> {
  n: number;
}

interface RateRow extends Record<string, SqlStorageValue> {
  count: number;
  reset_at: number;
}

interface ColumnRow extends Record<string, SqlStorageValue> {
  name: string;
}

interface TrendRow extends Record<string, SqlStorageValue> {
  name: string;
  count: number;
}

interface RankRow extends Record<string, SqlStorageValue> {
  name: string;
  count: number;
  captured_at: number;
}

interface VipRow extends Record<string, SqlStorageValue> {
  id: string;
  name: string;
  handle: string;
  platform: string;
  message: string;
  created_at: number;
  expires_at: number;
}

const STARTER_WISHES: Array<{
  text: string;
  category: WishCategory;
  theme: WishTheme;
  recipient: string;
}> = [
  {
    text: "أتمنى لكم أياماً هادئة، وقلوباً مطمئنة، وفرحاً يصل بلا استئذان.",
    category: "wish",
    theme: "emerald",
    recipient: "",
  },
  {
    text: "شكراً لكل من مرّ من هنا وترك كلمة طيبة. الكلمة الحلوة تبقى أطول مما نظن.",
    category: "message",
    theme: "gold",
    recipient: "سارة",
  },
  {
    text: "اللهم ارزقنا راحة البال، وتيسير الأمور، وقلوباً لا تعرف إلا الخير.",
    category: "prayer",
    theme: "sky",
    recipient: "",
  },
  {
    text: "الكلمة الطيبة صدقة، حتى لو كانت قصيرة. اكتبها اليوم لمن تحب.",
    category: "advice",
    theme: "violet",
    recipient: "نورة",
  },
];

function asWish(row: WishRow): PublicWish {
  const hidden = Boolean(row.hidden);
  return {
    id: row.id,
    text: hidden ? "حُجبت هذه الرسالة بعد مراجعة البلاغات." : row.text,
    authorName: row.is_anonymous ? null : row.author_name,
    isAnonymous: Boolean(row.is_anonymous),
    category: row.category as WishCategory,
    theme: row.theme as WishTheme,
    likes: Number(row.likes) || 0,
    replyCount: Number(row.reply_count) || 0,
    createdAt: Number(row.created_at) || 0,
    recipientName: row.recipient_name || "",
    recipientHandle: row.recipient_handle || "",
    recipientPlatform: isSocialPlatform(row.recipient_platform) ? row.recipient_platform : "",
    replyCode: row.reply_code || null,
    hasHint: Boolean(row.hint_handle_hash || row.hint_name_hash || row.hint_phone_hash),
    hintUnlock: isHintUnlock(row.hint_unlock) ? row.hint_unlock : null,
    hintAvailableAt: row.hint_available_at ? Number(row.hint_available_at) : null,
    quizQuestion: row.quiz_question || null,
    hidden,
  };
}

function asReply(row: ReplyRow): PublicReply {
  return {
    id: row.id,
    wishId: row.wish_id,
    text: row.hidden ? "أُخفي هذا الرد." : row.text,
    authorName: row.is_anonymous ? null : row.author_name,
    isAnonymous: Boolean(row.is_anonymous),
    createdAt: Number(row.created_at) || 0,
    hidden: Boolean(row.hidden),
  };
}

const WISH_SELECT = `
  SELECT
    w.id,
    w.text,
    w.author_name,
    w.is_anonymous,
    w.category,
    w.theme,
    w.likes,
    w.created_at,
    w.delete_token_hash,
    w.recipient_name,
    w.recipient_handle,
    w.recipient_platform,
    w.reply_code,
    w.hint_unlock,
    w.hint_available_at,
    w.hint_handle_hash,
    w.hint_name_hash,
    w.hint_phone_hash,
    w.hint_handle,
    w.hint_name,
    w.hint_phone,
    w.quiz_question,
    w.quiz_answer_hash,
    w.hidden,
    w.device_hash,
    (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id AND IFNULL(r.hidden, 0) = 0) AS reply_count
  FROM wishes w
`;

export class WishWall extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
      await this.seedIfEmpty();
    });
  }

  private migrate(): void {
    this.ctx.storage.sql.exec(`PRAGMA foreign_keys = ON`);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS wishes (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        author_name TEXT,
        is_anonymous INTEGER NOT NULL,
        category TEXT NOT NULL,
        theme TEXT NOT NULL,
        likes INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        delete_token_hash TEXT NOT NULL
      )
    `);
    this.ensureColumn("wishes", "recipient_name", `ALTER TABLE wishes ADD COLUMN recipient_name TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn("wishes", "recipient_handle", `ALTER TABLE wishes ADD COLUMN recipient_handle TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn("wishes", "recipient_platform", `ALTER TABLE wishes ADD COLUMN recipient_platform TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn("wishes", "reply_code", `ALTER TABLE wishes ADD COLUMN reply_code TEXT`);
    this.ensureColumn("wishes", "hint_unlock", `ALTER TABLE wishes ADD COLUMN hint_unlock TEXT`);
    this.ensureColumn("wishes", "hint_available_at", `ALTER TABLE wishes ADD COLUMN hint_available_at INTEGER`);
    this.ensureColumn("wishes", "hint_handle_hash", `ALTER TABLE wishes ADD COLUMN hint_handle_hash TEXT`);
    this.ensureColumn("wishes", "hint_name_hash", `ALTER TABLE wishes ADD COLUMN hint_name_hash TEXT`);
    this.ensureColumn("wishes", "hint_phone_hash", `ALTER TABLE wishes ADD COLUMN hint_phone_hash TEXT`);
    this.ensureColumn("wishes", "hint_handle", `ALTER TABLE wishes ADD COLUMN hint_handle TEXT`);
    this.ensureColumn("wishes", "hint_name", `ALTER TABLE wishes ADD COLUMN hint_name TEXT`);
    this.ensureColumn("wishes", "hint_phone", `ALTER TABLE wishes ADD COLUMN hint_phone TEXT`);
    this.ensureColumn("wishes", "quiz_question", `ALTER TABLE wishes ADD COLUMN quiz_question TEXT`);
    this.ensureColumn("wishes", "quiz_answer_hash", `ALTER TABLE wishes ADD COLUMN quiz_answer_hash TEXT`);
    this.ensureColumn("wishes", "hidden", `ALTER TABLE wishes ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn("wishes", "device_hash", `ALTER TABLE wishes ADD COLUMN device_hash TEXT`);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS wish_replies (
        id TEXT PRIMARY KEY,
        wish_id TEXT NOT NULL,
        text TEXT NOT NULL,
        author_name TEXT,
        is_anonymous INTEGER NOT NULL,
        delete_token_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (wish_id) REFERENCES wishes(id) ON DELETE CASCADE
      )
    `);
    this.ensureColumn("wish_replies", "hidden", `ALTER TABLE wish_replies ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0`);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS wish_likes (
        wish_id TEXT NOT NULL,
        liker_key TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (wish_id, liker_key),
        FOREIGN KEY (wish_id) REFERENCES wishes(id) ON DELETE CASCADE
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        reset_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS private_replies (
        id TEXT PRIMARY KEY,
        wish_id TEXT NOT NULL,
        reply_code TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        delete_token_hash TEXT NOT NULL,
        FOREIGN KEY (wish_id) REFERENCES wishes(id) ON DELETE CASCADE
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        text TEXT NOT NULL,
        created_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS vip_cards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        handle TEXT NOT NULL,
        platform TEXT NOT NULL,
        message TEXT NOT NULL,
        coupon_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS used_coupons (
        coupon_hash TEXT PRIMARY KEY,
        used_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS trend_ranks (
        name TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        captured_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_created ON wishes(created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_likes ON wishes(likes DESC, created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_category ON wishes(category)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_recipient ON wishes(recipient_name)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_handle ON wishes(recipient_handle)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_code ON wishes(reply_code)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_replies_wish ON wish_replies(wish_id, created_at ASC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_private_code ON private_replies(reply_code, created_at ASC)`);
  }

  private ensureColumn(table: string, column: string, alterSql: string): void {
    const columns = this.ctx.storage.sql.exec<ColumnRow>(`PRAGMA table_info(${table})`).toArray();
    if (!columns.some((entry) => entry.name === column)) {
      this.ctx.storage.sql.exec(alterSql);
    }
  }

  private async seedIfEmpty(): Promise<void> {
    const count = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes`).one().n;
    if (count > 0) return;
    const now = Date.now();
    for (const [index, starter] of STARTER_WISHES.entries()) {
      const tokenHash = await sha256Hex(randomHex(32));
      this.ctx.storage.sql.exec(
        `INSERT INTO wishes (id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash, recipient_name)
         VALUES (?, ?, NULL, 1, ?, ?, ?, ?, ?, ?)`,
        randomId(),
        starter.text,
        starter.category,
        starter.theme,
        3 + index,
        now - (STARTER_WISHES.length - index) * 60_000,
        tokenHash,
        starter.recipient,
      );
    }
  }

  rateLimit(key: string, max: number, windowMs: number, now = Date.now()): boolean {
    const row = this.ctx.storage.sql.exec<RateRow>(`SELECT count, reset_at FROM rate_limits WHERE key = ?`, key).toArray()[0];
    if (!row || now >= row.reset_at) {
      this.ctx.storage.sql.exec(
        `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(key) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
        key,
        now + windowMs,
      );
      return true;
    }
    if (row.count >= max) return false;
    this.ctx.storage.sql.exec(`UPDATE rate_limits SET count = count + 1 WHERE key = ?`, key);
    return true;
  }

  stats(): { total: number; totalLikes: number; todayCount: number } {
    const total = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE IFNULL(hidden, 0) = 0`).one().n;
    const totalLikes = this.ctx.storage.sql.exec<CountRow>(`SELECT COALESCE(SUM(likes), 0) AS n FROM wishes WHERE IFNULL(hidden, 0) = 0`).one().n;
    const todayCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE created_at >= ? AND IFNULL(hidden, 0) = 0`, startOfUtcDay())
      .one().n;
    return { total, totalLikes, todayCount };
  }

  list(input: {
    q?: unknown;
    category?: unknown;
    sort?: unknown;
    limit?: unknown;
    offset?: unknown;
    name?: unknown;
    handle?: unknown;
    platform?: unknown;
  }): WishListResult {
    const q = sanitizeSearchQuery(input.q);
    const category = sanitizeCategory(input.category);
    const sort: WishSort = sanitizeSort(input.sort);
    const limit = parseLimit(input.limit);
    const offset = parseOffset(input.offset);
    const { where, params } = this.filters(q, category, input);
    const order = sort === "popular" ? `w.likes DESC, w.created_at DESC` : `w.created_at DESC`;
    const filteredTotal = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes w ${where}`, ...params).one().n;
    const rows = this.ctx.storage.sql
      .exec<WishRow>(`${WISH_SELECT} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, limit, offset)
      .toArray();
    return { ...this.stats(), filteredTotal, wishes: rows.map(asWish) };
  }

  getWish(id: string): PublicWish | null {
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, id).toArray()[0];
    return row ? asWish(row) : null;
  }

  randomWish(excludeId?: string | null): PublicWish | null {
    if (excludeId) {
      const row = this.ctx.storage.sql
        .exec<WishRow>(`${WISH_SELECT} WHERE w.id != ? AND IFNULL(w.hidden, 0) = 0 ORDER BY RANDOM() LIMIT 1`, excludeId)
        .toArray()[0];
      if (row) return asWish(row);
    }
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE IFNULL(w.hidden, 0) = 0 ORDER BY RANDOM() LIMIT 1`).toArray()[0];
    return row ? asWish(row) : null;
  }

  async createWish(input: {
    text: unknown;
    authorName?: unknown;
    isAnonymous?: unknown;
    category?: unknown;
    theme?: unknown;
    recipientName?: unknown;
    recipientHandle?: unknown;
    recipientPlatform?: unknown;
    withReplyCode?: unknown;
    hintHandle?: unknown;
    hintName?: unknown;
    hintPhone?: unknown;
    hintUnlock?: unknown;
    quizQuestion?: unknown;
    quizAnswer?: unknown;
    deviceId?: unknown;
  }): Promise<{ ok: true; wish: PublicWish; deleteToken: string; total: number } | { ok: false; error: string }> {
    const text = sanitizeWishText(input.text);
    if (!text) return { ok: false, error: "bad_text" };
    if (input.category != null && input.category !== "" && !isWishCategory(input.category)) {
      return { ok: false, error: "bad_category" };
    }
    if (input.theme != null && input.theme !== "" && !isWishTheme(input.theme)) {
      return { ok: false, error: "bad_theme" };
    }
    const category = isWishCategory(input.category) ? input.category : "wish";
    const theme = sanitizeTheme(input.theme);
    const isAnonymous = input.isAnonymous !== false && input.isAnonymous !== 0 && input.isAnonymous !== "false";
    const authorName = isAnonymous ? null : sanitizeAuthorName(input.authorName);
    if (!isAnonymous && input.authorName != null && String(input.authorName).trim() && !authorName) {
      return { ok: false, error: "bad_name" };
    }
    const recipientName = sanitizeRecipientName(input.recipientName);
    if (input.recipientName != null && String(input.recipientName).trim() && !recipientName) {
      return { ok: false, error: "bad_recipient" };
    }
    const recipientHandle = sanitizeHandle(input.recipientHandle);
    const recipientPlatform = sanitizePlatform(input.recipientPlatform);
    if ((recipientHandle && !recipientPlatform) || (!recipientHandle && recipientPlatform && input.recipientHandle)) {
      return { ok: false, error: "bad_handle" };
    }

    const hintHandle = input.hintHandle ? sanitizeHandle(input.hintHandle) : "";
    const hintName = input.hintName ? sanitizeHintValue(input.hintName) : null;
    const hintPhone = input.hintPhone ? sanitizePhone(input.hintPhone) : null;
    if (input.hintHandle && !hintHandle) return { ok: false, error: "bad_hint" };
    if (input.hintName && !hintName) return { ok: false, error: "bad_hint" };
    if (input.hintPhone && !hintPhone) return { ok: false, error: "bad_hint" };
    const hasHint = Boolean(hintHandle || hintName || hintPhone);
    const hintUnlock = hasHint ? (isHintUnlock(input.hintUnlock) ? input.hintUnlock : "now") : null;
    const hintAvailableAt = hintUnlock === "day" ? Date.now() + 24 * 60 * 60_000 : hasHint ? Date.now() : null;

    const quizQuestion = input.quizQuestion ? sanitizeQuizText(input.quizQuestion) : null;
    const quizAnswer = input.quizAnswer ? sanitizeQuizText(input.quizAnswer) : null;
    if ((input.quizQuestion || input.quizAnswer) && (!quizQuestion || !quizAnswer)) {
      return { ok: false, error: "bad_quiz" };
    }

    const id = randomId();
    const deleteToken = randomHex(32);
    const deleteTokenHash = await sha256Hex(deleteToken);
    const createdAt = Date.now();
    const replyCode = input.withReplyCode === true || input.withReplyCode === "true" || input.withReplyCode === 1 ? this.uniqueReplyCode() : null;
    const deviceHash = typeof input.deviceId === "string" && input.deviceId ? await sha256Hex(input.deviceId) : null;

    this.ctx.storage.sql.exec(
      `INSERT INTO wishes (
        id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash,
        recipient_name, recipient_handle, recipient_platform, reply_code, hint_unlock, hint_available_at,
        hint_handle_hash, hint_name_hash, hint_phone_hash, hint_handle, hint_name, hint_phone,
        quiz_question, quiz_answer_hash, hidden, device_hash
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      id,
      text,
      authorName,
      isAnonymous ? 1 : 0,
      category,
      theme,
      createdAt,
      deleteTokenHash,
      recipientName,
      recipientHandle,
      recipientPlatform,
      replyCode,
      hintUnlock,
      hintAvailableAt,
      hintHandle ? await sha256Hex(normalizeGuess(hintHandle)) : null,
      hintName ? await sha256Hex(normalizeGuess(hintName)) : null,
      hintPhone ? await sha256Hex(hintPhone) : null,
      hintHandle || null,
      hintName,
      hintPhone,
      quizQuestion,
      quizAnswer ? await sha256Hex(normalizeGuess(quizAnswer)) : null,
      deviceHash,
    );
    const wish = this.getWish(id);
    if (!wish) return { ok: false, error: "create_failed" };
    return { ok: true, wish, deleteToken, total: this.stats().total };
  }

  likeWish(id: string, likerKey: string): { ok: true; id: string; likes: number } | { ok: false; error: string } {
    const wish = this.getWish(id);
    if (!wish) return { ok: false, error: "not_found" };
    const existing = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_likes WHERE wish_id = ? AND liker_key = ?`, id, likerKey)
      .one().n;
    if (existing === 0) {
      this.ctx.storage.sql.exec(`INSERT INTO wish_likes (wish_id, liker_key, created_at) VALUES (?, ?, ?)`, id, likerKey, Date.now());
      this.ctx.storage.sql.exec(`UPDATE wishes SET likes = likes + 1 WHERE id = ?`, id);
    }
    const likes = this.ctx.storage.sql.exec<CountRow>(`SELECT likes AS n FROM wishes WHERE id = ?`, id).one().n;
    return { ok: true, id, likes };
  }

  async deleteWish(id: string, token: unknown): Promise<{ ok: true; id: string; total: number } | { ok: false; error: string }> {
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, id).toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    if (!(await this.tokenMatches(token, row.delete_token_hash))) return { ok: false, error: "forbidden" };
    this.ctx.storage.sql.exec(`DELETE FROM wish_replies WHERE wish_id = ?`, id);
    this.ctx.storage.sql.exec(`DELETE FROM wish_likes WHERE wish_id = ?`, id);
    this.ctx.storage.sql.exec(`DELETE FROM private_replies WHERE wish_id = ?`, id);
    this.ctx.storage.sql.exec(`DELETE FROM wishes WHERE id = ?`, id);
    return { ok: true, id, total: this.stats().total };
  }

  async deleteWishByToken(token: unknown): Promise<{ ok: true; id: string; total: number } | { ok: false; error: string }> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return { ok: false, error: "forbidden" };
    const hash = await sha256Hex(token.toLowerCase());
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.delete_token_hash = ?`, hash).toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    return this.deleteWish(row.id, token);
  }

  listReplies(wishId: string): PublicReply[] | null {
    if (!this.getWish(wishId)) return null;
    return this.ctx.storage.sql
      .exec<ReplyRow>(
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at, IFNULL(hidden, 0) AS hidden
         FROM wish_replies WHERE wish_id = ? ORDER BY created_at ASC`,
        wishId,
      )
      .toArray()
      .map(asReply);
  }

  async createReply(
    wishId: string,
    input: { text: unknown; authorName?: unknown; isAnonymous?: unknown },
  ): Promise<{ ok: true; reply: PublicReply; deleteToken: string; replyCount: number } | { ok: false; error: string }> {
    if (!this.getWish(wishId)) return { ok: false, error: "not_found" };
    const text = sanitizeReplyText(input.text);
    if (!text) return { ok: false, error: "bad_text" };
    const isAnonymous = input.isAnonymous !== false && input.isAnonymous !== 0 && input.isAnonymous !== "false";
    const authorName = isAnonymous ? null : sanitizeAuthorName(input.authorName);
    if (!isAnonymous && input.authorName != null && String(input.authorName).trim() && !authorName) {
      return { ok: false, error: "bad_name" };
    }
    const id = randomId();
    const deleteToken = randomHex(32);
    const deleteTokenHash = await sha256Hex(deleteToken);
    this.ctx.storage.sql.exec(
      `INSERT INTO wish_replies (id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at, hidden)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      id,
      wishId,
      text,
      authorName,
      isAnonymous ? 1 : 0,
      deleteTokenHash,
      Date.now(),
    );
    const reply = this.ctx.storage.sql
      .exec<ReplyRow>(
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at, IFNULL(hidden, 0) AS hidden FROM wish_replies WHERE id = ?`,
        id,
      )
      .one();
    const replyCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE wish_id = ? AND IFNULL(hidden, 0) = 0`, wishId)
      .one().n;
    return { ok: true, reply: asReply(reply), deleteToken, replyCount };
  }

  async deleteReply(
    wishId: string,
    replyId: string,
    token: unknown,
  ): Promise<{ ok: true; id: string; replyCount: number } | { ok: false; error: string }> {
    const row = this.ctx.storage.sql
      .exec<ReplyRow>(
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at, IFNULL(hidden, 0) AS hidden
         FROM wish_replies WHERE id = ? AND wish_id = ?`,
        replyId,
        wishId,
      )
      .toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    if (!(await this.tokenMatches(token, row.delete_token_hash))) return { ok: false, error: "forbidden" };
    this.ctx.storage.sql.exec(`DELETE FROM wish_replies WHERE id = ?`, replyId);
    const replyCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE wish_id = ? AND IFNULL(hidden, 0) = 0`, wishId)
      .one().n;
    return { ok: true, id: replyId, replyCount };
  }

  async hideReply(
    wishId: string,
    replyId: string,
    token: unknown,
  ): Promise<{ ok: true; replyCount: number } | { ok: false; error: string }> {
    const wish = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, wishId).toArray()[0];
    if (!wish) return { ok: false, error: "not_found" };
    if (!(await this.tokenMatches(token, wish.delete_token_hash))) return { ok: false, error: "forbidden" };
    this.ctx.storage.sql.exec(`UPDATE wish_replies SET hidden = 1 WHERE id = ? AND wish_id = ?`, replyId, wishId);
    const replyCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE wish_id = ? AND IFNULL(hidden, 0) = 0`, wishId)
      .one().n;
    return { ok: true, replyCount };
  }

  async createPrivateReply(
    codeRaw: unknown,
    textRaw: unknown,
  ): Promise<{ ok: true; reply: PrivateReply; deleteToken: string } | { ok: false; error: string }> {
    const code = normalizeReplyCode(codeRaw);
    if (!code) return { ok: false, error: "bad_code" };
    const wish = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.reply_code = ?`, code).toArray()[0];
    if (!wish) return { ok: false, error: "not_found" };
    const text = sanitizeReplyText(textRaw);
    if (!text) return { ok: false, error: "bad_text" };
    const id = randomId();
    const deleteToken = randomHex(32);
    this.ctx.storage.sql.exec(
      `INSERT INTO private_replies (id, wish_id, reply_code, text, created_at, delete_token_hash) VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      wish.id,
      code,
      text,
      Date.now(),
      await sha256Hex(deleteToken),
    );
    return {
      ok: true,
      reply: { id, wishId: wish.id, replyCode: code, text, createdAt: Date.now() },
      deleteToken,
    };
  }

  listPrivateReplies(codeRaw: unknown): PrivateReply[] | null {
    const code = normalizeReplyCode(codeRaw);
    if (!code) return null;
    const wish = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code = ?`, code).one().n;
    if (!wish) return null;
    return this.ctx.storage.sql
      .exec<PrivateReplyRow>(
        `SELECT id, wish_id, reply_code, text, created_at, delete_token_hash FROM private_replies WHERE reply_code = ? ORDER BY created_at ASC`,
        code,
      )
      .toArray()
      .map((row) => ({
        id: row.id,
        wishId: row.wish_id,
        replyCode: row.reply_code,
        text: row.text,
        createdAt: Number(row.created_at) || 0,
      }));
  }

  async unlockHint(
    wishId: string,
    guessRaw: unknown,
  ): Promise<{ ok: true; matched: boolean; revealed?: { handle?: string; name?: string; phone?: string } } | { ok: false; error: string }> {
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, wishId).toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    if (!row.hint_handle_hash && !row.hint_name_hash && !row.hint_phone_hash) return { ok: false, error: "no_hint" };
    if (row.hint_available_at && Date.now() < Number(row.hint_available_at)) return { ok: false, error: "hint_locked" };
    const guess = typeof guessRaw === "string" ? guessRaw : "";
    const phone = sanitizePhone(guess);
    const normalized = normalizeGuess(guess);
    const guessHash = await sha256Hex(normalized);
    const phoneHash = phone ? await sha256Hex(phone) : "";
    const matched =
      (row.hint_handle_hash && timingSafeEqual(guessHash, row.hint_handle_hash)) ||
      (row.hint_name_hash && timingSafeEqual(guessHash, row.hint_name_hash)) ||
      (row.hint_phone_hash && phoneHash && timingSafeEqual(phoneHash, row.hint_phone_hash));
    if (!matched) return { ok: true, matched: false };
    return {
      ok: true,
      matched: true,
      revealed: {
        handle: row.hint_handle || undefined,
        name: row.hint_name || undefined,
        phone: row.hint_phone || undefined,
      },
    };
  }

  async answerQuiz(wishId: string, answerRaw: unknown): Promise<{ ok: true; matched: boolean } | { ok: false; error: string }> {
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, wishId).toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    if (!row.quiz_answer_hash) return { ok: false, error: "no_quiz" };
    const answer = sanitizeQuizText(answerRaw);
    if (!answer) return { ok: false, error: "bad_quiz" };
    const hash = await sha256Hex(normalizeGuess(answer));
    return { ok: true, matched: timingSafeEqual(hash, row.quiz_answer_hash) };
  }

  report(targetType: "wish" | "reply", targetId: string, reasonRaw: unknown): { ok: true } | { ok: false; error: string } {
    if (targetType === "wish" && !this.getWish(targetId)) return { ok: false, error: "not_found" };
    if (targetType === "reply") {
      const exists = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE id = ?`, targetId).one().n;
      if (!exists) return { ok: false, error: "not_found" };
    }
    this.ctx.storage.sql.exec(
      `INSERT INTO reports (id, target_type, target_id, reason, created_at) VALUES (?, ?, ?, ?, ?)`,
      randomId(),
      targetType,
      targetId,
      sanitizeReportReason(reasonRaw),
      Date.now(),
    );
    const count = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM reports WHERE target_type = ? AND target_id = ?`, targetType, targetId)
      .one().n;
    if (targetType === "wish" && count >= 3) {
      this.ctx.storage.sql.exec(`UPDATE wishes SET hidden = 1 WHERE id = ?`, targetId);
    }
    if (targetType === "reply" && count >= 3) {
      this.ctx.storage.sql.exec(`UPDATE wish_replies SET hidden = 1 WHERE id = ?`, targetId);
    }
    return { ok: true };
  }

  support(kindRaw: unknown, textRaw: unknown): { ok: true } | { ok: false; error: string } {
    const kind = typeof kindRaw === "string" && kindRaw.trim() ? kindRaw.trim().slice(0, 40) : "استفسار";
    const text = sanitizeSupportText(textRaw);
    if (!text) return { ok: false, error: "bad_text" };
    this.ctx.storage.sql.exec(`INSERT INTO support_tickets (id, kind, text, created_at) VALUES (?, ?, ?, ?)`, randomId(), kind, text, Date.now());
    return { ok: true };
  }

  trend(): { names: TrendName[]; vip: VipCard[] } {
    const rows = this.ctx.storage.sql
      .exec<TrendRow>(
        `SELECT recipient_name AS name, COUNT(*) AS count
         FROM wishes
         WHERE recipient_name != '' AND IFNULL(hidden, 0) = 0
         GROUP BY recipient_name
         ORDER BY count DESC, name ASC
         LIMIT 50`,
      )
      .toArray();
    const previous = new Map(
      this.ctx.storage.sql.exec<RankRow>(`SELECT name, count, captured_at FROM trend_ranks`).toArray().map((row) => [row.name, row]),
    );
    const now = Date.now();
    const stale = [...previous.values()][0]?.captured_at ?? 0;
    const names: TrendName[] = rows.map((row) => {
      const prev = previous.get(row.name);
      const previousCount = prev?.count ?? 0;
      let movement: TrendName["movement"] = "same";
      if (!prev) movement = "new";
      else if (row.count > previousCount) movement = "up";
      else if (row.count < previousCount) movement = "down";
      return { name: row.name, count: Number(row.count) || 0, previousCount, movement };
    });
    if (!stale || now - stale > 24 * 60 * 60_000) {
      this.ctx.storage.sql.exec(`DELETE FROM trend_ranks`);
      for (const row of rows) {
        this.ctx.storage.sql.exec(`INSERT INTO trend_ranks (name, count, captured_at) VALUES (?, ?, ?)`, row.name, row.count, now);
      }
    }
    return { names, vip: this.listVip() };
  }

  listVip(): VipCard[] {
    const now = Date.now();
    return this.ctx.storage.sql
      .exec<VipRow>(`SELECT id, name, handle, platform, message, created_at, expires_at FROM vip_cards WHERE expires_at > ? ORDER BY created_at DESC`, now)
      .toArray()
      .map((row) => ({
        id: row.id,
        name: row.name,
        handle: row.handle,
        platform: isSocialPlatform(row.platform) ? row.platform : "",
        message: row.message,
        createdAt: Number(row.created_at) || 0,
        expiresAt: Number(row.expires_at) || 0,
      }));
  }

  async checkCoupon(codeRaw: unknown, allowed: string[]): Promise<{ ok: true; valid: boolean } | { ok: false; error: string }> {
    const code = typeof codeRaw === "string" ? codeRaw.replace(/[^A-Za-z0-9]/g, "").toUpperCase() : "";
    if (code.length !== 12) return { ok: false, error: "bad_coupon" };
    const hash = await sha256Hex(code);
    const used = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM used_coupons WHERE coupon_hash = ?`, hash).one().n;
    const valid = allowed.includes(code) && used === 0;
    return { ok: true, valid };
  }

  async redeemCoupon(
    input: { code?: unknown; name?: unknown; handle?: unknown; platform?: unknown; message?: unknown },
    allowed: string[],
  ): Promise<{ ok: true; card: VipCard } | { ok: false; error: string }> {
    const checked = await this.checkCoupon(input.code, allowed);
    if (!checked.ok) return checked;
    if (!checked.valid) return { ok: false, error: "bad_coupon" };
    const name = sanitizeRecipientName(input.name);
    const message = sanitizeHintValue(input.message) ?? "";
    if (!name) return { ok: false, error: "bad_name" };
    const handle = sanitizeHandle(input.handle);
    const platform = sanitizePlatform(input.platform);
    const code = String(input.code).replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    const hash = await sha256Hex(code);
    const id = randomId();
    const createdAt = Date.now();
    const expiresAt = createdAt + 24 * 60 * 60_000;
    this.ctx.storage.sql.exec(
      `INSERT INTO vip_cards (id, name, handle, platform, message, coupon_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      name,
      handle,
      platform,
      message,
      hash,
      createdAt,
      expiresAt,
    );
    this.ctx.storage.sql.exec(`INSERT INTO used_coupons (coupon_hash, used_at) VALUES (?, ?)`, hash, createdAt);
    return {
      ok: true,
      card: { id, name, handle, platform, message, createdAt, expiresAt },
    };
  }

  private uniqueReplyCode(): string {
    for (let i = 0; i < 12; i++) {
      const code = makeReplyCode(() => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32);
      const exists = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code = ?`, code).one().n;
      if (!exists) return code;
    }
    return makeReplyCode();
  }

  private async tokenMatches(token: unknown, expectedHash: string): Promise<boolean> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return false;
    const actual = await sha256Hex(token.toLowerCase());
    return timingSafeEqual(actual, expectedHash);
  }

  private filters(
    q: string,
    category: WishCategory | null,
    input: { name?: unknown; handle?: unknown; platform?: unknown },
  ): { where: string; params: SqlStorageValue[] } {
    const clauses: string[] = [`IFNULL(w.hidden, 0) = 0`];
    const params: SqlStorageValue[] = [];
    if (category) {
      clauses.push(`w.category = ?`);
      params.push(category);
    }
    const name = sanitizeRecipientName(input.name);
    if (name) {
      clauses.push(`(w.recipient_name = ? OR w.recipient_name LIKE ? ESCAPE '\\')`);
      params.push(name, likePattern(name));
    }
    const handle = sanitizeHandle(input.handle);
    const platform = sanitizePlatform(input.platform);
    if (handle) {
      clauses.push(`w.recipient_handle = ?`);
      params.push(handle);
      if (platform) {
        clauses.push(`w.recipient_platform = ?`);
        params.push(platform);
      }
    }
    if (q) {
      const alias = categoryFromQuery(q);
      const pattern = likePattern(q);
      if (alias) {
        clauses.push(
          `(w.text LIKE ? ESCAPE '\\' OR IFNULL(w.author_name, '') LIKE ? ESCAPE '\\' OR w.recipient_name LIKE ? ESCAPE '\\' OR w.recipient_handle LIKE ? ESCAPE '\\' OR w.category = ? OR w.category LIKE ? ESCAPE '\\')`,
        );
        params.push(pattern, pattern, pattern, pattern, alias, pattern);
      } else {
        clauses.push(
          `(w.text LIKE ? ESCAPE '\\' OR IFNULL(w.author_name, '') LIKE ? ESCAPE '\\' OR w.recipient_name LIKE ? ESCAPE '\\' OR w.recipient_handle LIKE ? ESCAPE '\\' OR w.category LIKE ? ESCAPE '\\')`,
        );
        params.push(pattern, pattern, pattern, pattern, pattern);
      }
    }
    return { where: `WHERE ${clauses.join(" AND ")}`, params };
  }
}

export function wallStub(env: Env) {
  return env.WISH_WALL.get(env.WISH_WALL.idFromName(WISH_WALL_NAME));
}
