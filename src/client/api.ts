import type {
  FriendCard,
  FriendRequestCard,
  GameInvite,
  LeaderboardRow,
  MatchHistoryItem,
  PaymentConfig,
  PresenceStats,
  PublicUser,
  QuestState,
} from "../shared/accounts";
import type { AvatarId } from "../shared/avatars";
import type { GameId, GameOptions } from "../shared/types";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json()) as T & { ok?: boolean; error?: string };
  if (!res.ok || data.ok === false) {
    const error = new Error(data.error || "request_failed") as Error & { status: number; code: string };
    error.status = res.status;
    error.code = data.error || "request_failed";
    throw error;
  }
  return data;
}

export interface MeBundle {
  user: PublicUser | null;
  history?: MatchHistoryItem[];
  quests?: QuestState[];
  invites?: GameInvite[];
  friends?: FriendCard[];
  incoming?: FriendRequestCard[];
  outgoing?: FriendRequestCard[];
}

export function fetchMe(): Promise<MeBundle> {
  return api<MeBundle>("/api/auth/me");
}

export function signup(username: string, password: string, displayName: string): Promise<{ user: PublicUser }> {
  return api("/api/auth/signup", { method: "POST", body: JSON.stringify({ username, password, displayName }) });
}

export function signin(username: string, password: string): Promise<{ user: PublicUser }> {
  return api("/api/auth/signin", { method: "POST", body: JSON.stringify({ username, password }) });
}

export function signout(): Promise<{ ok: boolean }> {
  return api("/api/auth/signout", { method: "POST" });
}

export function saveAccountProfile(displayName: string, avatar: AvatarId): Promise<{ user: PublicUser }> {
  return api("/api/auth/profile", { method: "PATCH", body: JSON.stringify({ displayName, avatar }) });
}

export function recordBotProgress(gameId: GameId, result: "win" | "loss" | "draw") {
  return api<{ user: PublicUser; quests: QuestState[] }>("/api/progress", {
    method: "POST",
    body: JSON.stringify({ gameId, result, mode: "bot" }),
  });
}

export function searchPlayers(query: string) {
  return api<{ rows: Array<Omit<FriendCard, "friendshipId">> }>(`/api/friends/search?q=${encodeURIComponent(query)}`);
}

export function requestFriend(query: string) {
  return api("/api/friends/request", { method: "POST", body: JSON.stringify({ query }) });
}

export function acceptFriend(id: string) {
  return api("/api/friends/accept", { method: "POST", body: JSON.stringify({ id }) });
}

export function declineFriend(id: string) {
  return api("/api/friends/decline", { method: "POST", body: JSON.stringify({ id }) });
}

export function removeFriend(id: string) {
  return api("/api/friends/remove", { method: "POST", body: JSON.stringify({ id }) });
}

export function inviteFriend(friendUserId: string, gameId: GameId, options: GameOptions) {
  return api<{ code: string; gameId: GameId; options: GameOptions }>("/api/friends/invite", {
    method: "POST",
    body: JSON.stringify({ friendUserId, gameId, options }),
  });
}

export function dismissInvite(id: string) {
  return api("/api/invites/dismiss", { method: "POST", body: JSON.stringify({ id }) });
}

export function fetchLeaderboard(sort: "xp" | "wins" | "streak") {
  return api<{ rows: LeaderboardRow[] }>(`/api/leaderboard?sort=${sort}`);
}

export function fetchConfig() {
  return api<{ payments: PaymentConfig }>("/api/config");
}

export function heartbeat(guest: string) {
  return api<PresenceStats & { ok: boolean }>("/api/presence/heartbeat", {
    method: "POST",
    body: JSON.stringify({ guestId: guest }),
  });
}

export function fetchPresence() {
  return api<PresenceStats & { ok: boolean }>("/api/presence");
}

export function guestId(): string {
  const key = "saha:guest";
  const existing = localStorage.getItem(key);
  if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return existing;
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const next = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(key, next);
  return next;
}
