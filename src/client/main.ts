import {
  type HintUnlock,
  type PrivateReply,
  type PublicReply,
  type PublicWish,
  type TrendName,
  type VipCard,
  type WishCategory,
} from "../shared/wishes";
import { STORE_PRODUCTS, perkBuyUrl, rmzCodesTxt, type StorePerk } from "../shared/store";
import {
  answerQuiz,
  checkCoupon,
  createReply,
  createWish,
  deleteReply,
  deleteWish,
  deleteWishByToken,
  fetchAdminCodes,
  fetchAdminSession,
  fetchConfig,
  fetchHighlights,
  fetchPrivateInbox,
  fetchReplies,
  fetchTrend,
  fetchWish,
  fetchWishes,
  generateAdminCodes,
  hideReply,
  likeWish,
  loginAdmin,
  logoutAdmin,
  redeemCoupon,
  redeemStoreCode,
  reportReply,
  reportWish,
  revokeAdminCodes,
  sendPrivateReply,
  sendSupport,
  unlockHint,
  useVipPerk,
  type ConfigResponse,
} from "./api";
import { t, type Lang } from "./i18n";
import { SITE_ORIGIN, seoForPath } from "../shared/seo";
import { buildBioLink, hasLuxuryPerk, parseWriteQuery, type BioLinkMode } from "../shared/bio-link";
import { shareWishCard } from "./share-card";

const TOKENS_KEY = "saha_wish_tokens";
const REPLY_TOKENS_KEY = "saha_reply_tokens";
const LIKED_KEY = "saha_liked_wishes";
const SAVED_KEY = "saha_saved_wishes";
const LANG_KEY = "saha_lang";
const THEME_KEY = "saha_theme";
const DRAFT_KEY = "saha_draft";
const BLOCKED_KEY = "saha_blocked";
const ARCHIVE_KEY = "saha_archive";
const CODES_KEY = "saha_reply_codes";
const VIP_TOKEN_KEY = "saha_vip_token";
const LAST_POST_KEY = "saha_last_post";

type View = "home" | "name" | "write" | "mine" | "trend" | "store" | "admin" | "about" | "terms" | "privacy" | "contact" | "missing";

const DUAS = [
  { text: "﴿مَّا يَلْفِظُ مِن قَوْلٍ إِلَّا لَدَيْهِ رَقِيبٌ عَتِيدٌ﴾", source: "سورة ق، الآية 18" },
  { text: "﴿أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ﴾", source: "سورة الرعد، الآية 28" },
  { text: "﴿فَإِنَّ مَعَ الْعُسْرِ يُسْرًا﴾", source: "سورة الشرح، الآية 5" },
  { text: "﴿وَقُل رَّبِّ زِدْنِي عِلْمًا﴾", source: "سورة طه، الآية 114" },
  { text: "﴿رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ﴾", source: "سورة البقرة، الآية 201" },
  { text: "﴿إِنَّ اللَّهَ مَعَ الصَّابِرِينَ﴾", source: "سورة البقرة، الآية 153" },
  { text: "﴿وَمَن يَتَوَكَّلْ عَلَى اللَّهِ فَهُوَ حَسْبُهُ﴾", source: "سورة الطلاق، الآية 3" },
  { text: "اللهم إنك عفو تحب العفو فاعف عنا", source: "دعاء" },
];

const app = document.querySelector<HTMLDivElement>("#app")!;

const state = {
  lang: (localStorage.getItem(LANG_KEY) === "en" ? "en" : "ar") as Lang,
  theme: localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light",
  view: "home" as View,
  nameQuery: "",
  handleQuery: "",
  searchMode: "name" as "name" | "handle",
  composeAnonymous: true,
  composeCategory: "message" as WishCategory,
  composeText: "",
  composeName: "",
  composeRecipient: "",
  composeHandle: "",
  composeMode: "name" as "name" | "handle",
  composePerk: "",
  wishes: [] as PublicWish[],
  filteredTotal: 0,
  loading: false,
  searched: false,
  resultsSettled: false,
  opened: new Set<string>(),
  duaIndex: 0,
  sentShare: "",
  sending: false,
  config: null as ConfigResponse | null,
  openReplies: new Set<string>(),
  replies: new Map<string, PublicReply[]>(),
  mineTab: "published" as "published" | "drafts" | "archive" | "blocked" | "codes",
  trend: [] as TrendName[],
  vip: [] as VipCard[],
  coupon: "",
  couponOk: false,
  vipName: "",
  vipHandle: "",
  vipMessage: "",
  supportKind: "inquiry",
  supportText: "",
  tokenPaste: "",
  privateCode: "",
  privateText: "",
  ageOk: false,
  inbox: [] as PrivateReply[],
  redeemCode: "",
  redeemWishId: "",
  suggestions: [] as string[],
  highlights: { pinned: [] as PublicWish[], loved: [] as PublicWish[], trending: [] as TrendName[] },
  adminSecret: "",
  adminPerk: "pin" as StorePerk,
  adminCount: 10,
  adminDays: "",
  adminMaxUses: 1,
  adminCodes: [] as string[],
  adminStats: { total: 0, redeemed: 0, active: 0, revoked: 0 },
  adminUnused: [] as Array<{ id: string; code: string; preview: string; perk: StorePerk }>,
  storeOpen: false,
  adminUnlocked: false,
  hintOpen: false,
  hintHandle: "",
  hintName: "",
  hintPhone: "",
  hintUnlock: "now" as HintUnlock,
  quizOpen: false,
  quizQuestion: "",
  quizAnswer: "",
  withReplyCode: false,
  shareOpen: false,
  bioMode: "name" as BioLinkMode,
  bioValue: "",
  shimmered: new Set<string>(),
};

let duaTimer = 0;

function readMap(key: string): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "{}") as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function writeMap(key: string, value: Record<string, string>): void {
  localStorage.setItem(key, JSON.stringify(value));
}
function readSet(key: string): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]") as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}
function writeSet(key: string, value: Set<string>): void {
  localStorage.setItem(key, JSON.stringify([...value]));
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function toast(message: string): void {
  let node = document.querySelector<HTMLDivElement>(".toast");
  if (!node) {
    node = el("div", "toast");
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add("show");
  window.setTimeout(() => node?.classList.remove("show"), 2200);
}
function authorLabel(wish: { isAnonymous: boolean; authorName: string | null }): string {
  const copy = t(state.lang);
  if (wish.isAnonymous) return copy.anonymousAuthor;
  return wish.authorName || copy.guestAuthor;
}
function authorKey(wish: PublicWish): string {
  return wish.isAnonymous ? `anon:${wish.id}` : `name:${wish.authorName || "guest"}`;
}
function localeDigits(value: string | number): string {
  const raw = String(value);
  if (state.lang !== "ar") return raw;
  return raw.replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[Number(digit)] ?? digit);
}
function relativeTime(createdAt: number): string {
  const copy = t(state.lang);
  const delta = Math.max(0, Date.now() - createdAt);
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return copy.justNow;
  if (minutes < 60) return `${localeDigits(minutes)}${copy.minutes}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${localeDigits(hours)}${copy.hours}`;
  return `${localeDigits(Math.floor(hours / 24))}${copy.days}`;
}
function applyChrome(): void {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset.theme = state.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", state.theme === "dark" ? "#0D1518" : "#0F4C5C");
}
function applySeo(): void {
  const seo = seoForPath(location.pathname);
  document.title = seo.title;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.setAttribute("content", seo.description);
  const robots = document.querySelector('meta[name="robots"]');
  if (robots) robots.setAttribute("content", seo.robots);
  const canonical = document.querySelector('link[rel="canonical"]');
  if (canonical) canonical.setAttribute("href", seo.canonical);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute("content", seo.title);
  const ogDescription = document.querySelector('meta[property="og:description"]');
  if (ogDescription) ogDescription.setAttribute("content", seo.description);
  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) ogUrl.setAttribute("content", seo.canonical);
}
function errorMessage(error: unknown): string {
  const copy = t(state.lang);
  const code = error && typeof error === "object" && "code" in error ? String((error as { code?: string }).code) : "";
  if (code === "rate_limited") return copy.rateLimited;
  if (code === "bad_text") return copy.tooShort;
  if (code === "hint_locked") return copy.hintLocked;
  if (code === "duplicate") return copy.duplicatePost;
  if (code === "wish_required") return copy.redeemNeedWish;
  if (code === "bad_code" || code === "invalid_code") return copy.codeInvalid;
  if (code === "used") return copy.codeUsed;
  if (code === "expired") return copy.codeExpired;
  if (code === "revoked") return copy.codeRevoked;
  if (code === "unauthorized" || code === "admin_unconfigured") return copy.error;
  return copy.error;
}
function vipToken(): string {
  return localStorage.getItem(VIP_TOKEN_KEY) || "";
}
function isVip(): boolean {
  return Boolean(vipToken());
}
function go(path: string): void {
  history.pushState({}, "", path);
  void route();
}
function saveDraft(): void {
  localStorage.setItem(
    DRAFT_KEY,
    JSON.stringify({
      text: state.composeText,
      recipient: state.composeRecipient,
      name: state.composeName,
      anonymous: state.composeAnonymous,
      handle: state.composeHandle,
      mode: state.composeMode,
    }),
  );
}
function loadDraft(): void {
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as Record<string, unknown> | null;
    if (!draft) return;
    state.composeText = typeof draft.text === "string" ? draft.text : "";
    state.composeRecipient = typeof draft.recipient === "string" ? draft.recipient : "";
    state.composeName = typeof draft.name === "string" ? draft.name : "";
    state.composeAnonymous = draft.anonymous !== false;
    state.composeHandle = typeof draft.handle === "string" ? draft.handle : "";
    state.composeMode = draft.mode === "handle" ? "handle" : "name";
  } catch {
    /* ignore broken drafts */
  }
}
function icon(paths: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = paths;
  return svg;
}
function currentRecipient(): string {
  return (state.searchMode === "name" ? state.nameQuery : state.handleQuery).trim();
}
function shareHintUrl(recipient: string, mode: "name" | "handle"): string {
  const url = new URL("/", SITE_ORIGIN);
  url.searchParams.set("to", recipient.replace(/^@+/, ""));
  if (mode === "handle") url.searchParams.set("mode", "username");
  return url.toString();
}

async function searchLetters(): Promise<void> {
  const recipient = currentRecipient();
  if (!recipient) return;
  state.searched = true;
  state.loading = true;
  state.resultsSettled = false;
  state.opened.clear();
  const params = new URLSearchParams();
  params.set("to", recipient.replace(/^@+/, ""));
  if (state.searchMode === "handle") params.set("mode", "username");
  history.replaceState({}, "", `/?${params}`);
  render();
  try {
    const data = await fetchWishes({
      recipient: recipient.replace(/^@+/, ""),
      mode: state.searchMode === "handle" ? "username" : "name",
      limit: 30,
    });
    const blocked = readSet(BLOCKED_KEY);
    state.wishes = data.wishes.filter((wish) => !blocked.has(authorKey(wish)));
    state.filteredTotal = data.filteredTotal;
    state.suggestions = data.suggestions ?? [];
  } catch (error) {
    toast(errorMessage(error));
  } finally {
    state.loading = false;
    render();
  }
}

function render(): void {
  applyChrome();
  const copy = t(state.lang);
  app.replaceChildren();
  const shell = el("div", state.view === "home" ? "shell" : "shell wide");
  shell.append(renderTopbar());
  if (state.view === "home" || state.view === "name") shell.append(renderHome());
  else if (state.view === "write") shell.append(renderCompose());
  else if (state.view === "mine") shell.append(renderMine());
  else if (state.view === "trend") shell.append(renderTrend());
  else if (state.view === "store") shell.append(renderStorePage());
  else if (state.view === "admin") shell.append(renderAdminPage());
  else if (state.view === "about") shell.append(renderDoc(copy.about, copy.aboutBody));
  else if (state.view === "terms") shell.append(renderDoc(copy.terms, copy.termsBody));
  else if (state.view === "privacy") shell.append(renderDoc(copy.privacy, copy.privacyBody));
  else if (state.view === "contact") shell.append(renderContact());
  else shell.append(renderDoc(copy.missing, copy.backHome));
  shell.append(renderFooter());
  app.append(shell, renderDock(), renderSupportModal(), renderShareModal(), renderVipModal(), renderCodesModal());
  applySeo();
  startDuaRotation();
}

function renderTopbar(): HTMLElement {
  const copy = t(state.lang);
  const bar = el("header", "topbar");
  const start = el("div", "nav-cluster");
  const brand = el("button", "brand");
  brand.type = "button";
  brand.append(el("span", "", copy.brand), el("span", "brand-mark"));
  brand.addEventListener("click", () => go("/"));
  const mine = el("button", "nav-btn", copy.mine);
  mine.type = "button";
  mine.addEventListener("click", () => go("/my"));
  const trend = el("button", "nav-btn");
  trend.type = "button";
  trend.append(
    icon('<rect x="3" y="6" width="18" height="12" rx="2" stroke-dasharray="2.4 2"/><path d="m4 8 8 6 8-6"/>'),
    el("span", "nav-label", copy.trend),
  );
  trend.addEventListener("click", () => go("/trend"));
  const vip = el("button", "nav-btn vip-pill", copy.vip);
  vip.type = "button";
  vip.addEventListener("click", () => go("/store"));
  start.append(brand, mine, trend, vip);

  const actions = el("div", "top-actions");
  const themeBtn = el("button", "icon-btn");
  themeBtn.type = "button";
  themeBtn.setAttribute("aria-label", state.theme === "dark" ? copy.themeDark : copy.themeLight);
  themeBtn.append(
    state.theme === "dark"
      ? icon('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>')
      : icon('<path d="M20.5 13.2A8.5 8.5 0 1 1 10.8 3.5 7 7 0 0 0 20.5 13.2z"/>'),
  );
  themeBtn.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, state.theme);
    render();
  });
  const shareBtn = el("button", "icon-btn");
  shareBtn.type = "button";
  shareBtn.setAttribute("aria-label", copy.shareSite);
  shareBtn.append(icon('<circle cx="18" cy="5" r="2.4"/><circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="19" r="2.4"/><path d="m8.2 13.2 7.6 4.1M15.8 6.7 8.2 10.8"/>'));
  shareBtn.addEventListener("click", () => {
    state.shareOpen = true;
    render();
  });
  const langBtn = el("button", "lang-btn", copy.language);
  langBtn.type = "button";
  langBtn.setAttribute("aria-label", state.lang === "ar" ? "English" : "العربية");
  langBtn.addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    localStorage.setItem(LANG_KEY, state.lang);
    render();
  });
  actions.append(themeBtn, shareBtn, langBtn);
  bar.append(start, actions);
  return bar;
}

async function copyText(value: string): Promise<void> {
  await navigator.clipboard.writeText(value);
  toast(t(state.lang).copied);
}

async function shareUrl(url: string): Promise<void> {
  const copy = t(state.lang);
  try {
    if (navigator.share) await navigator.share({ title: copy.brand, url });
    else await copyText(url);
  } catch {
    await copyText(url);
  }
}

function currentBioLink(): string {
  return buildBioLink(state.bioMode, state.bioValue);
}

function postcardArt(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 360 168");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <linearGradient id="dusk" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#7aa3a4"/>
        <stop offset=".45" stop-color="#e7c48a"/>
        <stop offset="1" stop-color="#c9844a"/>
      </linearGradient>
    </defs>
    <rect width="360" height="168" fill="url(#dusk)"/>
    <circle cx="268" cy="52" r="22" fill="#f4e2b0"/>
    <path d="M0 92 C50 78 90 104 140 88 C190 72 230 102 280 86 C320 74 340 90 360 82 L360 168 L0 168 Z" fill="#0f4c5c" opacity=".55"/>
    <path d="M0 118 C70 104 120 128 180 114 C240 100 290 124 360 110 L360 168 L0 168 Z" fill="#b8893a" opacity=".42"/>
    <path d="M0 140 C80 130 150 150 220 138 C280 128 320 146 360 136 L360 168 L0 168 Z" fill="#0b3a47" opacity=".5"/>
    <g fill="#0f4c5c">
      <path d="M62 118c2-18 8-28 10-40 1 12 8 24 10 40z"/>
      <path d="M70 78c-10-8-18-6-24-2 8 2 14 8 18 14 2-6 8-12 16-14-6-4-14-6-10 2z"/>
      <path d="M292 122c2-16 7-26 9-36 1 11 7 22 9 36z"/>
      <path d="M300 86c-9-7-16-5-22-2 7 2 13 7 16 13 2-6 8-11 15-13-6-4-13-5-9 2z"/>
    </g>
  `;
  return svg;
}

function botanicalArt(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <path d="M12 52c10-8 16-20 18-36" fill="none" stroke="#5d7a4a" stroke-width="1.6"/>
    <path d="M30 20c8 2 14 8 16 16-8-2-14-8-16-16z" fill="#6f8b57"/>
    <path d="M26 30c-8 1-14 6-16 14 8-1 14-6 16-14z" fill="#7d9862"/>
    <path d="M28 40c7 2 12 7 13 14-7-2-12-7-13-14z" fill="#5d7a4a"/>
  `;
  return svg;
}

function renderHeroEnvelope(): HTMLElement {
  const copy = t(state.lang);
  const stage = el("button", "envelope-stage");
  stage.type = "button";
  stage.setAttribute("aria-label", copy.writeToSomeone);
  const envelope = el("div", "envelope");
  const postcard = el("div", "postcard");
  postcard.append(postcardArt());
  const stamp = el("div", "stamp", state.lang === "ar" ? "بريد مَكتوب • ١٤٤٨ هـ" : "Maktoub Post • 1448 AH");
  const botanical = el("div", "botanical");
  botanical.append(botanicalArt());
  const wax = el("div", "wax-seal", "م");
  wax.append(el("span", "wax-sheen"));
  envelope.append(postcard, el("div", "envelope-back"), el("div", "envelope-front"), el("div", "envelope-flap"), wax, stamp, botanical);
  stage.append(envelope);
  stage.addEventListener("click", () => go("/write"));
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (finePointer && !reduceMotion) {
    stage.addEventListener("mousemove", (event) => {
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      envelope.style.transform = `rotate(${-2 + x * 6}deg) translateY(-6px) rotateX(${(-y * 8).toFixed(2)}deg) rotateY(${(x * 10).toFixed(2)}deg)`;
    });
    stage.addEventListener("mouseleave", () => {
      envelope.style.transform = "";
    });
  }
  stage.addEventListener("pointerdown", () => stage.classList.add("is-pressed"));
  stage.addEventListener("pointerup", () => stage.classList.remove("is-pressed"));
  stage.addEventListener("pointercancel", () => stage.classList.remove("is-pressed"));
  stage.addEventListener("pointerleave", () => stage.classList.remove("is-pressed"));
  return stage;
}

function renderVerse(): HTMLElement {
  const copy = t(state.lang);
  const dua = DUAS[state.duaIndex] ?? DUAS[0]!;
  const card = el("figure", "verse-card homeVerse");
  card.tabIndex = 0;
  const body = el("div", "verse-body");
  body.append(el("span", "kicker", copy.rememberTitle), el("blockquote", "", dua.text), el("figcaption", "", dua.source));
  card.append(body);
  const advance = () => advanceDua(true);
  card.addEventListener("click", advance);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      advance();
    }
  });
  return card;
}

function advanceDua(manual = false): void {
  const card = document.querySelector<HTMLElement>(".verse-card");
  if (!card) {
    state.duaIndex = (state.duaIndex + 1) % DUAS.length;
    return;
  }
  card.classList.add("leaving");
  window.setTimeout(() => {
    state.duaIndex = (state.duaIndex + 1) % DUAS.length;
    const dua = DUAS[state.duaIndex]!;
    const quote = card.querySelector("blockquote");
    const caption = card.querySelector("figcaption");
    if (quote) quote.textContent = dua.text;
    if (caption) caption.textContent = dua.source;
    card.classList.remove("leaving");
    card.classList.add("entering");
    requestAnimationFrame(() => card.classList.remove("entering"));
  }, 280);
  if (manual) startDuaRotation();
}

function startDuaRotation(): void {
  window.clearInterval(duaTimer);
  if (state.view !== "home" && state.view !== "name") return;
  duaTimer = window.setInterval(() => advanceDua(false), 6000);
}

function renderSearch(): HTMLElement {
  const copy = t(state.lang);
  const wrap = el("div");
  wrap.style.width = "min(560px, 100%)";
  const modes = el("div", "search-modes");
  const byName = el("button", state.searchMode === "name" ? "active" : "", copy.byName);
  const byHandle = el("button", state.searchMode === "handle" ? "active" : "", copy.byHandle);
  byName.type = byHandle.type = "button";
  byName.addEventListener("click", () => {
    state.searchMode = "name";
    render();
  });
  byHandle.addEventListener("click", () => {
    state.searchMode = "handle";
    render();
  });
  modes.append(byName, el("span", "", "|"), byHandle);
  const form = el("form", "search-pill");
  form.append(icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'));
  const input = el("input");
  input.type = "search";
  input.placeholder = state.searchMode === "name" ? copy.searchName : copy.searchHandle;
  input.value = state.searchMode === "name" ? state.nameQuery : state.handleQuery;
  input.addEventListener("input", () => {
    if (state.searchMode === "name") state.nameQuery = input.value;
    else state.handleQuery = input.value;
  });
  const submit = el("button", "solid", copy.searchBtn);
  submit.type = "submit";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void searchLetters();
  });
  form.append(input, submit);
  wrap.append(modes, form);
  return wrap;
}

function renderHome(): HTMLElement {
  const copy = t(state.lang);
  const home = el("section", "home");
  const eyebrow = el("div", "eyebrow", copy.homeKicker);
  const title = el("h1", "hero-title");
  title.append(el("em", "", copy.heroHeadline), el("span", "note-accent"));
  home.append(eyebrow, title, el("p", "lede", copy.tagline), renderSearch());
  if (state.searched) home.append(renderLetterResults());
  home.append(renderVerse(), renderHeroEnvelope());
  return home;
}

function renderLetterResults(): HTMLElement {
  const copy = t(state.lang);
  const box = el("div", "results");
  const heading = el("h2", "results-head", `${copy.namePage} ${currentRecipient()}`);
  box.append(heading);
  if (state.loading) {
    box.append(el("div", "status", copy.loading));
    return box;
  }
  if (!state.wishes.length) {
    const empty = el("div", "empty-letter");
    const name = currentRecipient() || state.nameQuery || state.handleQuery;
    empty.append(el("p", "", `${copy.emptyForName} "${name}" ${copy.emptyForNameTail}`));
    const write = el("button", "solid", copy.writeFirst);
    write.type = "button";
    write.addEventListener("click", () => {
      if (state.searchMode === "handle") {
        state.composeMode = "handle";
        state.composeHandle = name.replace(/^@+/, "");
      } else {
        state.composeMode = "name";
        state.composeRecipient = name;
      }
      go("/write");
    });
    empty.append(write);
    box.append(empty);
    return box;
  }
  if (!state.resultsSettled) box.classList.add("animate-in");
  state.wishes.forEach((wish, index) => {
    const card = renderLetterEnvelope(wish);
    card.style.animationDelay = `${index * 70}ms`;
    box.append(card);
  });
  state.resultsSettled = true;
  return box;
}

function renderLetterEnvelope(wish: PublicWish): HTMLElement {
  const copy = t(state.lang);
  const open = state.opened.has(wish.id);
  const wrap = el("article", `letter-envelope${open ? " open" : ""}`);
  wrap.dataset.wishId = wish.id;
  const pack = el("div", "letter-pack");
  const pocket = el("div", "letter-pocket");
  const sheet = el("div", `letter-sheet${wish.isRoyal || wish.vipBadge ? " royal vip" : ""}${wish.sealStyle ? " seal" : ""}`);
  applyLuxuryShimmer(wish, sheet, open);
  sheet.append(renderLetterBody(wish));
  pocket.append(sheet);
  const front = el("div", "letter-front");
  const seal = el("div", "letter-seal");
  seal.append(el("span", "wax-sheen"));
  const preview = el("button", "letter-preview", copy.openLetter);
  preview.type = "button";
  preview.setAttribute("aria-label", copy.openLetter);
  preview.addEventListener("click", () => {
    openLetter(wish);
  });
  front.append(el("div", "letter-flap"), seal, preview);
  pack.append(pocket, front);
  wrap.append(pack);
  wrap.addEventListener("click", (event) => {
    if ((event.target as HTMLElement).closest("button, a, textarea, input")) return;
    if (!state.opened.has(wish.id)) openLetter(wish);
  });
  return wrap;
}

function renderLetterBody(wish: PublicWish): HTMLElement {
  const copy = t(state.lang);
  const tokens = readMap(TOKENS_KEY);
  const liked = readSet(LIKED_KEY);
  const body = el("div");
  const meta = el("div", "meta");
  if (wish.isPinned) meta.append(el("span", "badge", copy.pinnedBadge));
  if (wish.isRoyal) meta.append(el("span", "badge", copy.royalBadge));
  if (wish.sealStyle) meta.append(el("span", "badge", copy.sealBadge));
  if (wish.vipBadge) meta.append(el("span", "badge", copy.vipBadge));
  if (tokens[wish.id]) meta.append(el("span", "badge", copy.yours));
  meta.append(el("span", "", authorLabel(wish)), el("span", "", relativeTime(wish.createdAt)));
  body.append(meta);
  if (wish.recipientName || wish.recipientHandle) {
    body.append(el("p", "recipient-line", `${copy.toLabel} ${wish.recipientName || `@${wish.recipientHandle}`}`));
  }
  body.append(el("p", "wish-text", wish.text));
  const actions = el("div", "card-actions");
  const likeBtn = el("button", `icon-action${liked.has(wish.id) ? " liked" : ""}`, `♡ ${copy.ameen} ${localeDigits(wish.likes)}`);
  likeBtn.type = "button";
  likeBtn.addEventListener("click", async () => {
    try {
      const result = await likeWish(wish.id);
      wish.likes = result.likes;
      liked.add(wish.id);
      writeSet(LIKED_KEY, liked);
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  const replyBtn = el("button", "icon-action", `${copy.replies} ${localeDigits(wish.replyCount)}`);
  replyBtn.type = "button";
  replyBtn.addEventListener("click", () => void toggleReplies(wish.id));
  const shareBtn = el("button", "icon-action", copy.shareImage);
  shareBtn.type = "button";
  shareBtn.addEventListener("click", () => void shareLetterImage(wish));
  const copyBtn = el("button", "icon-action", copy.share);
  copyBtn.type = "button";
  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(`${location.origin}/?wish=${encodeURIComponent(wish.id)}`);
    toast(copy.copied);
  });
  actions.append(likeBtn, replyBtn, shareBtn, copyBtn);
  if (wish.hasHint) {
    const hintBtn = el("button", "outline", copy.openHint);
    hintBtn.type = "button";
    hintBtn.addEventListener("click", () => void promptHint(wish));
    actions.append(hintBtn);
  }
  if (wish.quizQuestion) {
    const quizBtn = el("button", "outline", copy.isForMe);
    quizBtn.type = "button";
    quizBtn.addEventListener("click", () => void promptQuiz(wish));
    actions.append(quizBtn);
  }
  if (tokens[wish.id]) {
    const del = el("button", "icon-action", copy.delete);
    del.type = "button";
    del.addEventListener("click", async () => {
      if (!window.confirm(copy.deleteWishConfirm)) return;
      try {
        await deleteWish(wish.id, tokens[wish.id]!);
        delete tokens[wish.id];
        writeMap(TOKENS_KEY, tokens);
        if (state.searched) await searchLetters();
        else render();
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    actions.append(del);
  }
  body.append(actions, renderReplies(wish));
  return body;
}

function renderCompose(): HTMLElement {
  const copy = t(state.lang);
  if (state.sentShare) {
    const done = el("section", "page-card send-stage");
    const env = el("div", "send-envelope envelope");
    env.append(el("div", "envelope-back"), el("div", "envelope-front"), el("div", "wax-seal", "م"));
    done.append(env, el("h1", "", copy.sentTitle), el("p", "hint", copy.sentHint), el("p", "preview-box", state.sentShare));
    const copyBtn = el("button", "solid", copy.copyShareLink);
    copyBtn.type = "button";
    copyBtn.addEventListener("click", async () => {
      await navigator.clipboard.writeText(state.sentShare);
      toast(copy.copied);
    });
    const shareBtn = el("button", "ghost", copy.shareSite);
    shareBtn.type = "button";
    shareBtn.addEventListener("click", () => void shareUrl(state.sentShare));
    const home = el("button", "outline", copy.backHome);
    home.type = "button";
    home.addEventListener("click", () => {
      state.sentShare = "";
      go("/");
    });
    done.append(copyBtn, shareBtn, home);
    return done;
  }

  const panel = el("section", "page-card");
  const namedTarget =
    state.composeMode === "name" ? state.composeRecipient.trim() : state.composeHandle.trim().replace(/^@+/, "");
  const heading = el("h1");
  fillWriteHeading(heading, namedTarget);
  panel.append(heading, el("p", "hint", copy.composeHint));
  const modes = el("div", "search-modes");
  const byName = el("button", state.composeMode === "name" ? "active" : "", copy.byName);
  const byHandle = el("button", state.composeMode === "handle" ? "active" : "", copy.byHandle);
  byName.type = byHandle.type = "button";
  byName.addEventListener("click", () => {
    state.composeMode = "name";
    render();
  });
  byHandle.addEventListener("click", () => {
    state.composeMode = "handle";
    render();
  });
  modes.append(byName, el("span", "", "|"), byHandle);
  const recipient = el("input");
  recipient.type = "text";
  recipient.maxLength = 50;
  recipient.dir = state.composeMode === "handle" ? "ltr" : "rtl";
  recipient.placeholder = state.composeMode === "name" ? copy.searchName : copy.searchHandle;
  recipient.value = state.composeMode === "name" ? state.composeRecipient : state.composeHandle;
  recipient.addEventListener("input", () => {
    if (state.composeMode === "name") state.composeRecipient = recipient.value;
    else state.composeHandle = recipient.value.replace(/^@+/, "");
    const liveTarget =
      state.composeMode === "name" ? state.composeRecipient.trim() : state.composeHandle.trim().replace(/^@+/, "");
    fillWriteHeading(heading, liveTarget);
    saveDraft();
  });
  const paper = el("div", "compose-paper");
  const textarea = el("textarea");
  textarea.maxLength = 2000;
  textarea.placeholder = copy.placeholder;
  textarea.value = state.composeText;
  const counter = el("div", "counter", `${localeDigits(state.composeText.trim().length)} / ${localeDigits(2000)} ${copy.chars}`);
  textarea.addEventListener("input", () => {
    state.composeText = textarea.value;
    counter.textContent = `${localeDigits(textarea.value.trim().length)} / ${localeDigits(2000)} ${copy.chars}`;
    saveDraft();
  });
  paper.append(textarea);
  const counterRow = el("div", "spread");
  counterRow.append(counter);
  const identity = el("div", "pills");
  const anon = el("button", `pill${state.composeAnonymous ? " active" : ""}`, copy.anonymous);
  const named = el("button", `pill${state.composeAnonymous ? "" : " active"}`, copy.named);
  anon.type = named.type = "button";
  const nameField = el("div", `name-field${state.composeAnonymous ? "" : " show"}`);
  const nameInput = el("input");
  nameInput.type = "text";
  nameInput.maxLength = 40;
  nameInput.placeholder = copy.namePlaceholder;
  nameInput.value = state.composeName;
  nameInput.addEventListener("input", () => {
    state.composeName = nameInput.value;
    saveDraft();
  });
  nameField.append(nameInput);
  anon.addEventListener("click", () => {
    state.composeAnonymous = true;
    render();
  });
  named.addEventListener("click", () => {
    state.composeAnonymous = false;
    render();
  });
  identity.append(anon, named);
  const perk = field(copy.perkCodeOptional, state.composePerk, (value) => (state.composePerk = value));
  const publish = el("button", "solid compose-submit", state.sending ? copy.publishing : copy.writeToSomeone);
  publish.type = "button";
  publish.disabled = state.sending;
  publish.addEventListener("click", async () => {
    const target = state.composeMode === "name" ? state.composeRecipient.trim() : state.composeHandle.trim();
    if (!target) {
      toast(copy.recipientRequired);
      return;
    }
    state.sending = true;
    publish.disabled = true;
    publish.textContent = copy.publishing;
    try {
      const last = sessionStorage.getItem(LAST_POST_KEY);
      if (last === textarea.value.trim()) {
        toast(copy.duplicatePost);
        state.sending = false;
        render();
        return;
      }
      const created = await createWish({
        text: textarea.value,
        authorName: nameInput.value,
        isAnonymous: state.composeAnonymous,
        category: state.composeCategory,
        theme: "emerald",
        vipToken: vipToken() || undefined,
        recipientName: state.composeMode === "name" ? target : target.replace(/^@+/, ""),
        recipientHandle: state.composeMode === "handle" ? target.replace(/^@+/, "") : "",
        withReplyCode: state.withReplyCode,
      });
      if (state.composePerk.trim()) {
        try {
          await redeemStoreCode({ code: state.composePerk.trim(), wishId: created.wish.id });
        } catch (error) {
          toast(errorMessage(error));
        }
      }
      const tokens = readMap(TOKENS_KEY);
      tokens[created.wish.id] = created.deleteToken;
      writeMap(TOKENS_KEY, tokens);
      sessionStorage.setItem(LAST_POST_KEY, created.wish.text.trim());
      localStorage.removeItem(DRAFT_KEY);
      state.sentShare = shareHintUrl(target, state.composeMode);
      state.composeText = "";
      state.composeName = "";
      state.composeRecipient = "";
      state.composeHandle = "";
      state.composeAnonymous = true;
      state.composePerk = "";
      state.sending = false;
      render();
    } catch (error) {
      toast(errorMessage(error));
      state.sending = false;
      publish.disabled = false;
      publish.textContent = copy.writeToSomeone;
    }
  });
  panel.append(modes, recipient, paper, counterRow, identity, nameField, perk, publish);
  return panel;
}

function fillWriteHeading(heading: HTMLElement, target: string): void {
  const copy = t(state.lang);
  heading.replaceChildren();
  if (!target) {
    heading.textContent = copy.writeToSomeone;
    return;
  }
  heading.append(document.createTextNode(`${copy.writeToNamed} `));
  const name = el("bdi", "", state.composeMode === "handle" ? `@${target.replace(/^@+/, "")}` : target);
  if (state.composeMode === "handle" || /[A-Za-z0-9._]/.test(target)) name.setAttribute("dir", "ltr");
  heading.append(name);
}

function field(placeholder: string, value: string, onInput: (value: string) => void, type = "text"): HTMLInputElement {
  const input = el("input");
  input.type = type;
  input.placeholder = placeholder;
  input.value = value;
  input.addEventListener("input", () => onInput(input.value));
  return input;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function openLetter(wish: PublicWish): void {
  if (state.opened.has(wish.id)) return;
  state.opened.add(wish.id);
  const card = document.querySelector<HTMLElement>(`.letter-envelope[data-wish-id="${CSS.escape(wish.id)}"]`);
  if (!card) {
    render();
    return;
  }
  const sheet = card.querySelector<HTMLElement>(".letter-sheet");
  if (sheet) applyLuxuryShimmer(wish, sheet, true);
  if (prefersReducedMotion()) {
    card.classList.add("open");
    return;
  }
  card.classList.add("opening");
  window.setTimeout(() => {
    card.classList.remove("opening");
    card.classList.add("open");
  }, 920);
}

function applyLuxuryShimmer(wish: PublicWish, node: HTMLElement, visible: boolean): void {
  if (!visible || !hasLuxuryPerk(wish) || state.shimmered.has(wish.id)) return;
  state.shimmered.add(wish.id);
  node.classList.add("gold-shimmer");
}

async function shareLetterImage(wish: PublicWish): Promise<void> {
  const copy = t(state.lang);
  try {
    const result = await shareWishCard(wish, state.lang, authorLabel(wish));
    if (result === "shared") toast(copy.imageShared);
    else if (result === "downloaded") toast(copy.imageSaved);
    else if (result === "failed") toast(copy.error);
  } catch {
    toast(copy.error);
  }
}

function renderWishCard(wish: PublicWish): HTMLElement {
  const card = el(
    "article",
    `wish-card${wish.isPinned ? " pinned" : ""}${wish.isRoyal ? " royal-card" : ""}${wish.vipBadge ? " vip-card" : ""}${wish.sealStyle ? " seal-card" : ""}`,
  );
  applyLuxuryShimmer(wish, card, true);
  card.append(renderLetterBody(wish));
  return card;
}

function renderReplies(wish: PublicWish): HTMLElement {
  const copy = t(state.lang);
  const box = el("div", `replies${state.openReplies.has(wish.id) ? " open" : ""}`);
  if (!state.openReplies.has(wish.id)) return box;
  const replies = state.replies.get(wish.id) ?? [];
  const replyTokens = readMap(REPLY_TOKENS_KEY);
  const wishTokens = readMap(TOKENS_KEY);
  for (const reply of replies) {
    const item = el("div", "reply");
    const meta = el("div", "meta");
    meta.append(el("span", "", authorLabel(reply)), el("span", "", relativeTime(reply.createdAt)));
    if (replyTokens[reply.id]) {
      const del = el("button", "ghost", copy.deleteReply);
      del.type = "button";
      del.addEventListener("click", async () => {
        if (!window.confirm(copy.deleteReplyConfirm)) return;
        try {
          const result = await deleteReply(wish.id, reply.id, replyTokens[reply.id]!);
          delete replyTokens[reply.id];
          writeMap(REPLY_TOKENS_KEY, replyTokens);
          wish.replyCount = result.replyCount;
          state.replies.set(wish.id, (state.replies.get(wish.id) ?? []).filter((itemReply) => itemReply.id !== reply.id));
          render();
        } catch (error) {
          toast(errorMessage(error));
        }
      });
      meta.append(del);
    }
    if (wishTokens[wish.id]) {
      const hide = el("button", "ghost", copy.hideReply);
      hide.type = "button";
      hide.addEventListener("click", async () => {
        try {
          const result = await hideReply(wish.id, reply.id, wishTokens[wish.id]!);
          wish.replyCount = result.replyCount;
          state.replies.set(wish.id, await fetchReplies(wish.id));
          render();
        } catch (error) {
          toast(errorMessage(error));
        }
      });
      meta.append(hide);
    }
    const report = el("button", "ghost", copy.report);
    report.type = "button";
    report.addEventListener("click", async () => {
      try {
        await reportReply(wish.id, reply.id, copy.report);
        toast(copy.reportSent);
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    meta.append(report);
    item.append(meta, el("p", "", reply.text));
    box.append(item);
  }
  const form = el("div", "reply-form");
  const textarea = el("textarea");
  textarea.maxLength = 500;
  textarea.placeholder = copy.replyPlaceholder;
  let anonymous = true;
  const identity = el("div", "pills");
  const anon = el("button", "pill active", copy.anonymous);
  const named = el("button", "pill", copy.named);
  anon.type = named.type = "button";
  const nameInput = el("input");
  nameInput.type = "text";
  nameInput.maxLength = 40;
  nameInput.placeholder = copy.namePlaceholder;
  nameInput.style.display = "none";
  anon.addEventListener("click", () => {
    anonymous = true;
    anon.classList.add("active");
    named.classList.remove("active");
    nameInput.style.display = "none";
  });
  named.addEventListener("click", () => {
    anonymous = false;
    named.classList.add("active");
    anon.classList.remove("active");
    nameInput.style.display = "block";
  });
  identity.append(anon, named);
  const send = el("button", "solid", copy.sendReply);
  send.type = "button";
  send.addEventListener("click", async () => {
    try {
      const created = await createReply(wish.id, {
        text: textarea.value,
        authorName: nameInput.value,
        isAnonymous: anonymous,
      });
      const tokens = readMap(REPLY_TOKENS_KEY);
      tokens[created.reply.id] = created.deleteToken;
      writeMap(REPLY_TOKENS_KEY, tokens);
      wish.replyCount = created.replyCount;
      state.replies.set(wish.id, [...(state.replies.get(wish.id) ?? []), created.reply]);
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  form.append(textarea, identity, nameInput, send);
  box.append(form);
  return box;
}

async function toggleReplies(wishId: string): Promise<void> {
  if (state.openReplies.has(wishId)) {
    state.openReplies.delete(wishId);
    render();
    return;
  }
  state.openReplies.add(wishId);
  try {
    state.replies.set(wishId, await fetchReplies(wishId));
  } catch (error) {
    toast(errorMessage(error));
  }
  render();
}

async function promptHint(wish: PublicWish): Promise<void> {
  const copy = t(state.lang);
  const guess = window.prompt(copy.guessPlaceholder);
  if (!guess) return;
  try {
    const result = await unlockHint(wish.id, guess);
    if (!result.matched) {
      toast(copy.notMatched);
      return;
    }
    const revealed = result.revealed;
    toast([copy.matched, revealed?.handle, revealed?.name, revealed?.phone].filter(Boolean).join(" · "));
  } catch (error) {
    toast(errorMessage(error));
  }
}

async function promptQuiz(wish: PublicWish): Promise<void> {
  const copy = t(state.lang);
  const answer = window.prompt(wish.quizQuestion || copy.quizQuestion);
  if (!answer) return;
  try {
    const result = await answerQuiz(wish.id, answer);
    toast(result.matched ? copy.matched : copy.notMatched);
  } catch (error) {
    toast(errorMessage(error));
  }
}

function renderMine(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  page.append(el("h1", "", copy.mine));
  const tabs = el("div", "pills");
  for (const [tab, label] of [
    ["published", copy.published],
    ["drafts", copy.drafts],
    ["archive", copy.archive],
    ["blocked", copy.blocked],
    ["codes", copy.privateReplies],
  ] as const) {
    const pill = el("button", `pill${state.mineTab === tab ? " active" : ""}`, label);
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.mineTab = tab;
      render();
    });
    tabs.append(pill);
  }
  page.append(tabs);
  if (state.mineTab === "published") {
    const ids = Object.keys(readMap(TOKENS_KEY));
    if (!ids.length) page.append(el("p", "empty", copy.noMine));
    const wall = el("div", "wall");
    void Promise.all(ids.map((id) => fetchWish(id).catch(() => null))).then((wishes) => {
      wall.replaceChildren();
      for (const wish of wishes) if (wish) wall.append(renderWishCard(wish));
    });
    const tokenRow = el("div", "spread");
    const tokenInput = el("input");
    tokenInput.type = "text";
    tokenInput.placeholder = copy.tokenPlaceholder;
    tokenInput.value = state.tokenPaste;
    tokenInput.addEventListener("input", () => {
      state.tokenPaste = tokenInput.value;
    });
    const del = el("button", "solid", copy.deleteByToken);
    del.type = "button";
    del.addEventListener("click", async () => {
      try {
        await deleteWishByToken(state.tokenPaste.trim());
        state.tokenPaste = "";
        toast(copy.delete);
        render();
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    tokenRow.append(tokenInput, del);
    page.append(tokenRow, wall);
  } else if (state.mineTab === "drafts") {
    const draft = localStorage.getItem(DRAFT_KEY);
    if (!draft) page.append(el("p", "empty", copy.noDrafts));
    else {
      const open = el("button", "solid", copy.composeTitle);
      open.type = "button";
      open.addEventListener("click", () => go("/write"));
      const clear = el("button", "ghost", copy.delete);
      clear.type = "button";
      clear.addEventListener("click", () => {
        localStorage.removeItem(DRAFT_KEY);
        render();
      });
      page.append(el("p", "hint", copy.saveDraft), open, clear);
    }
  } else if (state.mineTab === "archive") {
    const ids = [...readSet(ARCHIVE_KEY)];
    if (!ids.length) page.append(el("p", "empty", copy.noArchive));
    const wall = el("div", "wall");
    void Promise.all(ids.map((id) => fetchWish(id).catch(() => null))).then((wishes) => {
      wall.replaceChildren();
      for (const wish of wishes) if (wish) wall.append(renderWishCard(wish));
    });
    page.append(wall);
  } else if (state.mineTab === "blocked") {
    const blocked = [...readSet(BLOCKED_KEY)];
    if (!blocked.length) page.append(el("p", "empty", copy.noBlocked));
    for (const key of blocked) {
      const row = el("div", "simple-item");
      row.append(el("span", "", key));
      const unblock = el("button", "ghost", copy.unblock);
      unblock.type = "button";
      unblock.addEventListener("click", () => {
        const set = readSet(BLOCKED_KEY);
        set.delete(key);
        writeSet(BLOCKED_KEY, set);
        render();
      });
      row.append(unblock);
      page.append(row);
    }
  } else {
    const codes = readMap(CODES_KEY);
    const list = el("div", "simple-list");
    for (const code of Object.values(codes)) {
      const row = el("div", "simple-item");
      row.append(el("b", "", code));
      const open = el("button", "ghost", copy.privateReplies);
      open.type = "button";
      open.addEventListener("click", async () => {
        try {
          state.inbox = await fetchPrivateInbox(code);
          render();
        } catch (error) {
          toast(errorMessage(error));
        }
      });
      row.append(open);
      list.append(row);
    }
    page.append(list);
    for (const reply of state.inbox) page.append(el("p", "preview-box", reply.text));
  }
  return page;
}

function renderTrend(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  page.append(el("h1", "", copy.trend), el("p", "hint", copy.trendHint));
  const list = el("div", "trend-list");
  if (!state.trend.length) list.append(el("p", "empty", copy.trendEmpty));
  state.trend.forEach((item, index) => {
    const row = el("a", "trend-item");
    row.href = `/?to=${encodeURIComponent(item.name)}`;
    row.addEventListener("click", (event) => {
      event.preventDefault();
      go(row.href.replace(location.origin, ""));
    });
    const movement = item.movement === "up" ? copy.movementUp : item.movement === "down" ? copy.movementDown : item.movement === "new" ? copy.movementNew : copy.movementSame;
    row.append(el("span", "rank", localeDigits(index + 1)), el("b", "", item.name), el("span", "", `${localeDigits(item.count)} ${copy.messagesCount}`), el("span", "", movement));
    list.append(row);
  });
  page.append(list);
  const featured = [...state.highlights.pinned, ...state.highlights.loved].filter(
    (wish, index, seen) => seen.findIndex((item) => item.id === wish.id) === index,
  );
  if (featured.length) {
    const wall = el("div", "wall");
    for (const wish of featured.slice(0, 8)) wall.append(renderWishCard(wish));
    page.append(wall);
  }
  if (state.vip.length) {
    page.append(el("h2", "", copy.vipMembers));
    const vipList = el("div", "vip-list");
    for (const card of state.vip) {
      const item = el("div", "vip-item");
      item.append(el("b", "", card.name), el("span", "", card.handle ? `@${card.handle}` : card.message));
      vipList.append(item);
    }
    page.append(vipList);
  }
  return page;
}

function renderDoc(title: string, body: string): HTMLElement {
  const page = el("section", "page-card");
  page.append(el("h1", "", title), el("p", "hint", body));
  const back = el("button", "ghost", t(state.lang).backHome);
  back.type = "button";
  back.addEventListener("click", () => go("/"));
  page.append(back);
  return page;
}

function renderContact(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  page.append(el("h1", "", copy.contact), el("p", "hint", copy.supportHint));
  const select = el("select");
  for (const [value, label] of [
    ["inquiry", copy.inquiry],
    ["idea", copy.idea],
    ["note", copy.note],
  ] as const) {
    select.append(new Option(label, value));
  }
  select.value = state.supportKind;
  select.addEventListener("change", () => {
    state.supportKind = select.value;
  });
  const area = el("textarea");
  area.placeholder = copy.placeholder;
  area.value = state.supportText;
  area.addEventListener("input", () => {
    state.supportText = area.value;
  });
  const send = el("button", "solid", copy.sendSupport);
  send.type = "button";
  send.addEventListener("click", async () => {
    try {
      await sendSupport(state.supportKind, state.supportText);
      state.supportText = "";
      toast(copy.supportSent);
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  page.append(select, area, send);
  return page;
}

function renderFooter(): HTMLElement {
  const copy = t(state.lang);
  const footer = el("footer", "footer panel");
  const img = el("img");
  img.src = "/developer.jpg";
  img.alt = state.lang === "ar" ? "ابو قحط" : "Abu Qaht";
  img.width = 64;
  img.height = 64;
  img.decoding = "async";
  const text = el("div", "footer-copy");
  text.append(el("div", "credit", copy.credit));
  const links = el("div", "foot-links");
  for (const [label, path] of [
    [copy.about, "/about"],
    [copy.terms, "/terms"],
    [copy.privacy, "/privacy"],
    [copy.contact, "/contact"],
  ] as const) {
    const btn = el("button", "text-link", label);
    btn.type = "button";
    btn.addEventListener("click", () => go(path));
    links.append(btn);
  }
  text.append(links);
  const actions = el("div", "footer-actions");
  const follow = el("a", "solid", copy.follow);
  follow.href = "https://x.com/plhkla?s=11";
  follow.target = "_blank";
  follow.rel = "noopener noreferrer";
  const support = el("button", "outline", copy.support);
  support.type = "button";
  support.addEventListener("click", () => document.getElementById("support-modal")?.classList.add("open"));
  actions.append(follow, support);
  footer.append(img, text, actions);
  return footer;
}

function renderDock(): HTMLElement {
  const copy = t(state.lang);
  const dock = el("div", "dock");
  const write = el("button", "solid", `✍️ ${copy.writeToSomeone}`);
  write.type = "button";
  write.addEventListener("click", () => go("/write"));
  const codes = el("button", "ghost", copy.codes);
  codes.type = "button";
  codes.addEventListener("click", () => go("/store"));
  dock.append(write, codes);
  return dock;
}

function overlay(id: string): { overlay: HTMLElement; card: HTMLElement } {
  const node = el("div", "overlay");
  node.id = id;
  const card = el("div", "modal-card");
  node.append(card);
  node.addEventListener("click", (event) => {
    if (event.target === node) node.classList.remove("open");
  });
  return { overlay: node, card };
}

function renderSupportModal(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("support-modal");
  card.append(el("h3", "", copy.supportTitle), el("p", "hint", copy.supportHint));
  const list = el("div", "pay-list");
  const payments = state.config?.payments;
  const links: Array<[string | null | undefined, string]> = [
    [payments?.stripe, copy.stripe],
    [payments?.paypal, copy.paypal],
    [payments?.moyasar, copy.moyasar],
    [payments?.buyMeACoffee, copy.coffee],
  ];
  let any = false;
  for (const [href, label] of links) {
    if (!href || !safeHref(href)) continue;
    any = true;
    const link = el("a", "", label);
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    list.append(link);
  }
  if (payments?.stcPay) {
    any = true;
    list.append(el("span", "", `${copy.stc}: ${payments.stcPay}`));
  }
  if (!any) card.append(el("p", "hint", copy.supportSoon));
  const close = el("button", "ghost", copy.close);
  close.type = "button";
  close.addEventListener("click", () => node.classList.remove("open"));
  const follow = el("a", "solid", copy.follow);
  follow.href = "https://x.com/plhkla?s=11";
  follow.target = "_blank";
  follow.rel = "noopener noreferrer";
  card.append(list, follow, close);
  return node;
}

function renderShareModal(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("share-modal");
  node.classList.add("share-modal");
  if (state.shareOpen) node.classList.add("open");
  const closeShare = () => {
    state.shareOpen = false;
    node.classList.remove("open");
  };
  node.addEventListener("click", (event) => {
    if (event.target === node) closeShare();
  });

  const head = el("div", "spread");
  head.append(el("h3", "", copy.shareSite));
  const close = el("button", "text-link", copy.close);
  close.type = "button";
  close.addEventListener("click", closeShare);
  head.append(close);

  const bio = el("section", "share-section");
  bio.append(el("h4", "", copy.bioLinkTitle), el("p", "hint", copy.bioLinkHint));
  const modes = el("div", "search-modes");
  const byName = el("button", state.bioMode === "name" ? "active" : "", copy.byName);
  const byHandle = el("button", state.bioMode === "handle" ? "active" : "", copy.byHandle);
  byName.type = byHandle.type = "button";
  byName.addEventListener("click", () => {
    state.bioMode = "name";
    render();
  });
  byHandle.addEventListener("click", () => {
    state.bioMode = "handle";
    render();
  });
  modes.append(byName, el("span", "", "|"), byHandle);
  const input = el("input");
  input.type = "text";
  input.maxLength = state.bioMode === "handle" ? 31 : 50;
  input.dir = state.bioMode === "handle" ? "ltr" : "rtl";
  input.placeholder = state.bioMode === "name" ? copy.searchName : copy.searchHandle;
  input.value = state.bioValue;
  const preview = el("p", "bio-link-preview", currentBioLink());
  preview.dir = "ltr";
  input.addEventListener("input", () => {
    state.bioValue = input.value;
    preview.textContent = currentBioLink();
  });
  const bioActions = el("div", "share-actions");
  const copyBio = el("button", "solid", copy.copyBioLink);
  copyBio.type = "button";
  copyBio.addEventListener("click", () => void copyText(currentBioLink()));
  const shareBio = el("button", "outline", copy.shareAction);
  shareBio.type = "button";
  shareBio.addEventListener("click", () => void shareUrl(currentBioLink()));
  bioActions.append(copyBio, shareBio);
  bio.append(modes, input, el("p", "hint", copy.bioLinkLive), preview, bioActions);

  const site = el("section", "share-section");
  site.append(el("h4", "", copy.shareSiteSection), el("p", "hint", copy.shareSiteHint), el("p", "bio-link-preview", SITE_ORIGIN));
  const siteActions = el("div", "share-actions");
  const copySite = el("button", "solid", copy.copyBioLink);
  copySite.type = "button";
  copySite.addEventListener("click", () => void copyText(SITE_ORIGIN));
  const shareSiteBtn = el("button", "outline", copy.shareAction);
  shareSiteBtn.type = "button";
  shareSiteBtn.addEventListener("click", () => void shareUrl(SITE_ORIGIN));
  siteActions.append(copySite, shareSiteBtn);
  site.append(siteActions);

  card.append(head, bio, site);
  return node;
}

function closeStoreModal(): void {
  state.storeOpen = false;
  state.redeemWishId = "";
  document.getElementById("vip-modal")?.classList.remove("open");
}

function renderVipModal(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("vip-modal");
  if (state.storeOpen) node.classList.add("open");
  const head = el("div", "spread");
  head.append(el("h3", "", copy.storeTitle));
  const close = el("button", "text-link", copy.close);
  close.type = "button";
  close.addEventListener("click", () => closeStoreModal());
  head.append(close);
  card.append(head, el("p", "hint", copy.storeHint), renderStoreSteps());
  card.append(renderStoreCatalog(true), renderRedeemBox());
  const coupon = field(copy.couponPlaceholder, state.coupon, (value) => (state.coupon = value));
  const check = el("button", "outline", copy.checkCoupon);
  check.type = "button";
  check.addEventListener("click", async () => {
    try {
      const result = await checkCoupon(state.coupon);
      state.couponOk = result.valid;
      toast(result.valid ? copy.couponValid : copy.couponInvalid);
      state.storeOpen = true;
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  node.addEventListener("click", (event) => {
    if (event.target === node) closeStoreModal();
  });
  card.append(el("p", "hint", copy.haveCoupon), coupon, check);
  if (state.couponOk) {
    card.append(
      field(copy.namePlaceholder, state.vipName, (value) => (state.vipName = value)),
      field(copy.handlePlaceholder, state.vipHandle, (value) => (state.vipHandle = value)),
      field(copy.vipMessage, state.vipMessage, (value) => (state.vipMessage = value)),
    );
    const redeem = el("button", "solid", copy.redeemVip);
    redeem.type = "button";
    redeem.addEventListener("click", async () => {
      try {
        await redeemCoupon({ code: state.coupon, name: state.vipName, handle: state.vipHandle, platform: "x", message: state.vipMessage });
        state.couponOk = false;
        toast(copy.redeemVip);
        node.classList.remove("open");
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    card.append(redeem);
  }
  return node;
}

function storeConfig() {
  return (
    state.config?.store ?? {
      url: "https://maktoub.rmz.gg",
      pin: "https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1",
      royal: "https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6",
      vip: "https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6",
      seal: "https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1",
      ready: true,
      platform: "rmz" as const,
    }
  );
}

function renderStoreSteps(): HTMLElement {
  const copy = t(state.lang);
  const wrap = el("div", "store-steps");
  wrap.append(el("p", "store-steps-line", copy.storeSteps));
  const list = el("ol", "store-step-list");
  [copy.storeStep1, copy.storeStep2, copy.storeStep3].forEach((label, index) => {
    const item = el("li", "store-step");
    item.append(el("span", "store-step-num", localeDigits(index + 1)), el("span", "", label));
    list.append(item);
  });
  wrap.append(list);
  return wrap;
}

function renderStoreCatalog(compact = false): HTMLElement {
  const copy = t(state.lang);
  const store = storeConfig();
  const wrap = el("div", compact ? "store-grid compact" : "store-grid");
  for (const product of STORE_PRODUCTS) {
    const card = el("article", `store-card${product.perk === "vip" ? " featured" : ""}`);
    const top = el("div", "store-card-top");
    top.append(el("span", "store-badge", state.lang === "ar" ? product.badgeAr : product.badgeEn));
    const price = el("strong", "store-price");
    price.append(document.createTextNode(`${localeDigits(product.priceSar)} `), el("span", "", copy.storePrice));
    top.append(price);
    card.append(top, el("h3", "", `${product.icon} ${state.lang === "ar" ? product.nameAr : product.nameEn}`));
    card.append(el("p", "hint", state.lang === "ar" ? product.blurbAr : product.blurbEn));
    const href = perkBuyUrl(store, product.perk);
    if (href && safeHref(href)) {
      const buy = el("a", "solid", copy.buyFromStore);
      buy.href = href;
      buy.target = "_blank";
      buy.rel = "noopener noreferrer";
      card.append(buy);
    }
    wrap.append(card);
  }
  return wrap;
}

function renderRedeemBox(): HTMLElement {
  const copy = t(state.lang);
  const box = el("div", "panel");
  box.append(el("h3", "", copy.redeemTitle));
  if (isVip()) box.append(el("p", "hint", copy.vipActive));
  if (state.redeemWishId) box.append(el("p", "hint", copy.redeemForLetter));
  const input = field(copy.redeemPlaceholder, state.redeemCode, (value) => (state.redeemCode = value));
  const wish = field(copy.redeemWishPlaceholder, state.redeemWishId, (value) => (state.redeemWishId = value));
  const goBtn = el("button", "solid", copy.redeemAction);
  goBtn.type = "button";
  goBtn.addEventListener("click", async () => {
    try {
      const result = await redeemStoreCode({ code: state.redeemCode, wishId: state.redeemWishId || undefined });
      if (result.vipToken) localStorage.setItem(VIP_TOKEN_KEY, result.vipToken);
      state.redeemCode = "";
      state.redeemWishId = "";
      toast(result.message);
      state.storeOpen = false;
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  box.append(el("p", "hint", copy.redeemNeedWish), input, wish, goBtn);
  return box;
}

function renderStorePage(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card store-page");
  page.append(el("p", "store-kicker", copy.homeKicker), el("h1", "", copy.storeTitle), el("p", "hint", copy.storeHint));
  page.append(renderStoreSteps(), renderStoreCatalog(), renderRedeemBox());
  return page;
}

function safeHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || /^(javascript|data|vbscript):/i.test(trimmed)) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    return new URL(trimmed).protocol === "https:";
  } catch {
    return false;
  }
}

function downloadText(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function renderAdminPage(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  page.append(el("h1", "", copy.adminTitle), el("p", "hint", copy.adminHint));
  const secret = field(copy.adminSecret, state.adminSecret, (value) => (state.adminSecret = value), "password");
  const unlock = el("button", "solid", copy.adminUnlock);
  unlock.type = "button";
  unlock.addEventListener("click", async () => {
    try {
      await loginAdmin(state.adminSecret);
      state.adminSecret = "";
      const data = await fetchAdminCodes(state.adminPerk);
      state.adminStats = data.stats;
      state.adminUnused = data.unused;
      state.adminUnlocked = true;
      toast(copy.adminReady);
      render();
    } catch (error) {
      state.adminUnlocked = false;
      state.adminSecret = "";
      toast(errorMessage(error));
    }
  });
  if (!state.adminUnlocked) {
    page.append(secret, unlock);
    return page;
  }
  const logout = el("button", "ghost", copy.adminLogout);
  logout.type = "button";
  logout.addEventListener("click", async () => {
    try {
      await logoutAdmin();
    } catch {
      /* session is cleared locally either way */
    }
    state.adminUnlocked = false;
    state.adminCodes = [];
    state.adminUnused = [];
    render();
  });
  page.append(el("p", "hint", copy.adminReady), logout);
  const stats = el("div", "stats");
  for (const [value, label] of [
    [state.adminStats.total, copy.statsTotal],
    [state.adminStats.redeemed, copy.statsRedeemed],
    [state.adminStats.active, copy.statsActive],
  ] as Array<[number, string]>) {
    const card = el("div", "stat");
    card.append(el("b", "", String(value)), el("span", "", label));
    stats.append(card);
  }
  page.append(stats);
  const perks = el("div", "pills");
  for (const perk of ["pin", "royal", "vip", "seal"] as StorePerk[]) {
    const label = perk === "pin" ? copy.perkPin : perk === "royal" ? copy.perkRoyal : perk === "vip" ? copy.perkVip : copy.perkSeal;
    const pill = el("button", `pill${state.adminPerk === perk ? " active" : ""}`, label);
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.adminPerk = perk;
      render();
    });
    perks.append(pill);
  }
  const count = field(copy.countLabel, String(state.adminCount), (value) => (state.adminCount = Number(value) || 1), "number");
  const days = field(copy.expiryDays, state.adminDays, (value) => (state.adminDays = value), "number");
  const uses = field(copy.maxUses, String(state.adminMaxUses), (value) => (state.adminMaxUses = Number(value) || 1), "number");
  const generate = el("button", "solid", copy.generateCodes);
  generate.type = "button";
  generate.addEventListener("click", async () => {
    try {
      const created = await generateAdminCodes({
        perk: state.adminPerk,
        count: Math.min(100, Math.max(1, state.adminCount)),
        expiresInDays: state.adminDays ? Number(state.adminDays) : undefined,
        maxUses: state.adminMaxUses,
      });
      state.adminCodes = created.codes;
      const data = await fetchAdminCodes(state.adminPerk);
      state.adminStats = data.stats;
      state.adminUnused = data.unused;
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  const unusedCodes = state.adminCodes.length
    ? state.adminCodes
    : state.adminUnused.filter((item) => item.perk === state.adminPerk).map((item) => item.preview || item.code);
  const unusedIds = state.adminUnused.filter((item) => item.perk === state.adminPerk).map((item) => item.id);
  const exportRmz = el("button", "solid", copy.exportRmz);
  exportRmz.type = "button";
  exportRmz.addEventListener("click", async () => {
    const txt = rmzCodesTxt(unusedCodes);
    await navigator.clipboard.writeText(txt.trim());
    downloadText(`rmz-${state.adminPerk}-codes.txt`, txt, "text/plain");
    toast(copy.exportedRmz);
  });
  const exportCsv = el("button", "outline", copy.exportCsv);
  exportCsv.type = "button";
  exportCsv.addEventListener("click", () => {
    downloadText(`maktoub-${state.adminPerk}-codes.csv`, `code,perk\n${unusedCodes.map((code) => `${code},${state.adminPerk}`).join("\n")}\n`, "text/csv");
  });
  const copyBtn = el("button", "ghost", copy.copyCodes);
  copyBtn.type = "button";
  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(rmzCodesTxt(unusedCodes).trim());
    toast(copy.copied);
  });
  const revoke = el("button", "ghost", copy.revokeUnused);
  revoke.type = "button";
  revoke.addEventListener("click", async () => {
    try {
      await revokeAdminCodes(state.adminCodes.length ? { codes: state.adminCodes } : { ids: unusedIds });
      state.adminCodes = [];
      const data = await fetchAdminCodes(state.adminPerk);
      state.adminStats = data.stats;
      state.adminUnused = data.unused;
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  const adminActions = el("div", "admin-actions");
  adminActions.append(generate, exportRmz, exportCsv, copyBtn, revoke);
  page.append(perks, count, days, uses, adminActions);
  if (unusedCodes.length) page.append(el("pre", "admin-codes preview-box", unusedCodes.join("\n")));
  return page;
}

function renderCodesModal(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("codes-modal");
  card.append(el("h3", "", copy.codes), el("p", "hint", copy.replyCodeHint));
  const code = field(copy.codePlaceholder, state.privateCode, (value) => (state.privateCode = value));
  const text = el("textarea");
  text.placeholder = copy.replyPlaceholder;
  text.value = state.privateText;
  text.addEventListener("input", () => {
    state.privateText = text.value;
  });
  const age = el("label", "checkline");
  const box = el("input");
  box.type = "checkbox";
  box.checked = state.ageOk;
  box.addEventListener("change", () => {
    state.ageOk = box.checked;
  });
  age.append(box, document.createTextNode(copy.ageConfirm));
  const send = el("button", "solid", copy.sendPrivate);
  send.type = "button";
  send.addEventListener("click", async () => {
    if (!state.ageOk) return;
    try {
      await sendPrivateReply(state.privateCode, state.privateText);
      state.privateText = "";
      toast(copy.sendPrivate);
      node.classList.remove("open");
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  card.append(code, text, age, send);
  return node;
}

async function route(): Promise<void> {
  const url = new URL(location.href);
  const path = url.pathname;
  if (path === "/" || path === "") {
    state.view = "home";
    const to = url.searchParams.get("to") || url.searchParams.get("q") || url.searchParams.get("name") || "";
    const mode = url.searchParams.get("mode");
    if (to) {
      if (mode === "username" || mode === "handle" || to.startsWith("@")) {
        state.searchMode = "handle";
        state.handleQuery = to.replace(/^@+/, "");
      } else {
        state.searchMode = "name";
        state.nameQuery = to;
      }
    } else {
      state.searched = false;
      state.wishes = [];
    }
  } else if (path === "/name" || path.startsWith("/name/")) {
    state.view = "home";
    state.nameQuery = url.searchParams.get("name") || decodeURIComponent(path.replace("/name/", "")) || state.nameQuery;
    state.handleQuery = url.searchParams.get("handle") || state.handleQuery;
    state.searchMode = state.handleQuery ? "handle" : "name";
  } else if (path === "/write") {
    state.view = "write";
    const prefill = parseWriteQuery(url.searchParams);
    if (prefill) {
      state.composeMode = prefill.mode;
      if (prefill.mode === "handle") state.composeHandle = prefill.recipient;
      else state.composeRecipient = prefill.recipient;
    }
    if (!state.sending) state.sentShare = state.sentShare;
  } else if (path === "/mine" || path === "/my" || path === "/drafts" || path === "/archive") {
    state.view = "mine";
    if (path === "/drafts" || url.searchParams.get("tab") === "drafts") state.mineTab = "drafts";
    if (path === "/archive") state.mineTab = "archive";
  } else if (path === "/trend") state.view = "trend";
  else if (path === "/store") {
    state.view = "store";
    state.redeemWishId = "";
  } else if (path === "/admin") state.view = "admin";
  else if (path === "/about") state.view = "about";
  else if (path === "/terms") state.view = "terms";
  else if (path === "/privacy") state.view = "privacy";
  else if (path === "/contact") state.view = "contact";
  else state.view = "missing";

  if (state.view === "home") {
    render();
    if (currentRecipient()) await searchLetters();
    else render();
  } else if (state.view === "trend") {
    try {
      const [trend, highlights] = await Promise.all([fetchTrend(), fetchHighlights()]);
      state.trend = trend.names;
      state.vip = trend.vip;
      state.highlights = highlights;
    } catch (error) {
      toast(errorMessage(error));
    }
    render();
  } else if (state.view === "admin") {
    try {
      if (await fetchAdminSession()) {
        const data = await fetchAdminCodes(state.adminPerk);
        state.adminStats = data.stats;
        state.adminUnused = data.unused;
        state.adminUnlocked = true;
      } else {
        state.adminUnlocked = false;
      }
    } catch (error) {
      state.adminUnlocked = false;
      toast(errorMessage(error));
    }
    render();
  } else render();
}

async function boot(): Promise<void> {
  applyChrome();
  loadDraft();
  try {
    state.config = await fetchConfig();
  } catch {
    state.config = null;
  }
  window.addEventListener("popstate", () => void route());
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (state.shareOpen) {
      state.shareOpen = false;
      render();
      return;
    }
    if (state.storeOpen) {
      state.storeOpen = false;
      state.redeemWishId = "";
      render();
    }
  });
  await route();
  const wishId = new URLSearchParams(location.search).get("wish");
  if (wishId) {
    try {
      const wish = await fetchWish(wishId);
      state.searched = true;
      state.wishes = [wish];
      state.opened.add(wish.id);
      if (wish.recipientName) {
        state.searchMode = "name";
        state.nameQuery = wish.recipientName;
      }
      render();
    } catch {
      toast(t(state.lang).error);
    }
  }
}

void boot();
