import type { AvatarId } from "./avatars";
import type { GameId, GameOptions, Seat, Winner } from "./types";

export const REACTIONS = ["😂", "🔥", "😎", "👏", "😤", "❤️", "🤯", "🎯"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const PRESETS = ["gg", "wow", "focus", "luck", "fire", "again"] as const;
export type PresetId = (typeof PRESETS)[number];

export function isReaction(value: unknown): value is Reaction {
  return typeof value === "string" && (REACTIONS as readonly string[]).includes(value);
}

export function isPreset(value: unknown): value is PresetId {
  return typeof value === "string" && (PRESETS as readonly string[]).includes(value);
}

export interface PublicPlayer {
  seat: Seat;
  name: string;
  avatar: AvatarId;
  connected: boolean;
}

export interface RoomSnapshot {
  code: string;
  gameId: GameId;
  options: GameOptions;
  status: "waiting" | "playing" | "finished" | "abandoned";
  players: [PublicPlayer | null, PublicPlayer | null];
  you: Seat | null;
  series: [number, number];
  rematch: [boolean, boolean];
  winner: Winner;
  game: unknown;
  serverNow: number;
}

export type ClientRoomMessage =
  | { type: "hello"; token: string; name?: string; avatar?: string }
  | { type: "move"; move: unknown }
  | { type: "rematch" }
  | { type: "react"; emoji?: string; preset?: string }
  | { type: "ping"; t?: number };

export type ServerRoomMessage =
  | { type: "welcome"; you: Seat; snapshot: RoomSnapshot }
  | { type: "state"; snapshot: RoomSnapshot }
  | { type: "reaction"; from: Seat; emoji?: Reaction; preset?: PresetId }
  | { type: "error"; code: string; message: string }
  | { type: "pong"; t?: number };

export type ClientMatchMessage =
  | { type: "hello"; token: string; name?: string; avatar?: string; options?: GameOptions }
  | { type: "cancel" }
  | { type: "ping"; t?: number };

export type ServerMatchMessage =
  | { type: "queued"; position: number }
  | { type: "matched"; code: string; seat: Seat; gameId: GameId; options: GameOptions }
  | { type: "error"; code: string; message: string }
  | { type: "pong"; t?: number };

export function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return null;
  if (raw.length > 4000) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
