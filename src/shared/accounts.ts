import { isAvatarId, type AvatarId } from "./avatars";
import { GAME_IDS, isGameId, type GameId } from "./types";

export const PLAYER_ID_RE = /^SAHA-\d{4,6}$/;
export const USERNAME_RE = /^[A-Za-z0-9_\u0600-\u06FF]{3,16}$/;
export const SESSION_COOKIE = "saha_session";
export const HUB_NAME = "saha-hub";

export const ACHIEVEMENT_IDS = [
  "first_win",
  "streak_3",
  "social_butterfly",
  "polymath",
  "first_friend",
  "level_5",
] as const;
export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export const QUEST_IDS = ["win_2", "play_2_games", "play_3"] as const;
export type QuestId = (typeof QUEST_IDS)[number];

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  playerId: string;
  avatar: AvatarId;
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
  xp: number;
  level: number;
  achievements: AchievementId[];
  createdAt: number;
}

export interface FriendCard {
  userId: string;
  username: string;
  displayName: string;
  playerId: string;
  avatar: AvatarId;
  online: boolean;
  friendshipId: string;
}

export interface FriendRequestCard {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  playerId: string;
  avatar: AvatarId;
  createdAt: number;
}

export interface GameInvite {
  id: string;
  fromUserId: string;
  fromName: string;
  fromPlayerId: string;
  fromAvatar: AvatarId;
  roomCode: string;
  gameId: GameId;
  createdAt: number;
}

export interface MatchHistoryItem {
  gameId: GameId;
  result: "win" | "loss" | "draw";
  mode: "bot" | "friend" | "random";
  xpGained: number;
  at: number;
}

export interface QuestState {
  id: QuestId;
  progress: number;
  target: number;
  completed: boolean;
  xpReward: number;
}

export interface LeaderboardRow {
  rank: number;
  playerId: string;
  username: string;
  displayName: string;
  avatar: AvatarId;
  xp: number;
  wins: number;
  bestStreak: number;
  level: number;
}

export interface PresenceStats {
  onlinePlayers: number;
  activeRooms: number;
}

export interface PaymentConfig {
  stripe: string | null;
  paypal: string | null;
  moyasar: string | null;
  buyMeACoffee: string | null;
  stcPay: string | null;
}

export function isPlayerId(value: unknown): value is string {
  return typeof value === "string" && PLAYER_ID_RE.test(value.trim().toUpperCase());
}

export function normalizePlayerId(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isUsername(value: unknown): value is string {
  return typeof value === "string" && USERNAME_RE.test(value.trim());
}

export function sanitizeUsername(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  return USERNAME_RE.test(value) ? value : null;
}

export function sanitizePassword(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  if (raw.length < 8 || raw.length > 72) return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  return raw;
}

export function sanitizeDisplayName(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 16);
  return cleaned || fallback;
}

export function sanitizeSearchQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim().slice(0, 24);
  if (!value) return null;
  if (isPlayerId(value) || isUsername(value)) return value;
  return null;
}

export function levelFromXp(xp: number): number {
  return 1 + Math.floor(Math.max(0, xp) / 100);
}

export function xpForResult(result: "win" | "loss" | "draw"): number {
  if (result === "win") return 40;
  if (result === "draw") return 15;
  return 8;
}

export function isAchievementId(value: unknown): value is AchievementId {
  return typeof value === "string" && (ACHIEVEMENT_IDS as readonly string[]).includes(value);
}

export function isQuestId(value: unknown): value is QuestId {
  return typeof value === "string" && (QUEST_IDS as readonly string[]).includes(value);
}

export function questTarget(id: QuestId): number {
  if (id === "win_2") return 2;
  if (id === "play_2_games") return 2;
  return 3;
}

export function questReward(id: QuestId): number {
  if (id === "win_2") return 50;
  if (id === "play_2_games") return 35;
  return 25;
}

export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function sanitizeAvatarId(raw: unknown, fallback: AvatarId = "falcon"): AvatarId {
  return isAvatarId(raw) ? raw : fallback;
}

export function sanitizeGameId(raw: unknown): GameId | null {
  return typeof raw === "string" && isGameId(raw) ? raw : null;
}

export function allGameIds(): readonly GameId[] {
  return GAME_IDS;
}

export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}

export function publicPaymentUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > 500) return null;
  return isHttpsUrl(value) ? value : null;
}

export function publicStcPayInfo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const value = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 80);
  return value || null;
}
