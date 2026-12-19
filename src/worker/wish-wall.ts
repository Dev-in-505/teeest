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
  normalizeRecipientName,
  normalizeRecipientUsername,
  normalizeReplyCode,
  sanitizeRecipientMode,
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
  isVipTheme,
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
import {
  ADMIN_BATCH_MAX,
  DUPLICATE_WINDOW_MS,
  PIN_DURATION_MS,
  SEAL_STYLE_SIGNATURE,
  STORE_CODE_ALPHABET,
  VIP_PASS_TTL_MS,
  VIP_PIN_ALLOWANCE,
  formatStoreCode,
  isStorePerk,
  needsWishId,
  normalizeRedeemCode,
  normalizeWishFingerprint,
  perkFromCode,
  perkFromProductName,
  type StorePerk,
} from "../shared/store";
import {
  HASH_DOMAINS,
  domainHash,
  domainHmac,
  hmacSha256Hex,
  maskStoreCode,
  randomAlphabet,
  randomHex,
  randomId,
  sha256Hex,
  timingSafeEqual,
} from "./crypto";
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
  recipient_norm: string;
  recipient_username: string;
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
  is_pinned: number;
  pinned_until: number | null;
  is_royal: number;
  seal_style: string | null;
  vip_badge: number;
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

interface CodeRow extends Record<string, SqlStorageValue> {
  code: string;
  code_hash: string | null;
  code_preview: string | null;
  perk: string;
  max_uses: number;
  used_count: number;
  expires_at: number | null;
  created_at: number;
  revoked: number;
  source: string;
  last_redeemed_at: number | null;
}

interface RateLimitResult {
  ok: boolean;
  retryAfter: number;
}

interface KvRow extends Record<string, SqlStorageValue> {
  value: string;
}

interface WebhookRow extends Record<string, SqlStorageValue> {
  response_json: string;
}

interface VipPassRow extends Record<string, SqlStorageValue> {
  token_hash: string;
  pins_remaining: number;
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
    isPinned: Boolean(row.is_pinned) && (!row.pinned_until || Number(row.pinned_until) > Date.now()),
    pinnedUntil: row.pinned_until ? Number(row.pinned_until) : null,
    isRoyal: Boolean(row.is_royal),
    sealStyle: row.seal_style || null,
    vipBadge: Boolean(row.vip_badge),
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
    IFNULL(w.recipient_norm, '') AS recipient_norm,
    IFNULL(w.recipient_username, '') AS recipient_username,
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
    IFNULL(w.is_pinned, 0) AS is_pinned,
    w.pinned_until,
    IFNULL(w.is_royal, 0) AS is_royal,
    w.seal_style,
    IFNULL(w.vip_badge, 0) AS vip_badge,
    (SELECT COUNT(*) FROM wish_replies r WHERE r.wish_id = w.id AND IFNULL(r.hidden, 0) = 0) AS reply_count
  FROM wishes w
`;

export class WishWall extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
      await this.migrateSecretsAtRest();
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
    this.ensureColumn("wishes", "is_pinned", `ALTER TABLE wishes ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn("wishes", "pinned_until", `ALTER TABLE wishes ADD COLUMN pinned_until INTEGER`);
    this.ensureColumn("wishes", "is_royal", `ALTER TABLE wishes ADD COLUMN is_royal INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn("wishes", "seal_style", `ALTER TABLE wishes ADD COLUMN seal_style TEXT`);
    this.ensureColumn("wishes", "vip_badge", `ALTER TABLE wishes ADD COLUMN vip_badge INTEGER NOT NULL DEFAULT 0`);
    this.ensureColumn("wishes", "reply_code_hash", `ALTER TABLE wishes ADD COLUMN reply_code_hash TEXT`);
    this.ensureColumn("wishes", "recipient_norm", `ALTER TABLE wishes ADD COLUMN recipient_norm TEXT NOT NULL DEFAULT ''`);
    this.ensureColumn("wishes", "recipient_username", `ALTER TABLE wishes ADD COLUMN recipient_username TEXT NOT NULL DEFAULT ''`);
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
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS redeem_codes (
        code TEXT PRIMARY KEY,
        perk TEXT NOT NULL,
        max_uses INTEGER NOT NULL DEFAULT 1,
        used_count INTEGER NOT NULL DEFAULT 0,
        expires_at INTEGER,
        created_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'admin',
        last_redeemed_at INTEGER
      )
    `);
    this.ensureColumn("redeem_codes", "code_hash", `ALTER TABLE redeem_codes ADD COLUMN code_hash TEXT`);
    this.ensureColumn("redeem_codes", "code_preview", `ALTER TABLE redeem_codes ADD COLUMN code_preview TEXT`);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS security_audit_log (
        id TEXT PRIMARY KEY,
        event TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        detail TEXT,
        created_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS rate_hits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        bucket TEXT NOT NULL,
        hit_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS auth_failures (
        bucket TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        hit_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS admin_sessions (
        id TEXT PRIMARY KEY,
        expires_at INTEGER NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS webhook_events (
        request_id TEXT PRIMARY KEY,
        order_id TEXT,
        created_at INTEGER NOT NULL,
        response_json TEXT NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS webhook_orders (
        order_id TEXT PRIMARY KEY,
        request_id TEXT,
        created_at INTEGER NOT NULL,
        response_json TEXT NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS vip_passes (
        token_hash TEXT PRIMARY KEY,
        pins_remaining INTEGER NOT NULL DEFAULT 3,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS recent_posts (
        fingerprint TEXT NOT NULL,
        actor_key TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (fingerprint, actor_key)
      )
    `);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS app_kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_created ON wishes(created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_pinned ON wishes(is_pinned, pinned_until)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_redeem_perk ON redeem_codes(perk, revoked, used_count)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_likes ON wishes(likes DESC, created_at DESC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_category ON wishes(category)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_recipient ON wishes(recipient_name)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_handle ON wishes(recipient_handle)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_recipient_norm ON wishes(recipient_norm)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_recipient_username ON wishes(recipient_username)`);
    this.backfillRecipientSearch();
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_code ON wishes(reply_code)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_replies_wish ON wish_replies(wish_id, created_at ASC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_private_code ON private_replies(reply_code, created_at ASC)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_wishes_reply_hash ON wishes(reply_code_hash)`);
    this.ctx.storage.sql.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_redeem_hash ON redeem_codes(code_hash)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_rate_hits ON rate_hits(bucket, hit_at)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_auth_failures ON auth_failures(bucket, ip_hash, hit_at)`);
    this.ctx.storage.sql.exec(`CREATE INDEX IF NOT EXISTS idx_audit_created ON security_audit_log(created_at DESC)`);
  }

  private ensureColumn(table: string, column: string, alterSql: string): void {
    const allowed = new Set(["wishes", "wish_replies", "redeem_codes"]);
    if (!allowed.has(table)) return;
    const columns = this.ctx.storage.sql.exec<ColumnRow>(`PRAGMA table_info(${table})`).toArray();
    if (!columns.some((entry) => entry.name === column)) {
      this.ctx.storage.sql.exec(alterSql);
    }
  }

  private backfillRecipientSearch(): void {
    const rows = this.ctx.storage.sql
      .exec<{ id: string; recipient_name: string; recipient_handle: string; recipient_norm: string; recipient_username: string }>(
        `SELECT id, recipient_name, recipient_handle, IFNULL(recipient_norm, '') AS recipient_norm, IFNULL(recipient_username, '') AS recipient_username FROM wishes`,
      )
      .toArray();
    for (const row of rows) {
      const norm = normalizeRecipientName(row.recipient_name || "");
      const username = normalizeRecipientUsername(row.recipient_handle || "");
      if (row.recipient_norm === norm && row.recipient_username === username) continue;
      this.ctx.storage.sql.exec(`UPDATE wishes SET recipient_norm = ?, recipient_username = ? WHERE id = ?`, norm, username, row.id);
    }
  }

  private kvGet(key: string): string | null {
    return this.ctx.storage.sql.exec<KvRow>(`SELECT value FROM app_kv WHERE key = ?`, key).toArray()[0]?.value ?? null;
  }

  private kvSet(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO app_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      key,
      value,
    );
  }

  private pepper(): string {
    const existing = this.kvGet("code_pepper");
    if (existing) return existing;
    const created = randomHex(32);
    this.kvSet("code_pepper", created);
    return created;
  }

  private sealSecret(): string {
    const existing = this.kvGet("data_seal_key");
    if (existing) return existing;
    const created = randomHex(32);
    this.kvSet("data_seal_key", created);
    return created;
  }

  private async hashRedeemCode(code: string): Promise<string> {
    return domainHmac(this.pepper(), HASH_DOMAINS.redeemCode, code);
  }

  private async hashDeleteToken(token: string): Promise<string> {
    return domainHash(HASH_DOMAINS.deleteToken, token.toLowerCase());
  }

  private async hashReplyCode(code: string): Promise<string> {
    return domainHash(HASH_DOMAINS.replyCode, code);
  }

  private async sealText(plain: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await crypto.subtle.importKey("raw", hexToBytes(this.sealSecret()), { name: "AES-GCM" }, false, ["encrypt"]);
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
    return `enc:v1:${bytesToB64(iv)}:${bytesToB64(new Uint8Array(cipher))}`;
  }

  private async openText(value: string | null): Promise<string | null> {
    if (!value) return null;
    if (!value.startsWith("enc:v1:")) return value;
    const parts = value.split(":");
    if (parts.length !== 4 || !parts[2] || !parts[3]) return null;
    try {
      const key = await crypto.subtle.importKey("raw", hexToBytes(this.sealSecret()), { name: "AES-GCM" }, false, ["decrypt"]);
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(parts[2]) }, key, b64ToBytes(parts[3]));
      return new TextDecoder().decode(plain);
    } catch {
      return null;
    }
  }

  private async migrateSecretsAtRest(): Promise<void> {
    this.pepper();
    this.sealSecret();
    const codes = this.ctx.storage.sql.exec<CodeRow>(`SELECT code, code_hash, code_preview, perk, max_uses, used_count, expires_at, created_at, revoked, source, last_redeemed_at FROM redeem_codes`).toArray();
    for (const row of codes) {
      const normalized = normalizeRedeemCode(row.code);
      if (!normalized) continue;
      const hash = await this.hashRedeemCode(normalized);
      const preview = maskStoreCode(normalized);
      this.ctx.storage.sql.exec(
        `UPDATE redeem_codes SET code = ?, code_hash = ?, code_preview = ? WHERE code = ?`,
        `hashed:${hash}`,
        hash,
        preview,
        row.code,
      );
    }

    const wishes = this.ctx.storage.sql.exec<{ id: string; reply_code: string | null; reply_code_hash: string | null }>(
      `SELECT id, reply_code, reply_code_hash FROM wishes WHERE reply_code IS NOT NULL AND reply_code != ''`,
    ).toArray();
    for (const row of wishes) {
      const plain = (await this.openText(row.reply_code)) ?? row.reply_code;
      const normalized = plain ? normalizeReplyCode(plain) : null;
      if (!normalized) continue;
      const hash = row.reply_code_hash || (await this.hashReplyCode(normalized));
      const sealed = row.reply_code?.startsWith("enc:v1:") ? row.reply_code : await this.sealText(normalized);
      this.ctx.storage.sql.exec(`UPDATE wishes SET reply_code = ?, reply_code_hash = ? WHERE id = ?`, sealed, hash, row.id);
    }

    const priv = this.ctx.storage.sql.exec<{ id: string; reply_code: string }>(`SELECT id, reply_code FROM private_replies`).toArray();
    for (const row of priv) {
      const normalized = normalizeReplyCode(row.reply_code);
      if (!normalized) continue;
      this.ctx.storage.sql.exec(`UPDATE private_replies SET reply_code = ? WHERE id = ?`, await this.hashReplyCode(normalized), row.id);
    }
  }

  audit(event: string, ipHash: string, detail?: string | null): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO security_audit_log (id, event, ip_hash, detail, created_at) VALUES (?, ?, ?, ?, ?)`,
      randomId(),
      event.slice(0, 80),
      ipHash.slice(0, 128),
      detail ? detail.slice(0, 160) : null,
      Date.now(),
    );
  }

  failureState(bucket: string, ipHash: string, max: number, windowMs: number, now = Date.now()): RateLimitResult {
    this.ctx.storage.sql.exec(`DELETE FROM auth_failures WHERE hit_at < ?`, now - windowMs);
    const rows = this.ctx.storage.sql
      .exec<{ hit_at: number }>(`SELECT hit_at FROM auth_failures WHERE bucket = ? AND ip_hash = ? AND hit_at >= ? ORDER BY hit_at ASC`, bucket, ipHash, now - windowMs)
      .toArray();
    if (rows.length >= max) {
      const oldest = Number(rows[0]?.hit_at) || now;
      return { ok: false, retryAfter: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    return { ok: true, retryAfter: Math.ceil(windowMs / 1000) };
  }

  recordFailure(bucket: string, ipHash: string, now = Date.now()): void {
    this.ctx.storage.sql.exec(`INSERT INTO auth_failures (bucket, ip_hash, hit_at) VALUES (?, ?, ?)`, bucket, ipHash, now);
  }

  createAdminSession(id: string, expiresAt: number): void {
    this.ctx.storage.sql.exec(`DELETE FROM admin_sessions WHERE expires_at < ? OR revoked = 1`, Date.now());
    this.ctx.storage.sql.exec(`INSERT INTO admin_sessions (id, expires_at, revoked) VALUES (?, ?, 0)`, id, expiresAt);
  }

  adminSessionValid(id: string, now = Date.now()): boolean {
    const row = this.ctx.storage.sql
      .exec<{ expires_at: number; revoked: number }>(`SELECT expires_at, revoked FROM admin_sessions WHERE id = ?`, id)
      .toArray()[0];
    return Boolean(row && !row.revoked && Number(row.expires_at) > now);
  }

  revokeAdminSession(id: string): void {
    this.ctx.storage.sql.exec(`UPDATE admin_sessions SET revoked = 1 WHERE id = ?`, id);
  }

  slidingRateLimit(bucket: string, max: number, windowMs: number, now = Date.now()): RateLimitResult {
    this.ctx.storage.sql.exec(`DELETE FROM rate_hits WHERE hit_at < ?`, now - Math.max(windowMs, 24 * 60 * 60_000));
    const rows = this.ctx.storage.sql
      .exec<{ hit_at: number }>(`SELECT hit_at FROM rate_hits WHERE bucket = ? AND hit_at >= ? ORDER BY hit_at ASC`, bucket, now - windowMs)
      .toArray();
    if (rows.length >= max) {
      const oldest = Number(rows[0]?.hit_at) || now;
      return { ok: false, retryAfter: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)) };
    }
    this.ctx.storage.sql.exec(`INSERT INTO rate_hits (bucket, hit_at) VALUES (?, ?)`, bucket, now);
    return { ok: true, retryAfter: Math.max(1, Math.ceil(windowMs / 1000)) };
  }

  private async seedIfEmpty(): Promise<void> {
    const count = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes`).one().n;
    if (count > 0) return;
    const now = Date.now();
    for (const [index, starter] of STARTER_WISHES.entries()) {
      const tokenHash = await this.hashDeleteToken(randomHex(32));
      this.ctx.storage.sql.exec(
        `INSERT INTO wishes (id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash, recipient_name, recipient_norm)
         VALUES (?, ?, NULL, 1, ?, ?, ?, ?, ?, ?, ?)`,
        randomId(),
        starter.text,
        starter.category,
        starter.theme,
        3 + index,
        now - (STARTER_WISHES.length - index) * 60_000,
        tokenHash,
        starter.recipient,
        normalizeRecipientName(starter.recipient),
      );
    }
  }

  rateLimit(key: string, max: number, windowMs: number, now = Date.now()): RateLimitResult {
    return this.slidingRateLimit(key, max, windowMs, now);
  }

  stats(): { total: number; totalLikes: number; todayCount: number } {
    const total = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE IFNULL(hidden, 0) = 0`).one().n;
    const totalLikes = this.ctx.storage.sql.exec<CountRow>(`SELECT COALESCE(SUM(likes), 0) AS n FROM wishes WHERE IFNULL(hidden, 0) = 0`).one().n;
    const todayCount = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE created_at >= ? AND IFNULL(hidden, 0) = 0`, startOfUtcDay())
      .one().n;
    return { total, totalLikes, todayCount };
  }

  async list(input: {
    q?: unknown;
    category?: unknown;
    sort?: unknown;
    limit?: unknown;
    offset?: unknown;
    name?: unknown;
    handle?: unknown;
    platform?: unknown;
    recipient?: unknown;
    mode?: unknown;
  }): Promise<WishListResult> {
    const q = sanitizeSearchQuery(input.q);
    const category = sanitizeCategory(input.category);
    const sort: WishSort = sanitizeSort(input.sort);
    const limit = parseLimit(input.limit);
    const offset = parseOffset(input.offset);
    const { where, params } = this.filters(q, category, input);
    const now = Date.now();
    const pinOrder = `CASE WHEN IFNULL(w.is_pinned, 0) = 1 AND (w.pinned_until IS NULL OR w.pinned_until > ?) THEN 0 ELSE 1 END`;
    const order = sort === "popular" ? `${pinOrder}, w.likes DESC, w.created_at DESC` : `${pinOrder}, w.created_at DESC`;
    const filteredTotal = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes w ${where}`, ...params).one().n;
    const rows = this.ctx.storage.sql
      .exec<WishRow>(`${WISH_SELECT} ${where} ORDER BY ${order} LIMIT ? OFFSET ?`, ...params, now, limit, offset)
      .toArray();
    const suggestions = filteredTotal === 0 && q ? this.searchSuggestions(q) : [];
    return { ...this.stats(), filteredTotal, wishes: await Promise.all(rows.map((row) => this.presentWish(row))), suggestions };
  }

  private getWishRow(id: string): WishRow | null {
    return this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.id = ?`, id).toArray()[0] ?? null;
  }

  private wishExists(id: string): boolean {
    return Boolean(this.getWishRow(id));
  }

  async getWish(id: string): Promise<PublicWish | null> {
    const row = this.getWishRow(id);
    return row ? this.presentWish(row) : null;
  }

  async randomWish(excludeId?: string | null): Promise<PublicWish | null> {
    if (excludeId) {
      const row = this.ctx.storage.sql
        .exec<WishRow>(`${WISH_SELECT} WHERE w.id != ? AND IFNULL(w.hidden, 0) = 0 ORDER BY RANDOM() LIMIT 1`, excludeId)
        .toArray()[0];
      if (row) return this.presentWish(row);
    }
    const row = this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE IFNULL(w.hidden, 0) = 0 ORDER BY RANDOM() LIMIT 1`).toArray()[0];
    return row ? this.presentWish(row) : null;
  }

  private async presentWish(row: WishRow): Promise<PublicWish> {
    const wish = asWish(row);
    wish.replyCode = await this.openText(row.reply_code);
    return wish;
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
    vipToken?: unknown;
    actorKey?: unknown;
  }): Promise<{ ok: true; wish: PublicWish; deleteToken: string; total: number } | { ok: false; error: string }> {
    const text = sanitizeWishText(input.text);
    if (!text) return { ok: false, error: "bad_text" };
    const fingerprint = await sha256Hex(normalizeWishFingerprint(text));
    const actorKey =
      (typeof input.deviceId === "string" && input.deviceId ? `dev:${await sha256Hex(input.deviceId)}` : "") ||
      (typeof input.actorKey === "string" && input.actorKey ? input.actorKey : "anon");
    if (this.isDuplicatePost(fingerprint, actorKey)) return { ok: false, error: "duplicate" };
    if (input.category != null && input.category !== "" && !isWishCategory(input.category)) {
      return { ok: false, error: "bad_category" };
    }
    if (input.theme != null && input.theme !== "" && !isWishTheme(input.theme)) {
      return { ok: false, error: "bad_theme" };
    }
    const category = isWishCategory(input.category) ? input.category : "wish";
    const vipPass = await this.readVipPass(input.vipToken);
    if (isVipTheme(input.theme) && !vipPass) return { ok: false, error: "vip_required" };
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
    if (input.recipientHandle && String(input.recipientHandle).trim() && !recipientHandle) {
      return { ok: false, error: "bad_handle" };
    }
    if (!recipientHandle && recipientPlatform) {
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
    const deleteTokenHash = await this.hashDeleteToken(deleteToken);
    const createdAt = Date.now();
    const replyCode = input.withReplyCode === true || input.withReplyCode === "true" || input.withReplyCode === 1 ? await this.uniqueReplyCode() : null;
    const replyCodeHash = replyCode ? await this.hashReplyCode(replyCode) : null;
    const sealedReplyCode = replyCode ? await this.sealText(replyCode) : null;
    const deviceHash = typeof input.deviceId === "string" && input.deviceId ? await domainHash(HASH_DOMAINS.deviceId, input.deviceId) : null;

    this.ctx.storage.sql.exec(
      `INSERT INTO wishes (
        id, text, author_name, is_anonymous, category, theme, likes, created_at, delete_token_hash,
        recipient_name, recipient_handle, recipient_platform, reply_code, hint_unlock, hint_available_at,
        hint_handle_hash, hint_name_hash, hint_phone_hash, hint_handle, hint_name, hint_phone,
        quiz_question, quiz_answer_hash, hidden, device_hash, vip_badge, reply_code_hash,
        recipient_norm, recipient_username
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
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
      sealedReplyCode,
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
      vipPass ? 1 : 0,
      replyCodeHash,
      normalizeRecipientName(recipientName),
      normalizeRecipientUsername(recipientHandle),
    );
    this.rememberPost(fingerprint, actorKey);
    const wish = await this.getWish(id);
    if (!wish) return { ok: false, error: "create_failed" };
    return { ok: true, wish, deleteToken, total: this.stats().total };
  }

  likeWish(id: string, likerKey: string): { ok: true; id: string; likes: number } | { ok: false; error: string } {
    if (!this.wishExists(id)) return { ok: false, error: "not_found" };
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
    const modern = await this.hashDeleteToken(token);
    const legacy = await sha256Hex(token.toLowerCase());
    const row =
      this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.delete_token_hash = ?`, modern).toArray()[0] ??
      this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.delete_token_hash = ?`, legacy).toArray()[0];
    if (!row) return { ok: false, error: "not_found" };
    return this.deleteWish(row.id, token);
  }

  listReplies(wishId: string): PublicReply[] | null {
    if (!this.wishExists(wishId)) return null;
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
    if (!this.wishExists(wishId)) return { ok: false, error: "not_found" };
    const text = sanitizeReplyText(input.text);
    if (!text) return { ok: false, error: "bad_text" };
    const isAnonymous = input.isAnonymous !== false && input.isAnonymous !== 0 && input.isAnonymous !== "false";
    const authorName = isAnonymous ? null : sanitizeAuthorName(input.authorName);
    if (!isAnonymous && input.authorName != null && String(input.authorName).trim() && !authorName) {
      return { ok: false, error: "bad_name" };
    }
    const id = randomId();
    const deleteToken = randomHex(32);
    const deleteTokenHash = await this.hashDeleteToken(deleteToken);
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
    const codeHash = await this.hashReplyCode(code);
    const wish =
      this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.reply_code_hash = ?`, codeHash).toArray()[0] ??
      this.ctx.storage.sql.exec<WishRow>(`${WISH_SELECT} WHERE w.reply_code = ?`, code).toArray()[0];
    if (!wish) return { ok: false, error: "not_found" };
    const text = sanitizeReplyText(textRaw);
    if (!text) return { ok: false, error: "bad_text" };
    const id = randomId();
    const deleteToken = randomHex(32);
    this.ctx.storage.sql.exec(
      `INSERT INTO private_replies (id, wish_id, reply_code, text, created_at, delete_token_hash) VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      wish.id,
      codeHash,
      text,
      Date.now(),
      await this.hashDeleteToken(deleteToken),
    );
    return {
      ok: true,
      reply: { id, wishId: wish.id, replyCode: code, text, createdAt: Date.now() },
      deleteToken,
    };
  }

  async listPrivateReplies(codeRaw: unknown): Promise<PrivateReply[] | null> {
    const code = normalizeReplyCode(codeRaw);
    if (!code) return null;
    const codeHash = await this.hashReplyCode(code);
    const wish =
      this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code_hash = ?`, codeHash).one().n ||
      this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code = ?`, code).one().n;
    if (!wish) return null;
    return this.ctx.storage.sql
      .exec<PrivateReplyRow>(
        `SELECT id, wish_id, reply_code, text, created_at, delete_token_hash FROM private_replies WHERE reply_code = ? OR reply_code = ? ORDER BY created_at ASC`,
        codeHash,
        code,
      )
      .toArray()
      .map((row) => ({
        id: row.id,
        wishId: row.wish_id,
        replyCode: code,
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
    if (targetType === "wish" && !this.wishExists(targetId)) return { ok: false, error: "not_found" };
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

  private async uniqueReplyCode(): Promise<string> {
    for (let i = 0; i < 12; i++) {
      const code = makeReplyCode(() => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32);
      const hash = await this.hashReplyCode(code);
      const exists =
        this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code_hash = ?`, hash).one().n ||
        this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM wishes WHERE reply_code = ?`, code).one().n;
      if (!exists) return code;
    }
    return makeReplyCode();
  }

  private async tokenMatches(token: unknown, expectedHash: string): Promise<boolean> {
    if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) return false;
    const modern = await this.hashDeleteToken(token);
    const legacy = await sha256Hex(token.toLowerCase());
    return timingSafeEqual(modern, expectedHash) || timingSafeEqual(legacy, expectedHash);
  }

  private filters(
    q: string,
    category: WishCategory | null,
    input: { name?: unknown; handle?: unknown; platform?: unknown; recipient?: unknown; mode?: unknown },
  ): { where: string; params: SqlStorageValue[] } {
    const clauses: string[] = [`IFNULL(w.hidden, 0) = 0`];
    const params: SqlStorageValue[] = [];
    if (category) {
      clauses.push(`w.category = ?`);
      params.push(category);
    }
    const mode = sanitizeRecipientMode(input.mode);
    const recipientRaw = typeof input.recipient === "string" ? input.recipient : "";
    const recipient = sanitizeSearchQuery(recipientRaw);
    if (recipient && (mode === "username" || (!mode && recipient.startsWith("@")))) {
      const username = normalizeRecipientUsername(recipient);
      clauses.push(`(IFNULL(w.recipient_username, '') = ? OR LOWER(w.recipient_handle) = ?)`);
      params.push(username, username);
    } else if (recipient) {
      const norm = normalizeRecipientName(recipient);
      clauses.push(
        `(IFNULL(w.recipient_norm, '') = ? OR IFNULL(w.recipient_norm, '') LIKE ? ESCAPE '\\' OR w.recipient_name = ? OR w.recipient_name LIKE ? ESCAPE '\\')`,
      );
      params.push(norm, likePattern(norm), recipient, likePattern(recipient));
    }
    const name = sanitizeRecipientName(input.name);
    if (name) {
      const norm = normalizeRecipientName(name);
      clauses.push(
        `(w.recipient_name = ? OR w.recipient_name LIKE ? ESCAPE '\\' OR IFNULL(w.recipient_norm, '') = ? OR IFNULL(w.recipient_norm, '') LIKE ? ESCAPE '\\')`,
      );
      params.push(name, likePattern(name), norm, likePattern(norm));
    }
    const handle = sanitizeHandle(input.handle) || (typeof input.handle === "string" ? normalizeRecipientUsername(input.handle) : "");
    const platform = sanitizePlatform(input.platform);
    if (handle) {
      const username = normalizeRecipientUsername(handle);
      clauses.push(`(w.recipient_handle = ? OR IFNULL(w.recipient_username, '') = ? OR LOWER(w.recipient_handle) = ?)`);
      params.push(handle, username, username);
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

  private searchSuggestions(query: string): string[] {
    const names = this.trend().names.map((entry) => entry.name);
    const needle = query.trim().toLowerCase();
    const close = names.filter((name) => name.toLowerCase().includes(needle) || needle.includes(name.toLowerCase()));
    return (close.length ? close : names).slice(0, 6);
  }

  private isDuplicatePost(fingerprint: string, actorKey: string, now = Date.now()): boolean {
    const row = this.ctx.storage.sql
      .exec<CountRow>(
        `SELECT COUNT(*) AS n FROM recent_posts WHERE fingerprint = ? AND actor_key = ? AND created_at >= ?`,
        fingerprint,
        actorKey,
        now - DUPLICATE_WINDOW_MS,
      )
      .one().n;
    return row > 0;
  }

  private rememberPost(fingerprint: string, actorKey: string, now = Date.now()): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO recent_posts (fingerprint, actor_key, created_at) VALUES (?, ?, ?)
       ON CONFLICT(fingerprint, actor_key) DO UPDATE SET created_at = excluded.created_at`,
      fingerprint,
      actorKey,
      now,
    );
  }

  async highlights(): Promise<{ pinned: PublicWish[]; loved: PublicWish[]; trending: TrendName[] }> {
    const now = Date.now();
    const pinnedRows = this.ctx.storage.sql
      .exec<WishRow>(
        `${WISH_SELECT} WHERE IFNULL(w.hidden, 0) = 0 AND IFNULL(w.is_pinned, 0) = 1 AND (w.pinned_until IS NULL OR w.pinned_until > ?)
         ORDER BY w.pinned_until DESC, w.created_at DESC LIMIT 6`,
        now,
      )
      .toArray();
    const lovedRows = this.ctx.storage.sql
      .exec<WishRow>(
        `${WISH_SELECT} WHERE IFNULL(w.hidden, 0) = 0 ORDER BY w.likes DESC, w.created_at DESC LIMIT 6`,
      )
      .toArray();
    return {
      pinned: await Promise.all(pinnedRows.map((row) => this.presentWish(row))),
      loved: await Promise.all(lovedRows.map((row) => this.presentWish(row))),
      trending: this.trend().names.slice(0, 8),
    };
  }

  async generateCodes(input: {
    perk?: unknown;
    count?: unknown;
    expiresAt?: unknown;
    expiresInDays?: unknown;
    maxUses?: unknown;
    source?: string;
  }): Promise<{ ok: true; perk: StorePerk; codes: string[]; expiresAt: number | null } | { ok: false; error: string }> {
    if (!isStorePerk(input.perk)) return { ok: false, error: "bad_perk" };
    const countRaw = typeof input.count === "number" ? input.count : typeof input.count === "string" ? Number(input.count) : 1;
    const count = Math.floor(countRaw);
    if (!Number.isFinite(count) || count < 1 || count > ADMIN_BATCH_MAX) return { ok: false, error: "bad_count" };
    const maxUsesRaw = typeof input.maxUses === "number" ? input.maxUses : typeof input.maxUses === "string" ? Number(input.maxUses) : 1;
    const maxUses = Math.min(20, Math.max(1, Math.floor(Number.isFinite(maxUsesRaw) ? maxUsesRaw : 1)));
    let expiresAt: number | null = null;
    if (typeof input.expiresAt === "number" && Number.isFinite(input.expiresAt)) expiresAt = Math.floor(input.expiresAt);
    else if (typeof input.expiresInDays === "number" && input.expiresInDays > 0) {
      expiresAt = Date.now() + Math.min(365, Math.floor(input.expiresInDays)) * 24 * 60 * 60_000;
    }
    const codes: string[] = [];
    const now = Date.now();
    for (let i = 0; i < count; i++) {
      const code = await this.uniqueStoreCode(input.perk);
      const hash = await this.hashRedeemCode(code);
      this.ctx.storage.sql.exec(
        `INSERT INTO redeem_codes (code, code_hash, code_preview, perk, max_uses, used_count, expires_at, created_at, revoked, source)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0, ?)`,
        `hashed:${hash}`,
        hash,
        maskStoreCode(code),
        input.perk,
        maxUses,
        expiresAt,
        now,
        input.source || "admin",
      );
      codes.push(code);
    }
    return { ok: true, perk: input.perk, codes, expiresAt };
  }

  listCodes(perkRaw?: unknown): {
    stats: { total: number; redeemed: number; active: number; revoked: number };
    unused: Array<{ id: string; code: string; preview: string; perk: StorePerk; expiresAt: number | null; maxUses: number; usedCount: number }>;
  } {
    const perk = isStorePerk(perkRaw) ? perkRaw : null;
    const where = perk ? `WHERE perk = ?` : "";
    const params = perk ? [perk] : [];
    const total = this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM redeem_codes ${where}`, ...params).one().n;
    const redeemed = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM redeem_codes ${where ? `${where} AND` : "WHERE"} used_count > 0`, ...params)
      .one().n;
    const revoked = this.ctx.storage.sql
      .exec<CountRow>(`SELECT COUNT(*) AS n FROM redeem_codes ${where ? `${where} AND` : "WHERE"} revoked = 1`, ...params)
      .one().n;
    const now = Date.now();
    const active = this.ctx.storage.sql
      .exec<CountRow>(
        `SELECT COUNT(*) AS n FROM redeem_codes ${where ? `${where} AND` : "WHERE"} revoked = 0 AND used_count < max_uses AND (expires_at IS NULL OR expires_at > ?)`,
        ...params,
        now,
      )
      .one().n;
    const unused = this.ctx.storage.sql
      .exec<CodeRow>(
        `SELECT code, code_hash, code_preview, perk, max_uses, used_count, expires_at, created_at, revoked, source, last_redeemed_at
         FROM redeem_codes
         ${where ? `${where} AND` : "WHERE"} revoked = 0 AND used_count < max_uses AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY created_at DESC LIMIT 500`,
        ...params,
        now,
      )
      .toArray()
      .filter((row) => isStorePerk(row.perk))
      .map((row) => {
        const preview = row.code_preview || maskStoreCode(normalizeRedeemCode(row.code) || "") || "MKT-••••";
        return {
          id: row.code_hash || row.code,
          code: preview,
          preview,
          perk: row.perk as StorePerk,
          expiresAt: row.expires_at ? Number(row.expires_at) : null,
          maxUses: Number(row.max_uses) || 1,
          usedCount: Number(row.used_count) || 0,
        };
      });
    return { stats: { total, redeemed, active, revoked }, unused };
  }

  async revokeCodes(input: unknown): Promise<{ ok: true; revoked: number } | { ok: false; error: string }> {
    const payload = input && typeof input === "object" && !Array.isArray(input) ? (input as { codes?: unknown; ids?: unknown }) : { codes: input };
    const codes = Array.isArray(payload.codes) ? payload.codes : Array.isArray(input) ? input : [];
    const ids = Array.isArray(payload.ids) ? payload.ids : [];
    let revoked = 0;
    for (const item of codes.slice(0, 200)) {
      const code = normalizeRedeemCode(item);
      if (!code) continue;
      const hash = await this.hashRedeemCode(code);
      const result = this.ctx.storage.sql.exec(
        `UPDATE redeem_codes SET revoked = 1 WHERE (code_hash = ? OR code = ?) AND used_count = 0 AND revoked = 0`,
        hash,
        code,
      );
      revoked += result.rowsWritten;
    }
    for (const item of ids.slice(0, 200)) {
      if (typeof item !== "string" || !/^[a-f0-9]{64}$/i.test(item)) continue;
      const result = this.ctx.storage.sql.exec(
        `UPDATE redeem_codes SET revoked = 1 WHERE code_hash = ? AND used_count = 0 AND revoked = 0`,
        item.toLowerCase(),
      );
      revoked += result.rowsWritten;
    }
    return { ok: true, revoked };
  }

  async redeemStoreCode(input: {
    code?: unknown;
    wishId?: unknown;
    vipToken?: unknown;
  }): Promise<
    | { ok: true; perk: StorePerk; wish?: PublicWish; vipToken?: string; pinsRemaining?: number; message: string }
    | { ok: false; error: string }
  > {
    const code = normalizeRedeemCode(input.code);
    if (!code) return { ok: false, error: "bad_code" };
    const wishId = typeof input.wishId === "string" ? input.wishId : "";
    const preparedVip = perkFromCode(code) === "vip" ? await this.issueVipPass() : null;
    const hash = await this.hashRedeemCode(code);
    const result = this.ctx.storage.transactionSync(() => this.consumeCode(hash, code, wishId, preparedVip));
    if (!result.ok) return result;
    return {
      ...result,
      wish: result.wishId ? (await this.getWish(result.wishId)) ?? undefined : undefined,
    };
  }

  async handleStoreWebhook(input: {
    requestId?: string | null;
    body: Record<string, unknown>;
  }): Promise<
    | { ok: true; code: string; perk: StorePerk; expiresAt: number | null; codes: Array<{ code: string; perk: StorePerk; expiresAt: number | null }>; duplicate?: boolean; ignored?: boolean }
    | { ok: false; error: string }
  > {
    const requestId = input.requestId?.trim() || "";
    if (requestId) {
      const seen = this.ctx.storage.sql.exec<WebhookRow>(`SELECT response_json FROM webhook_events WHERE request_id = ?`, requestId).toArray()[0];
      if (seen) return { ...(JSON.parse(seen.response_json) as object), duplicate: true } as never;
    }

    const event = typeof input.body.event === "string" ? input.body.event : "";
    const data = isPlainRecord(input.body.data) ? input.body.data : input.body;
    const orderId = data.id != null ? String(data.id) : typeof input.body.orderId === "string" ? input.body.orderId : "";
    if (orderId) {
      const prior = this.ctx.storage.sql.exec<WebhookRow>(`SELECT response_json FROM webhook_orders WHERE order_id = ?`, orderId).toArray()[0];
      if (prior) {
        const stored = JSON.parse(prior.response_json) as Record<string, unknown>;
        if (requestId) this.rememberWebhook(requestId, orderId, stored);
        return { ...stored, duplicate: true } as never;
      }
    }

    if (event && event !== "order.created" && event !== "order.status.changed" && !input.body.perk) {
      const ignored = { ok: true as const, ignored: true as const, code: "", perk: "pin" as StorePerk, expiresAt: null, codes: [] };
      if (requestId) this.rememberWebhook(requestId, orderId, ignored);
      return ignored;
    }

    const statusCode = orderStatusCode(data);
    if (statusCode === 5 || statusCode === 6) {
      const ignored = { ok: true as const, ignored: true as const, code: "", perk: "pin" as StorePerk, expiresAt: null, codes: [] };
      if (requestId) this.rememberWebhook(requestId, orderId, ignored);
      return ignored;
    }

    const minted = await this.fulfillWebhookOrder(input.body, data, statusCode);
    if (!minted.ok) return minted;
    if (requestId) this.rememberWebhook(requestId, orderId, minted);
    if (orderId && minted.code) {
      this.ctx.storage.sql.exec(
        `INSERT INTO webhook_orders (order_id, request_id, created_at, response_json) VALUES (?, ?, ?, ?)
         ON CONFLICT(order_id) DO NOTHING`,
        orderId,
        requestId || null,
        Date.now(),
        JSON.stringify(minted),
      );
    }
    return minted;
  }

  async readVipPass(tokenRaw: unknown): Promise<VipPassRow | null> {
    if (typeof tokenRaw !== "string" || !tokenRaw.includes(".")) return null;
    const [payload, signature] = tokenRaw.split(".");
    if (!payload || !signature) return null;
    const secret = this.vipSecret();
    const expected = await hmacSha256Hex(secret, payload);
    if (!timingSafeEqual(signature, expected)) return null;
    let parsed: { id?: string; exp?: number };
    try {
      parsed = JSON.parse(atob(payload)) as { id?: string; exp?: number };
    } catch {
      return null;
    }
    if (!parsed.id || (parsed.exp && parsed.exp < Date.now())) return null;
    const hash = await sha256Hex(tokenRaw);
    const row = this.ctx.storage.sql.exec<VipPassRow>(`SELECT token_hash, pins_remaining, created_at, expires_at FROM vip_passes WHERE token_hash = ?`, hash).toArray()[0];
    if (!row || Number(row.expires_at) < Date.now()) return null;
    return row;
  }

  async useVipPerk(input: { vipToken?: unknown; wishId?: unknown; action?: unknown }): Promise<
    { ok: true; wish: PublicWish; pinsRemaining: number } | { ok: false; error: string }
  > {
    const pass = await this.readVipPass(input.vipToken);
    if (!pass) return { ok: false, error: "vip_required" };
    const wishId = typeof input.wishId === "string" ? input.wishId : "";
    if (!this.wishExists(wishId)) return { ok: false, error: "not_found" };
    const action = input.action === "royal" || input.action === "seal" || input.action === "pin" ? input.action : "pin";
    if (action === "pin") {
      if (Number(pass.pins_remaining) <= 0) return { ok: false, error: "no_pins" };
      this.applyPerkToWish("pin", wishId);
      this.ctx.storage.sql.exec(`UPDATE vip_passes SET pins_remaining = pins_remaining - 1 WHERE token_hash = ?`, pass.token_hash);
    } else {
      this.applyPerkToWish(action, wishId);
    }
    const wish = await this.getWish(wishId);
    if (!wish) return { ok: false, error: "not_found" };
    const pins = this.ctx.storage.sql.exec<CountRow>(`SELECT pins_remaining AS n FROM vip_passes WHERE token_hash = ?`, pass.token_hash).one().n;
    return { ok: true, wish, pinsRemaining: pins };
  }

  private consumeCode(
    hash: string,
    plaintext: string,
    wishId: string,
    preparedVip: { token: string; hash: string } | null,
  ):
    | { ok: true; perk: StorePerk; wishId?: string; vipToken?: string; pinsRemaining?: number; message: string }
    | { ok: false; error: string } {
    const row =
      this.ctx.storage.sql
        .exec<CodeRow>(
          `SELECT code, code_hash, code_preview, perk, max_uses, used_count, expires_at, created_at, revoked, source, last_redeemed_at FROM redeem_codes WHERE code_hash = ?`,
          hash,
        )
        .toArray()[0] ??
      this.ctx.storage.sql
        .exec<CodeRow>(
          `SELECT code, code_hash, code_preview, perk, max_uses, used_count, expires_at, created_at, revoked, source, last_redeemed_at FROM redeem_codes WHERE code = ?`,
          plaintext,
        )
        .toArray()[0];
    if (!row || !isStorePerk(row.perk)) return { ok: false, error: "invalid_code" };
    if (row.revoked) return { ok: false, error: "revoked" };
    if (row.expires_at && Number(row.expires_at) < Date.now()) return { ok: false, error: "expired" };
    if (Number(row.used_count) >= Number(row.max_uses)) return { ok: false, error: "used" };
    if (needsWishId(row.perk) && !this.wishExists(wishId)) return { ok: false, error: "wish_required" };

    this.ctx.storage.sql.exec(
      `UPDATE redeem_codes SET used_count = used_count + 1, last_redeemed_at = ? WHERE (code_hash = ? OR code = ?) AND used_count < max_uses AND revoked = 0`,
      Date.now(),
      hash,
      plaintext,
    );
    const updated = this.ctx.storage.sql
      .exec<CodeRow>(`SELECT used_count, max_uses FROM redeem_codes WHERE code_hash = ? OR code = ?`, hash, plaintext)
      .one();
    if (Number(updated.used_count) > Number(updated.max_uses)) return { ok: false, error: "used" };

    if (row.perk === "vip") {
      if (!preparedVip) return { ok: false, error: "vip_failed" };
      const now = Date.now();
      this.ctx.storage.sql.exec(
        `INSERT INTO vip_passes (token_hash, pins_remaining, created_at, expires_at) VALUES (?, ?, ?, ?)`,
        preparedVip.hash,
        VIP_PIN_ALLOWANCE,
        now,
        now + VIP_PASS_TTL_MS,
      );
      if (wishId && this.wishExists(wishId)) this.applyPerkToWish("royal", wishId);
      return {
        ok: true,
        perk: "vip",
        vipToken: preparedVip.token,
        pinsRemaining: VIP_PIN_ALLOWANCE,
        wishId: wishId && this.wishExists(wishId) ? wishId : undefined,
        message: "تم تفعيل باقة VIP على هذا الجهاز.",
      };
    }

    this.applyPerkToWish(row.perk, wishId);
    const message =
      row.perk === "pin" ? "تم تثبيت الرسالة أعلى الجدار لمدة 7 أيام." : row.perk === "royal" ? "أصبحت الرسالة بطاقة ملكية فاخرة." : "تم تفعيل الختم الشمعي والإطار الخاص.";
    return { ok: true, perk: row.perk, wishId, message };
  }

  private applyPerkToWish(perk: StorePerk, wishId: string): void {
    if (perk === "pin") {
      this.ctx.storage.sql.exec(`UPDATE wishes SET is_pinned = 1, pinned_until = ? WHERE id = ?`, Date.now() + PIN_DURATION_MS, wishId);
    } else if (perk === "royal") {
      this.ctx.storage.sql.exec(`UPDATE wishes SET is_royal = 1, vip_badge = 1, theme = 'gold' WHERE id = ?`, wishId);
    } else if (perk === "seal") {
      this.ctx.storage.sql.exec(`UPDATE wishes SET seal_style = ? WHERE id = ?`, SEAL_STYLE_SIGNATURE, wishId);
    }
  }

  private async fulfillWebhookOrder(
    body: Record<string, unknown>,
    data: Record<string, unknown>,
    statusCode: number | null,
  ): Promise<
    | { ok: true; code: string; perk: StorePerk; expiresAt: number | null; codes: Array<{ code: string; perk: StorePerk; expiresAt: number | null }> }
    | { ok: false; error: string }
  > {
    const delivered: Array<{ code: string; perk: StorePerk; expiresAt: number | null }> = [];
    const items = Array.isArray(data.items) ? data.items : [];
    for (const item of items) {
      if (!isPlainRecord(item)) continue;
      const product = isPlainRecord(item.item) ? item.item : {};
      const perk = perkFromProductName(product.name) ?? perkFromProductName(product.slug) ?? perkFromProductName(body.perk);
      const codes = Array.isArray(item.codes) ? item.codes : [];
      for (const entry of codes) {
        const raw = isPlainRecord(entry) ? entry.code : entry;
        const normalized = normalizeRedeemCode(raw);
        if (!normalized) continue;
        const hash = await this.hashRedeemCode(normalized);
        const known =
          this.ctx.storage.sql.exec<CodeRow>(`SELECT code, perk, expires_at FROM redeem_codes WHERE code_hash = ?`, hash).toArray()[0] ??
          this.ctx.storage.sql.exec<CodeRow>(`SELECT code, perk, expires_at FROM redeem_codes WHERE code = ?`, normalized).toArray()[0];
        if (known && isStorePerk(known.perk)) {
          delivered.push({ code: normalized, perk: known.perk, expiresAt: known.expires_at ? Number(known.expires_at) : null });
        }
      }
      if (codes.length === 0 && perk && (statusCode == null || statusCode === 4 || statusCode === 3)) {
        const quantity = Math.min(10, Math.max(1, Number(item.quantity) || 1));
        const generated = await this.generateCodes({ perk, count: quantity, source: "webhook" });
        if (generated.ok) {
          for (const code of generated.codes) delivered.push({ code, perk, expiresAt: generated.expiresAt });
        }
      }
    }

    if (!delivered.length) {
      const perk = perkFromProductName(body.perk) ?? perkFromProductName(body.product) ?? perkFromProductName(body.sku);
      if (!perk) return { ok: false, error: "bad_perk" };
      const generated = await this.generateCodes({ perk, count: 1, source: "webhook" });
      if (!generated.ok) return generated;
      delivered.push({ code: generated.codes[0]!, perk, expiresAt: generated.expiresAt });
    }

    const first = delivered[0]!;
    return { ok: true, code: first.code, perk: first.perk, expiresAt: first.expiresAt, codes: delivered };
  }

  private rememberWebhook(requestId: string, orderId: string, response: unknown): void {
    this.ctx.storage.sql.exec(
      `INSERT INTO webhook_events (request_id, order_id, created_at, response_json) VALUES (?, ?, ?, ?)
       ON CONFLICT(request_id) DO NOTHING`,
      requestId,
      orderId || null,
      Date.now(),
      JSON.stringify(response),
    );
  }

  private async uniqueStoreCode(perk: StorePerk): Promise<string> {
    for (let i = 0; i < 16; i++) {
      const code = formatStoreCode(perk, randomAlphabet(8, STORE_CODE_ALPHABET));
      const hash = await this.hashRedeemCode(code);
      const exists =
        this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM redeem_codes WHERE code_hash = ?`, hash).one().n ||
        this.ctx.storage.sql.exec<CountRow>(`SELECT COUNT(*) AS n FROM redeem_codes WHERE code = ?`, code).one().n;
      if (!exists) return code;
    }
    return formatStoreCode(perk, randomAlphabet(8, STORE_CODE_ALPHABET));
  }

  private vipSecret(): string {
    const existing = this.ctx.storage.sql.exec<KvRow>(`SELECT value FROM app_kv WHERE key = ?`, "vip_pass_secret").toArray()[0];
    if (existing?.value) return existing.value;
    const created = randomHex(32);
    this.ctx.storage.sql.exec(`INSERT INTO app_kv (key, value) VALUES (?, ?)`, "vip_pass_secret", created);
    return created;
  }

  private async issueVipPass(): Promise<{ token: string; hash: string }> {
    const payload = btoa(JSON.stringify({ id: randomId(), iat: Date.now(), exp: Date.now() + VIP_PASS_TTL_MS }));
    const signature = await hmacSha256Hex(this.vipSecret(), payload);
    const token = `${payload}.${signature}`;
    return { token, hash: await sha256Hex(token) };
  }
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.length % 2 === 0 ? hex : `0${hex}`;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function orderStatusCode(data: Record<string, unknown>): number | null {
  if (typeof data.current_status === "number") return data.current_status;
  if (isPlainRecord(data.status) && typeof data.status.status === "number") return data.status.status;
  return null;
}

export function wallStub(env: Env) {
  return env.WISH_WALL.get(env.WISH_WALL.idFromName(WISH_WALL_NAME));
}
