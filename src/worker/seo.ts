import { applySeoToHtml, fallbackHtml, robotsTxt, seoForPath, sitemapXml, webManifest } from "../shared/seo";
import type { Env } from "./env";

const TEXT_HEADERS = {
  "cache-control": "public, max-age=3600",
};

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
  }
  headers.set("content-type", contentType);
  return new Response(method === "HEAD" ? null : body, { status: 200, headers });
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
  const page = seoForPath(url.pathname === "/index.html" ? "/" : url.pathname);
  const source = (await readIndexHtml(request, env)) ?? fallbackHtml(page);
  const html = applySeoToHtml(source, page);
  const headers = new Headers({
    "content-type": "text/html; charset=utf-8",
  });
  if (page.noindex) {
    headers.set("x-robots-tag", "noindex, nofollow");
    headers.set("cache-control", "no-store, max-age=0");
  }
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
}
