import type { AvatarId } from "../shared/avatars";

const PALETTE: Record<AvatarId, { bg: string; accent: string; face: string }> = {
  falcon: { bg: "#16324f", accent: "#39f3ff", face: "#f4d7a8" },
  lion: { bg: "#4a2a12", accent: "#ffc857", face: "#f0b35a" },
  cat: { bg: "#3a2148", accent: "#ff4ecd", face: "#f3c7e6" },
  robot: { bg: "#1b2a3a", accent: "#7dffb3", face: "#c9d7e8" },
  star: { bg: "#2a2150", accent: "#ffe08a", face: "#fff4c8" },
  ghost: { bg: "#1c2438", accent: "#b9c7ff", face: "#eef2ff" },
  palm: { bg: "#163528", accent: "#7dffb3", face: "#d8f5c8" },
  rocket: { bg: "#2a1838", accent: "#ff4ecd", face: "#ffd6ea" },
};

export function avatarSvg(id: AvatarId, size = 56): string {
  const p = PALETTE[id];
  const face =
    id === "robot"
      ? `<rect x="18" y="20" width="28" height="22" rx="6" fill="${p.face}"/><rect x="23" y="27" width="6" height="6" rx="1" fill="#102033"/><rect x="35" y="27" width="6" height="6" rx="1" fill="#102033"/><rect x="26" y="36" width="12" height="2.5" rx="1" fill="#102033"/>`
      : id === "star"
        ? `<polygon points="32,14 36,26 49,26 38,34 42,46 32,38 22,46 26,34 15,26 28,26" fill="${p.accent}"/>`
        : id === "ghost"
          ? `<path d="M18 30c0-9 6-16 14-16s14 7 14 16v16l-5-4-5 4-4-4-5 4-5-4-4 4z" fill="${p.face}"/><circle cx="27" cy="30" r="2.2" fill="#1a2238"/><circle cx="37" cy="30" r="2.2" fill="#1a2238"/>`
          : id === "rocket"
            ? `<path d="M32 12c8 8 10 18 8 28l-8 6-8-6c-2-10 0-20 8-28z" fill="${p.face}"/><circle cx="32" cy="28" r="4" fill="${p.accent}"/><path d="M24 40l-6 10 10-4M40 40l6 10-10-4" fill="${p.accent}"/>`
            : id === "palm"
              ? `<rect x="30" y="30" width="4" height="18" rx="2" fill="#c9843a"/><path d="M32 30c-10-2-16-10-14-16 8 2 12 8 14 16zm0 0c10-2 16-10 14-16-8 2-12 8-14 16zm0 0c-2-10 2-18 10-20-2 8-6 14-10 20z" fill="${p.accent}"/>`
              : `<circle cx="32" cy="30" r="13" fill="${p.face}"/><circle cx="27" cy="28" r="2" fill="#1a2238"/><circle cx="37" cy="28" r="2" fill="#1a2238"/><path d="M27 35c2 3 8 3 10 0" fill="none" stroke="#1a2238" stroke-width="1.6" stroke-linecap="round"/>${
                  id === "falcon"
                    ? `<path d="M18 24c6-10 22-10 28 0" fill="none" stroke="${p.accent}" stroke-width="3"/><path d="M20 22l-6-6M44 22l6-6" stroke="${p.accent}" stroke-width="2.4" stroke-linecap="round"/>`
                    : id === "lion"
                      ? `<circle cx="32" cy="30" r="17" fill="none" stroke="${p.accent}" stroke-width="5"/>`
                      : `<path d="M20 22l-4-10 10 6M44 22l4-10-10 6" fill="${p.face}"/>`
                }`;
  return `<svg class="avatar-svg" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="${p.bg}"/><circle cx="32" cy="32" r="28" fill="none" stroke="${p.accent}" stroke-width="2.4"/>${face}</svg>`;
}
