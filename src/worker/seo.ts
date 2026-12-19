import { applySeoToHtml, fallbackHtml, isKnownSpaPath, robotsTxt, seoForPath, sitemapXml, webManifest } from "../shared/seo";
import type { Env } from "./env";

const TEXT_HEADERS = {
  "cache-control": "public, max-age=3600",
};

export const IMMUTABLE_ASSET_CACHE = "public, max-age=31536000, immutable";
export const DAY_ASSET_CACHE = "public, max-age=86400";
export const NO_STORE_CACHE = "no-store, max-age=0";

const DAY_CACHE_PATHS = new Set(["/developer.jpg", "/og-maktoub.png", "/manifest.webmanifest"]);

export const GSC_VERIFICATION_PATH = "/google1d33acda798bb1fd.html";
export const GSC_VERIFICATION_BODY = "google-site-verification: google1d33acda798bb1fd.html";

export function isSeoFilePath(pathname: string): boolean {
  return pathname === "/robots.txt" || pathname === "/sitemap.xml" || pathname === "/manifest.webmanifest";
}

export function isGoogleVerificationPath(pathname: string): boolean {
  return pathname === GSC_VERIFICATION_PATH;
}

export function googleVerificationResponse(method: string): Response {
  const headers = new Headers({
    "content-type": "text/html",
    "cache-control": "public, max-age=300",
  });
  return new Response(method === "HEAD" ? null : GSC_VERIFICATION_BODY, { status: 200, headers });
}

export function isHtmlDocumentPath(pathname: string): boolean {
  if (pathname.startsWith("/api/")) return false;
  if (isSeoFilePath(pathname)) return false;
  if (pathname === "/index.html") return true;
  return !/\.[a-zA-Z0-9]+$/.test(pathname);
}

export function seoFileResponse(pathname: string, method: string): Response {
  const headers = new Headers(TEXT_HEADERS);
  let body = robotsTxt();
  let contentType = "text/plain; charset=utf-8";
  if (pathname === "/sitemap.xml") {
    body = sitemapXml();
    contentType = "application/xml; charset=utf-8";
  } else if (pathname === "/manifest.webmanifest") {
    body = webManifest();
    contentType = "application/manifest+json; charset=utf-8";
    headers.set("cache-control", DAY_ASSET_CACHE);
  }
  headers.set("content-type", contentType);
  return new Response(method === "HEAD" ? null : body, { status: 200, headers });
}

export function cacheControlForPath(pathname: string): string | null {
  if (pathname.startsWith("/api/") || pathname === "/admin" || pathname.startsWith("/admin/")) {
    return NO_STORE_CACHE;
  }
  if (pathname.startsWith("/assets/")) return IMMUTABLE_ASSET_CACHE;
  if (DAY_CACHE_PATHS.has(pathname)) return DAY_ASSET_CACHE;
  return null;
}

export function applyAssetCacheHeaders(response: Response, pathname: string): Response {
  const cacheControl = cacheControlForPath(pathname);
  if (!cacheControl) return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", cacheControl);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function readIndexHtml(request: Request, env: Env): Promise<string | null> {
  try {
    const asset = await env.ASSETS.fetch(new Request(new URL("/index.html", request.url), { method: "GET" }));
    const type = asset.headers.get("content-type") || "";
    if (!asset.ok || (type && !type.includes("text/html") && !type.includes("application/octet-stream"))) return null;
    const html = await asset.text();
    return html.includes("<html") ? html : null;
  } catch {
    return null;
  }
}

export async function htmlDocumentResponse(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const known = isKnownSpaPath(url.pathname);
  const page = seoForPath(url.pathname === "/index.html" ? "/" : url.pathname);
  const source = (await readIndexHtml(request, env)) ?? fallbackHtml(page);
  const html = applySeoToHtml(source, page);
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
  });
  if (page.noindex || !known) {
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  if (page.path === "/admin") {
    headers.set("cache-control", NO_STORE_CACHE);
    headers.set("x-robots-tag", "noindex, nofollow");
  }
  return new Response(request.method === "HEAD" ? null : html, { status: known ? 200 : 404, headers });
}
