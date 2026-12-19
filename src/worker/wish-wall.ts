import { DurableObject } from "cloudflare:workers";
import {
  WISH_WALL_NAME,
  categoryFromQuery,
  likePattern,
  parseLimit,
  parseOffset,
  sanitizeAuthorName,
  isWishCategory,
  isWishTheme,
  sanitizeCategory,
  sanitizeReplyText,
  sanitizeSearchQuery,
  sanitizeSort,
  sanitizeTheme,
  sanitizeWishText,
  startOfUtcDay,
  type PublicReply,
  type PublicWish,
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
}

interface ReplyRow extends Record<string, SqlStorageValue> {
  id: string;
  wish_id: string;
  text: string;
  author_name: string | null;
  is_anonymous: number;
  delete_token_hash: string;
  created_at: number;
}

interface CountRow extends Record<string, SqlStorageValue> {
  n: number;
}

interface RateRow extends Record<string, SqlStorageValue> {
  count: number;
  reset_at: number;
}

const STARTER_WISHES: Array<{
  text: string;
  category: WishCategory;
  theme: WishTheme;
}> = [
  {
    text: "أتمنى لكم أياماً هادئة، وقلوباً مطمئنة، وفرحاً يصل بلا استئذان.",
    category: "wish",
    theme: "emerald",
  },
  {
    text: "شكراً لكل من مرّ من هنا وترك كلمة طيبة. الكلمة الحلوة تبقى أطول مما نظن.",
    category: "message",
    theme: "gold",
  },
  {
    text: "اللهم ارزقنا راحة البال، وتيسير الأمور، وقلوباً لا تعرف إلا الخير.",
    category: "prayer",
    theme: "sky",
  },
  {
    text: "الكلمة الطيبة صدقة، حتى لو كانت قصيرة. اكتبها اليوم لمن تحب.",
    category: "advice",
    theme: "violet",
  },
];

function asWish(row: WishRow): PublicWish {
  return {
    id: row.id,
    text: row.text,
    authorName: row.is_anonymous ? null : row.author_name,
    isAnonymous: Boolean(row.is_anonymous),
    category: row.category as WishCategory,
    theme: row.theme as WishTheme,
    likes: Number(row.likes) || 0,
    replyCount: Number(row.reply_count) || 0,
    createdAt: Number(row.created_at) || 0,
  };
}

function asReply(row: ReplyRow): PublicReply {
  return {
    id: row.id,
    wishId: row.wish_id,
    text: row.text,
    authorName: row.is_anonymous ? null : row.author_name,
    isAnonymous: Boolean(row.is_anonymous),
    createdAt: Number(row.created_at) || 0,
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
    (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id) AS reply_count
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
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_created ON wishes(created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_likes ON wishes(likes DESC, created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_category ON wishes(category)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_replies_wish ON wish_replies(wish_id, created_at ASC)`);
  }

  private async seedIfEmpty(): Promise<void> {
    const count = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes`).one().n;
    if (count > 0) return;
    const now = Date.now();
    for (const [index, starter] of STARTER_WISHES.entries()) {
      const tokenHash = await sha256Hex(randomHex(32));
      this.ctx.storage.sql.exec(
        `INSERT INTO wishes (id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash)
         VALUES (?, ?, NULL, 1, ?, ?, ?, ?, ?)`,
        randomId(),
        starter.text,
        starter.category,
        starter.theme,
        3 + index,
        now - (STARTER_WISHES.length - index) * 60_000,
        tokenHash,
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
    const total = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes`).one().n;
    const totalLikes = this.ctx.storage.sql.exec<CountRow>(`SELECT COALESCE(SUM(likes), 0) AS n FROM wishes`).one().n;
    const todayCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE created_at >= ?`, startOfUtcDay())
      .one().n;
    return { total, totalLikes, todayCount };
  }

  list(input: { q?: unknown; category?: unknown; sort?: unknown; limit?: unknown; offset?: unknown }): WishListResult {
    const q = sanitizeSearchQuery(input.q);
    const category = sanitizeCategory(input.category);
    const sort: WishSort = sanitizeSort(input.sort);
    const limit = parseLimit(input.limit);
    const offset = parseOffset(input.offset);
    const { where, params } = this.filters(q, category);
    const order = sort === "popular" ? `w.likes DESC, w.created_at DESC` : `w.created_at DESC`;
    const filteredTotal = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes w ${where}`, ...params)
      .one().n;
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
        .exec<WishRow>(`${WISH_SELECT} WHERE w.id != ? ORDER BY RANDOM() LIMIT 1`, excludeId)
        .toArray()[0];
      if (row) return asWish(row);
    }
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} ORDER BY RANDOM() LIMIT 1`).toArray()[0];
    return row ? asWish(row) : null;
  }

  async createWish(input: {
    text: unknown;
    authorName?: unknown;
    isAnonymous?: unknown;
    category?: unknown;
    theme?: unknown;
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
    const id = randomId();
    const deleteToken = randomHex(32);
    const deleteTokenHash = await sha256Hex(deleteToken);
    const createdAt = Date.now();
    this.ctx.storage.sql.exec(
      `INSERT INTO wishes (id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      id,
      text,
      authorName,
      isAnonymous ? 1 : 0,
      category,
      theme,
      createdAt,
      deleteTokenHash,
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
      this.ctx.storage.sql.exec(
        `INSERT INTO wish_likes (wish_id, liker_key, created_at) VALUES (?, ?, ?)`,
        id,
        likerKey,
        Date.now(),
      );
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
    this.ctx.storage.sql.exec(`DELETE FROM wishes WHERE id = ?`, id);
    return { ok: true, id, total: this.stats().total };
  }

  listReplies(wishId: string): PublicReply[] | null {
    if (!this.getWish(wishId)) return null;
    return this.ctx.storage.sql
      .exec<ReplyRow>(
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at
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
      `INSERT INTO wish_replies (id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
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
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at FROM wish_replies WHERE id = ?`,
        id,
      )
      .one();
    const replyCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE wish_id = ?`, wishId)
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
        `SELECT id, wish_id, text, author_name, is_anonymous, delete_token_hash, created_at
         FROM wish_replies WHERE id = ? AND wish_id = ?`,
        replyId,
        wishId,
      )
      .toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    if (!(await this.tokenMatches(token, row.delete_token_hash))) return { ok: false, error: "forbidden" };
    this.ctx.storage.sql.exec(`DELETE FROM wish_replies WHERE id = ?`, replyId);
    const replyCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wish_replies WHERE wish_id = ?`, wishId)
      .one().n;
    return { ok: true, id: replyId, replyCount };
  }

  private async tokenMatches(token: unknown, expectedHash: string): Promise<boolean> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return false;
    const actual = await sha256Hex(token.toLowerCase());
    return timingSafeEqual(actual, expectedHash);
  }

  private filters(q: string, category: WishCategory | null): { where: string; params: SqlStorageValue[] } {
    const clauses: string[] = [];
    const params: SqlStorageValue[] = [];
    if (category) {
      clauses.push(`w.category = ?`);
      params.push(category);
    }
    if (q) {
      const alias = categoryFromQuery(q);
      const pattern = likePattern(q);
      if (alias) {
        clauses.push(`(w.text LIKE ? ESCAPE '\\' OR IFNULL(w.author_name, '') LIKE ? ESCAPE '\\' OR w.category = ? OR w.category LIKE ? ESCAPE '\\')`);
        params.push(pattern, pattern, alias, pattern);
      } else {
        clauses.push(`(w.text LIKE ? ESCAPE '\\' OR IFNULL(w.author_name, '') LIKE ? ESCAPE '\\' OR w.category LIKE ? ESCAPE '\\')`);
        params.push(pattern, pattern, pattern);
      }
    }
    return { where: clauses.length ? `WHERE ${clauses.join(" AND ")}` : "", params };
  }
}

export function wallStub(env: Env) {
  return env.WISH_WALL.get(env.WISH_WALL.idFromName(WISH_WALL_NAME));
}
