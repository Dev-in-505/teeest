import { DurableObject } from "cloudflare:workers";
import {
  HUB_NAME,
  QUEST_IDS,
  allGameIds,
  isPlayerId,
  levelFromXp,
  normalizePlayerId,
  questReward,
  questTarget,
  sanitizeAvatarId,
  sanitizeDisplayName,
  sanitizeGameId,
  sanitizePassword,
  sanitizeSearchQuery,
  sanitizeUsername,
  utcDay,
  xpForResult,
  type AchievementId,
  type FriendCard,
  type FriendRequestCard,
  type GameInvite,
  type LeaderboardRow,
  type MatchHistoryItem,
  type PresenceStats,
  type PublicUser,
  type QuestId,
  type QuestState,
} from "../shared/accounts";
import { isGameId, type GameId } from "../shared/types";
import { hashPassword, hmacSign, hmacVerify, randomId, randomPlayerDigits, randomSecret, verifyPassword } from "./crypto";
import type { Env } from "./env";
import { parseCookie } from "./validate";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ONLINE_MS = 45_000;
const MAX_HISTORY = 20;

interface UserRow extends Record<string, SqlStorageValue> {
  id: string;
  username: string;
  display_name: string;
  player_id: string;
  password_hash: string;
  password_salt: string;
  avatar: string;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  best_streak: number;
  xp: number;
  created_at: number;
  last_seen: number;
}

export interface SessionUser extends PublicUser {
  sessionId: string;
}

type AuthOk = { ok: true; user: PublicUser; cookieValue: string };
type AuthErr = { ok: false; error: string };

export class AccountHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.migrate();
      this.ensureFallbackSecret();
    });
  }

  async signup(input: { username: unknown; password: unknown; displayName?: unknown; avatar?: unknown }): Promise<AuthOk | AuthErr> {
    const username = sanitizeUsername(input.username);
    const password = sanitizePassword(input.password);
    if (!username) return { ok: false, error: "bad_username" };
    if (!password) return { ok: false, error: "bad_password" };
    if (this.findUserByUsername(username)) return { ok: false, error: "username_taken" };

    const now = Date.now();
    const id = randomId("usr_");
    const playerId = this.allocatePlayerId();
    const hashed = await hashPassword(password);
    const displayName = sanitizeDisplayName(input.displayName, username);
    const avatar = sanitizeAvatarId(input.avatar, "falcon");

    this.sql().exec(
      `INSERT INTO users (
        id, username, display_name, player_id, password_hash, password_salt, avatar,
        wins, losses, draws, streak, best_streak, xp, created_at, last_seen
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, ?, ?)`,
      id,
      username,
      displayName,
      playerId,
      hashed.hash,
      hashed.salt,
      avatar,
      now,
      now,
    );
    this.touchPresence(id, now);
    const cookieValue = await this.createSession(id, now);
    return { ok: true, user: this.toPublic(this.mustUser(id)), cookieValue };
  }

  async signin(input: { username: unknown; password: unknown }): Promise<AuthOk | AuthErr> {
    const username = sanitizeUsername(input.username);
    const password = sanitizePassword(input.password);
    if (!username || !password) return { ok: false, error: "bad_credentials" };
    const user = this.findUserByUsername(username);
    if (!user) {
      await hashPassword(password);
      return { ok: false, error: "bad_credentials" };
    }
    const valid = await verifyPassword(password, user.password_hash, user.password_salt);
    if (!valid) return { ok: false, error: "bad_credentials" };
    const now = Date.now();
    this.sql().exec("UPDATE users SET last_seen = ? WHERE id = ?", now, user.id);
    this.touchPresence(user.id, now);
    const cookieValue = await this.createSession(user.id, now);
    return { ok: true, user: this.toPublic(this.mustUser(user.id)), cookieValue };
  }

  async signout(cookieHeader: string | null): Promise<void> {
    const session = await this.readSession(cookieHeader);
    if (!session) return;
    this.sql().exec("DELETE FROM sessions WHERE id = ?", session.sessionId);
  }

  async resolveSession(cookieHeader: string | null): Promise<PublicUser | null> {
    const session = await this.readSession(cookieHeader);
    if (!session) return null;
    const now = Date.now();
    this.sql().exec("UPDATE users SET last_seen = ? WHERE id = ?", now, session.id);
    this.touchPresence(session.id, now);
    return this.toPublic(this.mustUser(session.id));
  }

  async updateProfile(userId: string, input: { displayName?: unknown; avatar?: unknown }): Promise<PublicUser | { error: string }> {
    const user = this.findUserById(userId);
    if (!user) return { error: "unauth" };
    const displayName = input.displayName === undefined ? user.display_name : sanitizeDisplayName(input.displayName, user.display_name);
    const avatar = input.avatar === undefined ? sanitizeAvatarId(user.avatar) : sanitizeAvatarId(input.avatar, sanitizeAvatarId(user.avatar));
    this.sql().exec("UPDATE users SET display_name = ?, avatar = ? WHERE id = ?", displayName, avatar, userId);
    return this.toPublic(this.mustUser(userId));
  }

  async meBundle(userId: string): Promise<{
    user: PublicUser;
    history: MatchHistoryItem[];
    quests: QuestState[];
    invites: GameInvite[];
    friends: FriendCard[];
    incoming: FriendRequestCard[];
    outgoing: FriendRequestCard[];
  } | null> {
    const user = this.findUserById(userId);
    if (!user) return null;
    this.ensureQuests(userId);
    return {
      user: this.toPublic(user),
      history: this.historyFor(userId),
      quests: this.questsFor(userId),
      invites: this.invitesFor(userId),
      friends: this.friendsFor(userId),
      incoming: this.requestsFor(userId, "incoming"),
      outgoing: this.requestsFor(userId, "outgoing"),
    };
  }

  async searchPlayers(userId: string, query: unknown): Promise<Array<Omit<FriendCard, "friendshipId" | "online"> & { online: boolean }>> {
    const q = sanitizeSearchQuery(query);
    if (!q) return [];
    const rows = isPlayerId(q)
      ? this.sql().exec<UserRow>("SELECT * FROM users WHERE player_id = ? LIMIT 8", normalizePlayerId(q)).toArray()
      : this.sql()
          .exec<UserRow>("SELECT * FROM users WHERE username LIKE ? COLLATE NOCASE LIMIT 8", `${q}%`)
          .toArray();
    return rows
      .filter((row) => row.id !== userId)
      .map((row) => ({
        userId: row.id,
        username: row.username,
        displayName: row.display_name,
        playerId: row.player_id,
        avatar: sanitizeAvatarId(row.avatar),
        online: this.isOnline(row.id),
      }));
  }

  async requestFriend(userId: string, query: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
    const q = sanitizeSearchQuery(query);
    if (!q) return { ok: false, error: "bad_query" };
    const target = isPlayerId(q) ? this.findUserByPlayerId(normalizePlayerId(q)) : this.findUserByUsername(q);
    if (!target) return { ok: false, error: "not_found" };
    if (target.id === userId) return { ok: false, error: "self" };
    const existing = this.findFriendship(userId, target.id);
    if (existing?.status === "accepted") return { ok: false, error: "already_friends" };
    if (existing?.status === "pending") return { ok: false, error: "already_pending" };
    const now = Date.now();
    if (existing) {
      this.sql().exec(
        "UPDATE friendships SET requester_id = ?, addressee_id = ?, status = 'pending', created_at = ? WHERE id = ?",
        userId,
        target.id,
        now,
        existing.id,
      );
    } else {
      this.sql().exec(
        "INSERT INTO friendships (id, requester_id, addressee_id, status, created_at) VALUES (?, ?, ?, 'pending', ?)",
        randomId("fr_"),
        userId,
        target.id,
        now,
      );
    }
    return { ok: true };
  }

  async respondFriend(userId: string, friendshipId: unknown, accept: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
    if (typeof friendshipId !== "string" || friendshipId.length > 80) return { ok: false, error: "bad_id" };
    const row = this.sql()
      .exec<{ id: string; requester_id: string; addressee_id: string; status: string }>(
        "SELECT id, requester_id, addressee_id, status FROM friendships WHERE id = ?",
        friendshipId,
      )
      .toArray()[0];
    if (!row || row.addressee_id !== userId || row.status !== "pending") return { ok: false, error: "not_found" };
    this.sql().exec("UPDATE friendships SET status = ? WHERE id = ?", accept ? "accepted" : "declined", friendshipId);
    if (accept) {
      this.unlock(userId, "first_friend");
      this.unlock(row.requester_id, "first_friend");
      this.maybeSocial(userId);
      this.maybeSocial(row.requester_id);
    }
    return { ok: true };
  }

  async removeFriend(userId: string, friendshipId: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
    if (typeof friendshipId !== "string" || friendshipId.length > 80) return { ok: false, error: "bad_id" };
    const row = this.sql()
      .exec<{ id: string; requester_id: string; addressee_id: string; status: string }>(
        "SELECT id, requester_id, addressee_id, status FROM friendships WHERE id = ?",
        friendshipId,
      )
      .toArray()[0];
    if (!row || row.status !== "accepted") return { ok: false, error: "not_found" };
    if (row.requester_id !== userId && row.addressee_id !== userId) return { ok: false, error: "not_found" };
    this.sql().exec("DELETE FROM friendships WHERE id = ?", friendshipId);
    return { ok: true };
  }

  async createInvite(fromUserId: string, toUserId: unknown, roomCode: string, gameId: unknown): Promise<{ ok: true; invite: GameInvite } | { ok: false; error: string }> {
    if (typeof toUserId !== "string") return { ok: false, error: "bad_id" };
    const game = sanitizeGameId(gameId);
    if (!game) return { ok: false, error: "bad_game" };
    if (!this.areFriends(fromUserId, toUserId)) return { ok: false, error: "not_friends" };
    const from = this.findUserById(fromUserId);
    if (!from) return { ok: false, error: "unauth" };
    const invite: GameInvite = {
      id: randomId("inv_"),
      fromUserId,
      fromName: from.display_name,
      fromPlayerId: from.player_id,
      fromAvatar: sanitizeAvatarId(from.avatar),
      roomCode,
      gameId: game,
      createdAt: Date.now(),
    };
    this.sql().exec(
      "INSERT INTO invites (id, from_user_id, to_user_id, room_code, game_id, created_at, seen) VALUES (?, ?, ?, ?, ?, ?, 0)",
      invite.id,
      fromUserId,
      toUserId,
      roomCode,
      game,
      invite.createdAt,
    );
    return { ok: true, invite };
  }

  async dismissInvite(userId: string, inviteId: unknown): Promise<void> {
    if (typeof inviteId !== "string") return;
    this.sql().exec("DELETE FROM invites WHERE id = ? AND to_user_id = ?", inviteId, userId);
  }

  async recordMatch(
    userId: string,
    input: { gameId: unknown; result: unknown; mode: unknown },
  ): Promise<{ user: PublicUser; quests: QuestState[]; unlocked: AchievementId[] } | { error: string }> {
    const user = this.findUserById(userId);
    if (!user) return { error: "unauth" };
    const gameId = sanitizeGameId(input.gameId);
    const result = input.result === "win" || input.result === "loss" || input.result === "draw" ? input.result : null;
    const mode = input.mode === "bot" || input.mode === "friend" || input.mode === "random" ? input.mode : null;
    if (!gameId || !result || !mode) return { error: "bad_match" };

    const before = new Set(this.achievementsFor(userId));
    let wins = user.wins;
    let losses = user.losses;
    let draws = user.draws;
    let streak = user.streak;
    let best = user.best_streak;
    if (result === "win") {
      wins += 1;
      streak += 1;
      best = Math.max(best, streak);
    } else if (result === "loss") {
      losses += 1;
      streak = 0;
    } else {
      draws += 1;
    }
    const gained = xpForResult(result);
    const xp = user.xp + gained;
    this.sql().exec(
      "UPDATE users SET wins = ?, losses = ?, draws = ?, streak = ?, best_streak = ?, xp = ? WHERE id = ?",
      wins,
      losses,
      draws,
      streak,
      best,
      xp,
      userId,
    );
    this.sql().exec(
      "INSERT INTO match_history (id, user_id, game_id, result, mode, xp_gained, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      randomId("mh_"),
      userId,
      gameId,
      result,
      mode,
      gained,
      Date.now(),
    );
    this.trimHistory(userId);
    this.bumpQuests(userId, gameId, result);
    if (wins >= 1) this.unlock(userId, "first_win");
    if (best >= 3) this.unlock(userId, "streak_3");
    if (levelFromXp(xp) >= 5) this.unlock(userId, "level_5");
    this.maybePolymath(userId);
    const after = this.achievementsFor(userId);
    return {
      user: this.toPublic(this.mustUser(userId)),
      quests: this.questsFor(userId),
      unlocked: after.filter((id) => !before.has(id)),
    };
  }

  async leaderboard(sort: unknown): Promise<LeaderboardRow[]> {
    const key = sort === "wins" ? "wins" : sort === "streak" ? "best_streak" : "xp";
    const rows = this.sql()
      .exec<UserRow>(`SELECT * FROM users ORDER BY ${key} DESC, xp DESC, created_at ASC LIMIT 25`)
      .toArray();
    return rows.map((row, index) => ({
      rank: index + 1,
      playerId: row.player_id,
      username: row.username,
      displayName: row.display_name,
      avatar: sanitizeAvatarId(row.avatar),
      xp: row.xp,
      wins: row.wins,
      bestStreak: row.best_streak,
      level: levelFromXp(row.xp),
    }));
  }

  async heartbeat(id: string): Promise<void> {
    if (!id || id.length > 80) return;
    this.touchPresence(id, Date.now());
  }

  async dropPresence(id: string): Promise<void> {
    if (!id || id.length > 80) return;
    this.sql().exec("DELETE FROM presence WHERE id = ?", id);
  }

  async presenceStats(): Promise<PresenceStats> {
    const cutoff = Date.now() - ONLINE_MS;
    this.sql().exec("DELETE FROM presence WHERE last_seen < ?", cutoff - 60_000);
    const online = this.sql().exec<{ n: number }>("SELECT COUNT(*) AS n FROM presence WHERE last_seen >= ?", cutoff).toArray()[0]?.n ?? 0;
    const rooms = this.sql().exec<{ n: number }>("SELECT COUNT(*) AS n FROM active_rooms").toArray()[0]?.n ?? 0;
    return { onlinePlayers: Number(online), activeRooms: Number(rooms) };
  }

  async roomOpened(code: string): Promise<void> {
    if (!code) return;
    this.sql().exec("INSERT OR REPLACE INTO active_rooms (code, opened_at) VALUES (?, ?)", code, Date.now());
  }

  async roomClosed(code: string): Promise<void> {
    this.sql().exec("DELETE FROM active_rooms WHERE code = ?", code);
  }

  async rateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
    const now = Date.now();
    const row = this.sql()
      .exec<{ count: number; window_start: number }>("SELECT count, window_start FROM rate_limits WHERE key = ?", key)
      .toArray()[0];
    if (!row || now - row.window_start >= windowMs) {
      this.sql().exec("INSERT OR REPLACE INTO rate_limits (key, count, window_start) VALUES (?, 1, ?)", key, now);
      return true;
    }
    if (row.count >= limit) return false;
    this.sql().exec("UPDATE rate_limits SET count = count + 1 WHERE key = ?", key);
    return true;
  }

  private sql(): SqlStorage {
    return this.ctx.storage.sql;
  }

  private migrate(): void {
    this.sql().exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        display_name TEXT NOT NULL,
        player_id TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        avatar TEXT NOT NULL,
        wins INTEGER NOT NULL DEFAULT 0,
        losses INTEGER NOT NULL DEFAULT 0,
        draws INTEGER NOT NULL DEFAULT 0,
        streak INTEGER NOT NULL DEFAULT 0,
        best_streak INTEGER NOT NULL DEFAULT 0,
        xp INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS friendships (
        id TEXT PRIMARY KEY,
        requester_id TEXT NOT NULL,
        addressee_id TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invites (
        id TEXT PRIMARY KEY,
        from_user_id TEXT NOT NULL,
        to_user_id TEXT NOT NULL,
        room_code TEXT NOT NULL,
        game_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        seen INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS match_history (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        result TEXT NOT NULL,
        mode TEXT NOT NULL,
        xp_gained INTEGER NOT NULL,
        at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS achievements (
        user_id TEXT NOT NULL,
        badge_id TEXT NOT NULL,
        unlocked_at INTEGER NOT NULL,
        PRIMARY KEY (user_id, badge_id)
      );
      CREATE TABLE IF NOT EXISTS quests (
        user_id TEXT NOT NULL,
        day TEXT NOT NULL,
        quest_id TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, day, quest_id)
      );
      CREATE TABLE IF NOT EXISTS quest_games (
        user_id TEXT NOT NULL,
        day TEXT NOT NULL,
        game_id TEXT NOT NULL,
        PRIMARY KEY (user_id, day, game_id)
      );
      CREATE TABLE IF NOT EXISTS presence (
        id TEXT PRIMARY KEY,
        last_seen INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS active_rooms (
        code TEXT PRIMARY KEY,
        opened_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rate_limits (
        key TEXT PRIMARY KEY,
        count INTEGER NOT NULL,
        window_start INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_users_player ON users(player_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_friend_req ON friendships(requester_id, addressee_id);
    `);
  }

  private ensureFallbackSecret(): void {
    const existing = this.sql().exec<{ value: string }>("SELECT value FROM meta WHERE key = 'session_secret'").toArray()[0];
    if (!existing) {
      this.sql().exec("INSERT INTO meta (key, value) VALUES ('session_secret', ?)", randomSecret());
    }
  }

  private sessionSecret(): string {
    const override = this.env.SESSION_SECRET?.trim();
    if (override) return override;
    const stored = this.sql().exec<{ value: string }>("SELECT value FROM meta WHERE key = 'session_secret'").toArray()[0];
    return stored?.value || randomSecret();
  }

  private async createSession(userId: string, now: number): Promise<string> {
    const sessionId = randomId("ses_");
    this.sql().exec("DELETE FROM sessions WHERE expires_at < ?", now);
    this.sql().exec(
      "INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)",
      sessionId,
      userId,
      now + SESSION_TTL_MS,
      now,
    );
    const sig = await hmacSign(this.sessionSecret(), sessionId);
    return `${sessionId}.${sig}`;
  }

  private async readSession(cookieHeader: string | null): Promise<SessionUser | null> {
    const raw = parseCookie(cookieHeader, "saha_session");
    if (!raw) return null;
    const dot = raw.lastIndexOf(".");
    if (dot < 8) return null;
    const sessionId = raw.slice(0, dot);
    const sig = raw.slice(dot + 1);
    if (!/^ses_[a-f0-9]{32}$/.test(sessionId) || sig.length < 16 || sig.length > 128) return null;
    const ok = await hmacVerify(this.sessionSecret(), sessionId, sig);
    if (!ok) return null;
    const row = this.sql()
      .exec<{ id: string; user_id: string; expires_at: number }>("SELECT id, user_id, expires_at FROM sessions WHERE id = ?", sessionId)
      .toArray()[0];
    if (!row || row.expires_at < Date.now()) {
      if (row) this.sql().exec("DELETE FROM sessions WHERE id = ?", sessionId);
      return null;
    }
    const user = this.findUserById(row.user_id);
    if (!user) return null;
    return { ...this.toPublic(user), sessionId };
  }

  private allocatePlayerId(): string {
    for (let length = 4; length <= 6; length++) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const playerId = `SAHA-${randomPlayerDigits(length)}`;
        if (!this.findUserByPlayerId(playerId)) return playerId;
      }
    }
    return `SAHA-${randomPlayerDigits(6)}${randomPlayerDigits(2)}`.slice(0, 11);
  }

  private findUserByUsername(username: string): UserRow | null {
    return this.sql().exec<UserRow>("SELECT * FROM users WHERE username = ? COLLATE NOCASE", username).toArray()[0] ?? null;
  }

  private findUserByPlayerId(playerId: string): UserRow | null {
    return this.sql().exec<UserRow>("SELECT * FROM users WHERE player_id = ?", playerId).toArray()[0] ?? null;
  }

  private findUserById(id: string): UserRow | null {
    return this.sql().exec<UserRow>("SELECT * FROM users WHERE id = ?", id).toArray()[0] ?? null;
  }

  private mustUser(id: string): UserRow {
    const user = this.findUserById(id);
    if (!user) throw new Error("missing_user");
    return user;
  }

  private toPublic(user: UserRow): PublicUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.display_name,
      playerId: user.player_id,
      avatar: sanitizeAvatarId(user.avatar),
      wins: user.wins,
      losses: user.losses,
      draws: user.draws,
      streak: user.streak,
      bestStreak: user.best_streak,
      xp: user.xp,
      level: levelFromXp(user.xp),
      achievements: this.achievementsFor(user.id),
      createdAt: user.created_at,
    };
  }

  private achievementsFor(userId: string): AchievementId[] {
    return this.sql()
      .exec<{ badge_id: AchievementId }>("SELECT badge_id FROM achievements WHERE user_id = ?", userId)
      .toArray()
      .map((row) => row.badge_id);
  }

  private unlock(userId: string, badge: AchievementId): void {
    this.sql().exec(
      "INSERT OR IGNORE INTO achievements (user_id, badge_id, unlocked_at) VALUES (?, ?, ?)",
      userId,
      badge,
      Date.now(),
    );
  }

  private maybeSocial(userId: string): void {
    const count =
      this.sql()
        .exec<{ n: number }>(
          "SELECT COUNT(*) AS n FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)",
          userId,
          userId,
        )
        .toArray()[0]?.n ?? 0;
    if (Number(count) >= 3) this.unlock(userId, "social_butterfly");
  }

  private maybePolymath(userId: string): void {
    const played = new Set(
      this.sql()
        .exec<{ game_id: string }>("SELECT DISTINCT game_id FROM match_history WHERE user_id = ?", userId)
        .toArray()
        .map((row) => row.game_id),
    );
    if (allGameIds().every((id) => played.has(id))) this.unlock(userId, "polymath");
  }

  private historyFor(userId: string): MatchHistoryItem[] {
    return this.sql()
      .exec<{ game_id: GameId; result: MatchHistoryItem["result"]; mode: MatchHistoryItem["mode"]; xp_gained: number; at: number }>(
        "SELECT game_id, result, mode, xp_gained, at FROM match_history WHERE user_id = ? ORDER BY at DESC LIMIT 12",
        userId,
      )
      .toArray()
      .map((row) => ({
        gameId: row.game_id,
        result: row.result,
        mode: row.mode,
        xpGained: row.xp_gained,
        at: row.at,
      }));
  }

  private trimHistory(userId: string): void {
    this.sql().exec(
      `DELETE FROM match_history WHERE user_id = ? AND id NOT IN (
        SELECT id FROM match_history WHERE user_id = ? ORDER BY at DESC LIMIT ?
      )`,
      userId,
      userId,
      MAX_HISTORY,
    );
  }

  private ensureQuests(userId: string): void {
    const day = utcDay();
    for (const questId of QUEST_IDS) {
      this.sql().exec(
        "INSERT OR IGNORE INTO quests (user_id, day, quest_id, progress, completed) VALUES (?, ?, ?, 0, 0)",
        userId,
        day,
        questId,
      );
    }
  }

  private questsFor(userId: string): QuestState[] {
    this.ensureQuests(userId);
    const day = utcDay();
    return this.sql()
      .exec<{ quest_id: QuestId; progress: number; completed: number }>(
        "SELECT quest_id, progress, completed FROM quests WHERE user_id = ? AND day = ?",
        userId,
        day,
      )
      .toArray()
      .map((row) => ({
        id: row.quest_id,
        progress: row.progress,
        target: questTarget(row.quest_id),
        completed: row.completed === 1,
        xpReward: questReward(row.quest_id),
      }));
  }

  private bumpQuests(userId: string, gameId: GameId, result: "win" | "loss" | "draw"): void {
    this.ensureQuests(userId);
    const day = utcDay();
    this.sql().exec("INSERT OR IGNORE INTO quest_games (user_id, day, game_id) VALUES (?, ?, ?)", userId, day, gameId);
    const distinct =
      this.sql()
        .exec<{ n: number }>("SELECT COUNT(*) AS n FROM quest_games WHERE user_id = ? AND day = ?", userId, day)
        .toArray()[0]?.n ?? 0;
    this.advanceQuest(userId, day, "play_3", 1);
    this.setQuestProgress(userId, day, "play_2_games", Number(distinct));
    if (result === "win") this.advanceQuest(userId, day, "win_2", 1);
  }

  private advanceQuest(userId: string, day: string, questId: QuestId, delta: number): void {
    const row = this.sql()
      .exec<{ progress: number; completed: number }>(
        "SELECT progress, completed FROM quests WHERE user_id = ? AND day = ? AND quest_id = ?",
        userId,
        day,
        questId,
      )
      .toArray()[0];
    if (!row || row.completed === 1) return;
    this.setQuestProgress(userId, day, questId, row.progress + delta);
  }

  private setQuestProgress(userId: string, day: string, questId: QuestId, progress: number): void {
    const target = questTarget(questId);
    const next = Math.min(target, progress);
    const completed = next >= target ? 1 : 0;
    const row = this.sql()
      .exec<{ completed: number }>(
        "SELECT completed FROM quests WHERE user_id = ? AND day = ? AND quest_id = ?",
        userId,
        day,
        questId,
      )
      .toArray()[0];
    this.sql().exec(
      "UPDATE quests SET progress = ?, completed = ? WHERE user_id = ? AND day = ? AND quest_id = ?",
      next,
      completed,
      userId,
      day,
      questId,
    );
    if (completed === 1 && row?.completed !== 1) {
      this.sql().exec("UPDATE users SET xp = xp + ? WHERE id = ?", questReward(questId), userId);
      const user = this.findUserById(userId);
      if (user && levelFromXp(user.xp) >= 5) this.unlock(userId, "level_5");
    }
  }

  private friendsFor(userId: string): FriendCard[] {
    const rows = this.sql()
      .exec<{ id: string; requester_id: string; addressee_id: string }>(
        "SELECT id, requester_id, addressee_id FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)",
        userId,
        userId,
      )
      .toArray();
    const cards: FriendCard[] = [];
    for (const row of rows) {
      const otherId = row.requester_id === userId ? row.addressee_id : row.requester_id;
      const other = this.findUserById(otherId);
      if (!other) continue;
      cards.push({
        userId: other.id,
        username: other.username,
        displayName: other.display_name,
        playerId: other.player_id,
        avatar: sanitizeAvatarId(other.avatar),
        online: this.isOnline(other.id),
        friendshipId: row.id,
      });
    }
    return cards.sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName));
  }

  private requestsFor(userId: string, direction: "incoming" | "outgoing"): FriendRequestCard[] {
    const sql =
      direction === "incoming"
        ? "SELECT id, requester_id AS other_id, created_at FROM friendships WHERE status = 'pending' AND addressee_id = ?"
        : "SELECT id, addressee_id AS other_id, created_at FROM friendships WHERE status = 'pending' AND requester_id = ?";
    return this.sql()
      .exec<{ id: string; other_id: string; created_at: number }>(sql, userId)
      .toArray()
      .flatMap((row) => {
        const other = this.findUserById(row.other_id);
        if (!other) return [];
        return [
          {
            id: row.id,
            userId: other.id,
            username: other.username,
            displayName: other.display_name,
            playerId: other.player_id,
            avatar: sanitizeAvatarId(other.avatar),
            createdAt: row.created_at,
          },
        ];
      });
  }

  private invitesFor(userId: string): GameInvite[] {
    const cutoff = Date.now() - 30 * 60 * 1000;
    this.sql().exec("DELETE FROM invites WHERE created_at < ?", cutoff);
    return this.sql()
      .exec<{
        id: string;
        from_user_id: string;
        room_code: string;
        game_id: string;
        created_at: number;
      }>("SELECT id, from_user_id, room_code, game_id, created_at FROM invites WHERE to_user_id = ? ORDER BY created_at DESC LIMIT 12", userId)
      .toArray()
      .flatMap((row) => {
        const from = this.findUserById(row.from_user_id);
        if (!from || !isGameId(row.game_id)) return [];
        return [
          {
            id: row.id,
            fromUserId: from.id,
            fromName: from.display_name,
            fromPlayerId: from.player_id,
            fromAvatar: sanitizeAvatarId(from.avatar),
            roomCode: row.room_code,
            gameId: row.game_id,
            createdAt: row.created_at,
          },
        ];
      });
  }

  private findFriendship(a: string, b: string): { id: string; status: string } | null {
    return (
      this.sql()
        .exec<{ id: string; status: string }>(
          `SELECT id, status FROM friendships
           WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
           ORDER BY created_at DESC LIMIT 1`,
          a,
          b,
          b,
          a,
        )
        .toArray()[0] ?? null
    );
  }

  private areFriends(a: string, b: string): boolean {
    return this.findFriendship(a, b)?.status === "accepted";
  }

  private touchPresence(id: string, now: number): void {
    this.sql().exec("INSERT OR REPLACE INTO presence (id, last_seen) VALUES (?, ?)", id, now);
  }

  private isOnline(userId: string): boolean {
    const row = this.sql().exec<{ last_seen: number }>("SELECT last_seen FROM presence WHERE id = ?", userId).toArray()[0];
    return Boolean(row && Date.now() - row.last_seen <= ONLINE_MS);
  }
}

export function hubStub(env: Env) {
  return env.ACCOUNT_HUB.get(env.ACCOUNT_HUB.idFromName(HUB_NAME));
}
