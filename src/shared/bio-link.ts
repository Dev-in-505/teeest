import { SITE_ORIGIN } from "./seo";
import { HANDLE_MAX, RECIPIENT_NAME_MAX } from "./wishes";

export type BioLinkMode = "name" | "handle";

export interface WritePrefill {
  mode: BioLinkMode;
  recipient: string;
}

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;

export function sanitizeBioValue(mode: BioLinkMode, raw: string): string {
  const cleaned = raw.replace(CONTROL_CHARS, "").replace(/\s+/g, " ").trim();
  if (mode === "handle") return cleaned.replace(/^@+/, "").slice(0, HANDLE_MAX);
  return cleaned.slice(0, RECIPIENT_NAME_MAX);
}

export function buildBioLink(mode: BioLinkMode, raw: string, origin = SITE_ORIGIN): string {
  const url = new URL("/write", origin);
  const value = sanitizeBioValue(mode, raw);
  if (!value) return url.toString();
  url.searchParams.set(mode === "handle" ? "user" : "to", value);
  return url.toString();
}

export function parseWriteQuery(search: string | URLSearchParams): WritePrefill | null {
  const params =
    typeof search === "string"
      ? new URLSearchParams(search.startsWith("?") ? search.slice(1) : search)
      : search;
  const user = sanitizeBioValue("handle", params.get("user") || "");
  if (user) return { mode: "handle", recipient: user };
  const to = sanitizeBioValue("name", params.get("to") || "");
  if (to) return { mode: "name", recipient: to };
  return null;
}

export function hasLuxuryPerk(wish: { isRoyal?: boolean; vipBadge?: boolean; sealStyle?: string | null }): boolean {
  return Boolean(wish.isRoyal || wish.vipBadge || wish.sealStyle);
}
