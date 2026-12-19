import { AVATAR_IDS, sanitizeAvatar, type AvatarId } from "../shared/avatars";

export interface Profile {
  name: string;
  avatar: AvatarId;
}

const KEY = "saha:profile";

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { name: "", avatar: "falcon" };
    const data = JSON.parse(raw) as Partial<Profile>;
    return {
      name: typeof data.name === "string" ? data.name.slice(0, 16) : "",
      avatar: sanitizeAvatar(data.avatar, "falcon"),
    };
  } catch {
    return { name: "", avatar: "falcon" };
  }
}

export function saveProfile(profile: Profile): Profile {
  const next = {
    name: profile.name.trim().slice(0, 16),
    avatar: sanitizeAvatar(profile.avatar, "falcon"),
  };
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function displayName(profile: Profile, fallback: string): string {
  return profile.name.trim() || fallback;
}

export { AVATAR_IDS };
