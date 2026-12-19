export const AVATAR_IDS = ["falcon", "lion", "cat", "robot", "star", "ghost", "palm", "rocket"] as const;
export type AvatarId = (typeof AVATAR_IDS)[number];

export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === "string" && (AVATAR_IDS as readonly string[]).includes(value);
}

export function sanitizeAvatar(raw: unknown, fallback: AvatarId = "star"): AvatarId {
  return isAvatarId(raw) ? raw : fallback;
}

export const AVATAR_EMOJI: Record<AvatarId, string> = {
  falcon: "🦅",
  lion: "🦁",
  cat: "🐱",
  robot: "🤖",
  star: "⭐",
  ghost: "👻",
  palm: "🌴",
  rocket: "🚀",
};
