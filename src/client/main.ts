import {
  HINT_UNLOCKS,
  SOCIAL_PLATFORMS,
  WISH_CATEGORIES,
  WISH_THEMES,
  type HintUnlock,
  type PrivateReply,
  type PublicReply,
  type PublicWish,
  type SocialPlatform,
  type TrendName,
  type VipCard,
  type WishCategory,
  type WishSort,
  type WishTheme,
  isVipTheme,
} from "../shared/wishes";
import { STORE_PRODUCTS, perkBuyUrl, rmzCodesTxt, suggestCategory, type StorePerk } from "../shared/store";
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
  fetchRandomWish,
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
import { categoryLabel, platformLabel, t, themeLabel, type Lang } from "./i18n";
import { seoForPath } from "../shared/seo";
import { downloadWishCard } from "./share-card";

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
const VISITED_KEY = "saha_visited";
const VIP_TOKEN_KEY = "saha_vip_token";
const LAST_POST_KEY = "saha_last_post";

type View = "home" | "name" | "write" | "mine" | "trend" | "store" | "admin" | "about" | "terms" | "privacy" | "contact" | "missing";

const app = document.querySelector<HTMLDivElement>("#app")!;

const state = {
  lang: (localStorage.getItem(LANG_KEY) === "en" ? "en" : "ar") as Lang,
  theme: localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light",
  view: "home" as View,
  query: "",
  nameQuery: "",
  handleQuery: "",
  platform: "x" as SocialPlatform,
  searchMode: "name" as "name" | "handle",
  category: "",
  sort: "newest" as WishSort | "saved",
  composeAnonymous: true,
  composeCategory: "wish" as WishCategory,
  composeTheme: "emerald" as WishTheme,
  composeText: "",
  composeName: "",
  composeRecipient: "",
  composeHandle: "",
  composePlatform: "" as SocialPlatform | "",
  withReplyCode: false,
  hintOpen: false,
  hintHandle: "",
  hintName: "",
  hintPhone: "",
  hintUnlock: "now" as HintUnlock,
  quizOpen: false,
  quizQuestion: "",
  quizAnswer: "",
  preview: false,
  searchFocused: false,
  wishes: [] as PublicWish[],
  total: 0,
  filteredTotal: 0,
  totalLikes: 0,
  todayCount: 0,
  offset: 0,
  loading: false,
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
  categoryTouched: false,
  suggestedCategory: "" as WishCategory | "",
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
  menuOpen: false,
  writeOpen: false,
  advancedOpen: false,
  storeOpen: false,
  adminUnlocked: false,
};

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
function relativeTime(createdAt: number): string {
  const copy = t(state.lang);
  const delta = Math.max(0, Date.now() - createdAt);
  const minutes = Math.floor(delta / 60_000);
  if (minutes < 1) return copy.justNow;
  if (minutes < 60) return `${minutes}${copy.minutes}`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}${copy.hours}`;
  return `${Math.floor(hours / 24)}${copy.days}`;
}
function compactUi(): boolean {
  return window.matchMedia("(max-width: 640px)").matches;
}
function applyChrome(): void {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  document.documentElement.dataset.theme = state.theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", state.theme === "dark" ? "#0b1116" : "#0F4C5C");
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
      category: state.composeCategory,
      theme: state.composeTheme,
      handle: state.composeHandle,
      platform: state.composePlatform,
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
    if (typeof draft.category === "string") state.composeCategory = draft.category as WishCategory;
    if (typeof draft.theme === "string") state.composeTheme = draft.theme as WishTheme;
    state.composeHandle = typeof draft.handle === "string" ? draft.handle : "";
    state.composePlatform = typeof draft.platform === "string" ? (draft.platform as SocialPlatform | "") : "";
  } catch {
    /* ignore broken drafts */
  }
}

async function loadWall(reset = true): Promise<void> {
  state.loading = true;
  if (reset) state.offset = 0;
  render();
  try {
    if (state.sort === "saved") {
      const ids = [...readSet(SAVED_KEY)];
      const wishes = (await Promise.all(ids.map((id) => fetchWish(id).catch(() => null)))).filter((wish): wish is PublicWish => Boolean(wish));
      const q = state.query.trim().toLowerCase();
      state.wishes = wishes.filter((wish) => {
        const hay = `${wish.text} ${wish.authorName ?? ""} ${wish.recipientName} ${wish.recipientHandle} ${wish.category}`.toLowerCase();
        const categoryOk = !state.category || wish.category === state.category;
        return categoryOk && (!q || hay.includes(q));
      });
      const stats = await fetchWishes({ limit: 1 });
      state.total = stats.total;
      state.totalLikes = stats.totalLikes;
      state.todayCount = stats.todayCount;
      state.filteredTotal = state.wishes.length;
    } else {
      const data = await fetchWishes({
        q: state.view === "name" ? "" : state.query,
        name: state.view === "name" && state.searchMode === "name" ? state.nameQuery : "",
        handle: state.view === "name" && state.searchMode === "handle" ? state.handleQuery : "",
        platform: state.view === "name" && state.searchMode === "handle" ? state.platform : "",
        category: state.category,
        sort: state.sort === "popular" ? "popular" : "newest",
        limit: 30,
        offset: state.offset,
      });
      const blocked = readSet(BLOCKED_KEY);
      const visible = data.wishes.filter((wish) => !blocked.has(authorKey(wish)));
      state.wishes = reset ? visible : [...state.wishes, ...visible];
      state.total = data.total;
      state.filteredTotal = data.filteredTotal;
      state.totalLikes = data.totalLikes;
      state.todayCount = data.todayCount;
      state.suggestions = data.suggestions ?? [];
    }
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
  const shell = el("div", "shell");
  shell.append(renderTopbar());
  if (state.view === "home") shell.append(renderHero(), renderHighlights(), renderToolbar(), renderWall());
  else if (state.view === "name") shell.append(renderNamePage());
  else if (state.view === "write") shell.append(renderCompose(true));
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
  app.append(shell, renderSupportModal(), renderSpotlight(), renderShareModal(), renderVipModal(), renderCodesModal(), renderWriteModal(), renderRemember());
  applySeo();
}

function openWrite(): void {
  state.writeOpen = true;
  render();
}

function renderTopbar(): HTMLElement {
  const copy = t(state.lang);
  const bar = el("header", "topbar");
  const brand = el("button", "brand");
  brand.type = "button";
  brand.append(el("span", "", copy.brand), el("span", "brand-dot"));
  brand.addEventListener("click", () => go("/"));
  const nav = el("nav", "nav-links");
  for (const [label, path] of [
    [copy.trend, "/trend"],
    [copy.mine, "/mine"],
    [copy.store, "/store"],
  ] as const) {
    const btn = el("button", "text-link", label);
    btn.type = "button";
    btn.addEventListener("click", () => go(path));
    nav.append(btn);
  }
  const actions = el("div", "top-actions");
  const langBtn = el("button", "icon-btn desktop-only", copy.language);
  langBtn.type = "button";
  langBtn.setAttribute("aria-label", state.lang === "ar" ? "English" : "العربية");
  langBtn.addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    localStorage.setItem(LANG_KEY, state.lang);
    render();
  });
  const themeBtn = el("button", "icon-btn desktop-only", state.theme === "dark" ? "☀" : "☾");
  themeBtn.type = "button";
  themeBtn.setAttribute("aria-label", state.theme === "dark" ? copy.themeDark : copy.themeLight);
  themeBtn.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, state.theme);
    render();
  });
  const supportBtn = el("button", "text-link desktop-only", copy.support);
  supportBtn.type = "button";
  supportBtn.addEventListener("click", () => document.getElementById("support-modal")?.classList.add("open"));
  actions.append(nav, langBtn, themeBtn, supportBtn);

  const mobile = el("div", "mobile-nav");
  for (const [label, path] of [
    [copy.store, "/store"],
    [copy.mine, "/mine"],
  ] as const) {
    const btn = el("button", "text-link", label);
    btn.type = "button";
    btn.addEventListener("click", () => go(path));
    mobile.append(btn);
  }
  const menuBtn = el("button", "menu-btn", "☰");
  menuBtn.type = "button";
  menuBtn.setAttribute("aria-label", copy.menu);
  menuBtn.addEventListener("click", () => {
    state.menuOpen = !state.menuOpen;
    render();
  });
  mobile.append(menuBtn);
  const drawer = el("div", `drawer${state.menuOpen ? " open" : ""}`);
  for (const [label, path] of [
    [copy.trend, "/trend"],
    [copy.support, "support"],
    [copy.language, "lang"],
    [state.theme === "dark" ? copy.themeDark : copy.themeLight, "theme"],
  ] as const) {
    const btn = el("button", "text-link", label);
    btn.type = "button";
    btn.addEventListener("click", () => {
      state.menuOpen = false;
      if (path === "support") document.getElementById("support-modal")?.classList.add("open");
      else if (path === "lang") {
        state.lang = state.lang === "ar" ? "en" : "ar";
        localStorage.setItem(LANG_KEY, state.lang);
        render();
      } else if (path === "theme") {
        state.theme = state.theme === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, state.theme);
        render();
      } else go(path);
    });
    drawer.append(btn);
  }
  bar.append(brand, actions, mobile, drawer);
  return bar;
}

function postcardArt(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 360 168");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `
    <defs>
      <linearGradient id="twilight" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#1b3148"/>
        <stop offset=".45" stop-color="#3d4f6d"/>
        <stop offset="1" stop-color="#c9844a"/>
      </linearGradient>
      <linearGradient id="sea" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#d7a36a"/>
        <stop offset="1" stop-color="#1d3d4a"/>
      </linearGradient>
    </defs>
    <rect width="360" height="168" fill="url(#twilight)"/>
    <circle cx="268" cy="46" r="18" fill="#f3e2b0"/>
    <circle cx="276" cy="42" r="16" fill="#2a3d58"/>
    <g fill="#f7f1de">
      <circle cx="42" cy="28" r="1.2"/><circle cx="78" cy="18" r="1"/><circle cx="118" cy="34" r="1.3"/>
      <circle cx="156" cy="16" r="1"/><circle cx="198" cy="26" r="1.1"/><circle cx="312" cy="22" r="1.2"/>
      <circle cx="330" cy="48" r="1"/><circle cx="64" cy="52" r=".9"/>
    </g>
    <path d="M0 108 C48 92 86 118 128 104 C176 88 214 116 258 100 C300 86 328 108 360 96 L360 168 L0 168 Z" fill="#163844"/>
    <path d="M0 124 C60 112 110 136 168 122 C220 110 268 132 360 118 L360 168 L0 168 Z" fill="url(#sea)" opacity=".92"/>
    <path d="M0 142 C70 132 130 150 190 140 C250 130 300 148 360 138 L360 168 L0 168 Z" fill="#0f2c36" opacity=".55"/>
  `;
  return svg;
}

function renderEnvelope(): HTMLElement {
  const copy = t(state.lang);
  const stage = el("button", "envelope-stage");
  stage.type = "button";
  stage.setAttribute("aria-label", copy.writeNow);
  const envelope = el("div", "envelope");
  const postcard = el("div", "postcard");
  postcard.append(postcardArt());
  envelope.append(postcard, el("div", "envelope-back"), el("div", "envelope-front"), el("div", "envelope-flap"), el("div", "wax-seal", "م"), el("div", "stamp", "مكتوب"), el("div", "postmark"));
  stage.append(envelope);
  stage.addEventListener("click", () => openWrite());
  stage.addEventListener("mouseenter", () => stage.classList.add("open"));
  stage.addEventListener("mouseleave", () => stage.classList.remove("open"));
  return stage;
}

function renderHero(): HTMLElement {
  const copy = t(state.lang);
  const hero = el("section", "hero");
  const copyCol = el("div", "hero-copy");
  const h1 = el("h1");
  h1.append(el("span", "", copy.heroLine1), (() => {
    const line = el("span", "flourish", copy.heroLine2);
    return line;
  })());
  copyCol.append(h1, el("p", "lede", copy.tagline), renderSearchCard());
  const actions = el("div", "hero-actions");
  const write = el("button", "solid", copy.writeNow);
  write.type = "button";
  write.addEventListener("click", () => openWrite());
  const randomBtn = el("button", "quiet", copy.random);
  randomBtn.type = "button";
  randomBtn.addEventListener("click", () => void openRandom());
  actions.append(write, randomBtn);
  copyCol.append(actions, el("p", "live-count", `${state.total} ${copy.liveCount} · ${state.totalLikes} ${copy.likesLabel}`));
  hero.append(copyCol, renderEnvelope());
  return hero;
}

function renderSearchCard(): HTMLElement {
  const copy = t(state.lang);
  const wrap = el("div");
  const form = el("form", "search-bar");
  const input = el("input");
  input.type = "search";
  input.placeholder = state.searchMode === "name" ? copy.searchName : copy.searchHandle;
  input.value = state.searchMode === "name" ? state.nameQuery : state.handleQuery;
  input.addEventListener("input", () => {
    if (state.searchMode === "name") state.nameQuery = input.value;
    else state.handleQuery = input.value;
  });
  const modes = el("div", "search-switch");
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
  const submit = el("button", "solid", copy.searchBtn);
  submit.type = "submit";
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (state.searchMode === "name" && state.nameQuery.trim()) go(`/name?name=${encodeURIComponent(state.nameQuery.trim())}`);
    if (state.searchMode === "handle" && state.handleQuery.trim()) {
      go(`/name?handle=${encodeURIComponent(state.handleQuery.trim())}&platform=${state.platform}`);
    }
  });
  form.append(modes, input, submit);
  wrap.append(form);
  if (state.searchMode === "handle") {
    const platforms = el("div", "platforms");
    for (const platform of SOCIAL_PLATFORMS) {
      const pill = el("button", `pill${state.platform === platform ? " active" : ""}`, platformLabel(state.lang, platform));
      pill.type = "button";
      pill.addEventListener("click", () => {
        state.platform = platform;
        render();
      });
      platforms.append(pill);
    }
    wrap.append(platforms);
  }
  return wrap;
}

function renderCompose(standalone = false): HTMLElement {
  const copy = t(state.lang);
  const panel = el("section", "panel");
  panel.id = "compose";
  panel.append(el("h2", "", copy.composeTitle), el("p", "hint", copy.composeHint));
  const recipient = el("input");
  recipient.type = "text";
  recipient.maxLength = 50;
  recipient.placeholder = copy.recipientPlaceholder;
  recipient.value = state.composeRecipient;
  recipient.addEventListener("input", () => {
    state.composeRecipient = recipient.value;
    saveDraft();
  });
  const handle = el("input");
  handle.type = "text";
  handle.maxLength = 31;
  handle.placeholder = copy.handlePlaceholder;
  handle.value = state.composeHandle;
  handle.addEventListener("input", () => {
    state.composeHandle = handle.value;
    saveDraft();
  });
  const platform = el("select");
  platform.append(new Option(copy.byHandle, ""));
  for (const item of SOCIAL_PLATFORMS) platform.append(new Option(platformLabel(state.lang, item), item));
  platform.value = state.composePlatform;
  platform.addEventListener("change", () => {
    state.composePlatform = platform.value as SocialPlatform | "";
    saveDraft();
  });
  const textarea = el("textarea");
  textarea.maxLength = 2000;
  textarea.placeholder = copy.placeholder;
  textarea.value = state.composeText;
  const counter = el("div", "counter", `${state.composeText.trim().length} / 2000 ${copy.chars}`);
  textarea.addEventListener("input", () => {
    state.composeText = textarea.value;
    counter.textContent = `${textarea.value.trim().length} / 2000 ${copy.chars}`;
    const suggested = suggestCategory(textarea.value);
    state.suggestedCategory = suggested && suggested !== state.composeCategory ? suggested : "";
    saveDraft();
    const chip = panel.querySelector(".suggest-chip");
    if (chip) chip.replaceWith(renderCategoryChip());
  });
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
  const categories = el("div", "pills");
  for (const category of WISH_CATEGORIES) {
    const pill = el("button", `pill${state.composeCategory === category ? " active" : ""}`, categoryLabel(state.lang, category));
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.composeCategory = category;
      state.categoryTouched = true;
      state.suggestedCategory = "";
      render();
    });
    categories.append(pill);
  }
  const themes = el("div", "themes");
  for (const theme of WISH_THEMES) {
    if (isVipTheme(theme) && !isVip()) continue;
    const swatch = el("button", `swatch ${theme}${state.composeTheme === theme ? " active" : ""}`);
    swatch.type = "button";
    swatch.title = themeLabel(state.lang, theme);
    swatch.addEventListener("click", () => {
      state.composeTheme = theme;
      render();
    });
    themes.append(swatch);
  }
  const advancedToggle = el("button", "advanced-toggle", copy.advancedOptions);
  advancedToggle.type = "button";
  advancedToggle.addEventListener("click", () => {
    state.advancedOpen = !state.advancedOpen;
    render();
  });
  const extras = el("div", "pills");
  const codeToggle = el("button", `pill${state.withReplyCode ? " active" : ""}`, copy.addReplyCode);
  codeToggle.type = "button";
  codeToggle.addEventListener("click", () => {
    state.withReplyCode = !state.withReplyCode;
    render();
  });
  const hintToggle = el("button", `pill${state.hintOpen ? " active" : ""}`, copy.addHint);
  hintToggle.type = "button";
  hintToggle.addEventListener("click", () => {
    state.hintOpen = !state.hintOpen;
    render();
  });
  const quizToggle = el("button", `pill${state.quizOpen ? " active" : ""}`, copy.forRecipient);
  quizToggle.type = "button";
  quizToggle.addEventListener("click", () => {
    state.quizOpen = !state.quizOpen;
    render();
  });
  extras.append(codeToggle, hintToggle, quizToggle);
  const hintBox = el("div", `extra-box${state.hintOpen ? " show" : ""}`);
  const hintHandle = field(copy.hintAccount, state.hintHandle, (value) => (state.hintHandle = value));
  const hintName = field(copy.hintFullName, state.hintName, (value) => (state.hintName = value));
  const hintPhone = field(copy.hintPhone, state.hintPhone, (value) => (state.hintPhone = value), "tel");
  const unlocks = el("div", "pills");
  for (const unlock of HINT_UNLOCKS) {
    const label = unlock === "now" ? copy.hintNow : unlock === "day" ? copy.hintDay : copy.hintQuiz;
    const pill = el("button", `pill${state.hintUnlock === unlock ? " active" : ""}`, label);
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.hintUnlock = unlock;
      render();
    });
    unlocks.append(pill);
  }
  hintBox.append(el("p", "hint", copy.replyCodeHint), hintHandle, hintName, hintPhone, unlocks);
  const quizBox = el("div", `extra-box${state.quizOpen ? " show" : ""}`);
  quizBox.append(field(copy.quizQuestion, state.quizQuestion, (value) => (state.quizQuestion = value)), field(copy.quizAnswer, state.quizAnswer, (value) => (state.quizAnswer = value)));
  const publish = el("button", "solid", state.preview ? copy.publish : copy.preview);
  publish.type = "button";
  publish.addEventListener("click", async () => {
    if (!state.preview) {
      state.preview = true;
      render();
      return;
    }
    publish.disabled = true;
    publish.textContent = copy.publishing;
    try {
      const last = sessionStorage.getItem(LAST_POST_KEY);
      if (last === textarea.value.trim()) {
        toast(copy.duplicatePost);
        publish.disabled = false;
        publish.textContent = copy.publish;
        return;
      }
      const created = await createWish({
        text: textarea.value,
        authorName: nameInput.value,
        isAnonymous: state.composeAnonymous,
        category: state.composeCategory,
        theme: state.composeTheme,
        vipToken: vipToken() || undefined,
        recipientName: recipient.value,
        recipientHandle: handle.value,
        recipientPlatform: state.composePlatform,
        withReplyCode: state.withReplyCode,
        hintHandle: state.hintOpen ? state.hintHandle : "",
        hintName: state.hintOpen ? state.hintName : "",
        hintPhone: state.hintOpen ? state.hintPhone : "",
        hintUnlock: state.hintUnlock,
        quizQuestion: state.quizOpen ? state.quizQuestion : "",
        quizAnswer: state.quizOpen ? state.quizAnswer : "",
      });
      const tokens = readMap(TOKENS_KEY);
      tokens[created.wish.id] = created.deleteToken;
      writeMap(TOKENS_KEY, tokens);
      if (created.wish.replyCode) {
        const codes = readMap(CODES_KEY);
        codes[created.wish.id] = created.wish.replyCode;
        writeMap(CODES_KEY, codes);
      }
      state.total = created.total;
      state.composeText = "";
      state.composeName = "";
      state.composeRecipient = "";
      state.composeHandle = "";
      state.composeAnonymous = true;
      state.preview = false;
      state.withReplyCode = false;
      state.hintOpen = false;
      state.quizOpen = false;
      sessionStorage.setItem(LAST_POST_KEY, created.wish.text.trim());
      localStorage.removeItem(DRAFT_KEY);
      state.writeOpen = false;
      if (standalone) go("/");
      else await loadWall(true);
    } catch (error) {
      toast(errorMessage(error));
      publish.disabled = false;
      publish.textContent = copy.publish;
    }
  });
  const actions = el("div", "spread compose-actions");
  actions.append(themes, counter);
  const advanced = el("div", `advanced-box${state.advancedOpen ? " show" : ""}`);
  advanced.append(handle, platform, categories, extras, hintBox, quizBox, actions);
  panel.append(recipient, textarea, identity, nameField, renderCategoryChip(), advancedToggle, advanced);
  if (state.preview) {
    const preview = el("div", "preview-box", state.composeText);
    panel.append(preview);
  }
  panel.append(publish);
  return panel;
}

function field(placeholder: string, value: string, onInput: (value: string) => void, type = "text"): HTMLInputElement {
  const input = el("input");
  input.type = type;
  input.placeholder = placeholder;
  input.value = value;
  input.addEventListener("input", () => onInput(input.value));
  return input;
}

function renderToolbar(): HTMLElement {
  const copy = t(state.lang);
  const toolbar = el("section", "toolbar");
  const search = el("input");
  search.type = "search";
  search.placeholder = copy.searchPlaceholder;
  search.value = state.query;
  search.addEventListener("focus", () => {
    state.searchFocused = true;
  });
  search.addEventListener("blur", () => {
    state.searchFocused = false;
  });
  let timer = 0;
  search.addEventListener("input", () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      state.query = search.value;
      void loadWall(true);
    }, 220);
  });
  if (state.searchFocused) {
    queueMicrotask(() => {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    });
  }
  const categories = el("div", "filter-tabs");
  const all = el("button", `tab${state.category ? "" : " active"}`, copy.all);
  all.type = "button";
  all.addEventListener("click", () => {
    state.category = "";
    void loadWall(true);
  });
  categories.append(all);
  for (const category of WISH_CATEGORIES) {
    const tab = el("button", `tab${state.category === category ? " active" : ""}`, categoryLabel(state.lang, category));
    tab.type = "button";
    tab.addEventListener("click", () => {
      state.category = category;
      void loadWall(true);
    });
    categories.append(tab);
  }
  const sorts = el("div", "sort-tabs");
  for (const [sort, label] of [
    ["newest", copy.newest],
    ["popular", copy.popular],
    ["saved", copy.saved],
  ] as Array<[WishSort | "saved", string]>) {
    const tab = el("button", `tab${state.sort === sort ? " active" : ""}`, label);
    tab.type = "button";
    tab.addEventListener("click", () => {
      state.sort = sort;
      void loadWall(true);
    });
    sorts.append(tab);
  }
  toolbar.append(search, categories, sorts);
  return toolbar;
}

function renderWall(): HTMLElement {
  const copy = t(state.lang);
  const wall = el("section", "wall");
  if (state.loading && state.wishes.length === 0) {
    wall.append(el("div", "status", copy.loading));
    return wall;
  }
  if (state.wishes.length === 0) {
    wall.append(el("div", "empty", copy.empty));
    if (state.suggestions.length) {
      const box = el("div", "search-suggest");
      box.append(el("p", "hint", copy.searchSuggest));
      const pills = el("div", "pills");
      for (const name of state.suggestions) {
        const pill = el("button", "pill", name);
        pill.type = "button";
        pill.addEventListener("click", () => go(`/name?name=${encodeURIComponent(name)}`));
        pills.append(pill);
      }
      box.append(pills);
      wall.append(box);
    }
    return wall;
  }
  for (const wish of state.wishes) wall.append(renderWishCard(wish));
  if (state.sort !== "saved" && state.wishes.length < state.filteredTotal) {
    const more = el("button", "ghost", copy.loadMore);
    more.type = "button";
    more.addEventListener("click", () => {
      state.offset = state.wishes.length;
      void loadWall(false);
    });
    wall.append(more);
  }
  return wall;
}

function renderWishCard(wish: PublicWish): HTMLElement {
  const copy = t(state.lang);
  const tokens = readMap(TOKENS_KEY);
  const liked = readSet(LIKED_KEY);
  const saved = readSet(SAVED_KEY);
  const card = el("article", `wish-card ${wish.theme}${wish.isPinned ? " pinned" : ""}${wish.isRoyal ? " royal-card" : ""}${wish.sealStyle ? " sealed" : ""}`);
  card.id = `wish-${wish.id}`;
  const meta = el("div", "meta");
  meta.append(el("span", "badge", categoryLabel(state.lang, wish.category)));
  if (wish.isPinned) meta.append(el("span", "badge pin", copy.pinnedBadge));
  if (wish.isRoyal) meta.append(el("span", "badge royal", copy.royalBadge));
  if (wish.sealStyle) meta.append(el("span", "badge", copy.sealBadge));
  if (wish.vipBadge) meta.append(el("span", "badge yours", copy.vipBadge));
  if (tokens[wish.id]) meta.append(el("span", "badge yours", copy.yours));
  meta.append(el("span", "", authorLabel(wish)), el("span", "", relativeTime(wish.createdAt)));
  if (wish.recipientName || wish.recipientHandle) {
    const to = el("p", "recipient-line", `${copy.toLabel} ${wish.recipientName || `@${wish.recipientHandle}`}`);
    card.append(meta, to);
  } else {
    card.append(meta);
  }
  card.append(el("p", "wish-text", wish.text));
  if (wish.replyCode) {
    const codeRow = el("div", "card-actions");
    const copyCode = el("button", "ghost", `${wish.replyCode} · ${copy.copyCode}`);
    copyCode.type = "button";
    copyCode.addEventListener("click", async () => {
      await navigator.clipboard.writeText(wish.replyCode || "");
      toast(copy.copied);
    });
    codeRow.append(copyCode);
    card.append(codeRow);
  }
  const actions = el("div", "card-actions");
  const likeBtn = el("button", `icon-action${liked.has(wish.id) ? " liked" : ""}`, `❤️ ${copy.ameen} ${wish.likes}`);
  likeBtn.type = "button";
  likeBtn.addEventListener("click", async () => {
    try {
      const result = await likeWish(wish.id);
      const already = liked.has(wish.id);
      wish.likes = result.likes;
      liked.add(wish.id);
      writeSet(LIKED_KEY, liked);
      if (!already) state.totalLikes += 1;
      render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  const replyBtn = el("button", "icon-action", `💬 ${wish.replyCount}`);
  replyBtn.type = "button";
  replyBtn.addEventListener("click", () => void toggleReplies(wish.id));
  const saveBtn = el("button", "icon-action", saved.has(wish.id) ? "🔖" : "📑");
  saveBtn.title = saved.has(wish.id) ? copy.savedOn : copy.save;
  saveBtn.type = "button";
  saveBtn.addEventListener("click", () => {
    if (saved.has(wish.id)) saved.delete(wish.id);
    else saved.add(wish.id);
    writeSet(SAVED_KEY, saved);
    const archive = readSet(ARCHIVE_KEY);
    if (saved.has(wish.id)) archive.add(wish.id);
    writeSet(ARCHIVE_KEY, archive);
    if (state.sort === "saved") void loadWall(true);
    else render();
  });
  const shareBtn = el("button", "icon-action", "↗️");
  shareBtn.title = copy.share;
  shareBtn.type = "button";
  shareBtn.addEventListener("click", async () => {
    const url = `${location.origin}/?wish=${encodeURIComponent(wish.id)}`;
    await navigator.clipboard.writeText(url);
    toast(copy.copied);
  });
  const imageBtn = el("button", "icon-action", "🖼");
  imageBtn.title = copy.saveImage;
  imageBtn.type = "button";
  imageBtn.addEventListener("click", () => void downloadWishCard(wish, state.lang, authorLabel(wish)));
  const reportBtn = el("button", "icon-action", "⚑");
  reportBtn.title = copy.report;
  reportBtn.type = "button";
  reportBtn.addEventListener("click", async () => {
    try {
      await reportWish(wish.id, copy.report);
      toast(copy.reportSent);
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  const blockBtn = el("button", "icon-action", "⊘");
  blockBtn.title = copy.block;
  blockBtn.type = "button";
  blockBtn.addEventListener("click", () => {
    const blocked = readSet(BLOCKED_KEY);
    blocked.add(authorKey(wish));
    writeSet(BLOCKED_KEY, blocked);
    toast(copy.blockedAuthor);
    void loadWall(true);
  });
  const redeemBtn = el("button", "icon-action", "🔑");
  redeemBtn.title = copy.activateOnLetter;
  redeemBtn.type = "button";
  redeemBtn.addEventListener("click", () => {
    state.redeemWishId = wish.id;
    state.storeOpen = true;
    render();
  });
  actions.append(likeBtn, replyBtn, saveBtn, shareBtn, imageBtn, reportBtn, blockBtn, redeemBtn);
  if (isVip()) {
    const vipPin = el("button", "outline", copy.useVipPin);
    vipPin.type = "button";
    vipPin.addEventListener("click", async () => {
      try {
        await useVipPerk({ vipToken: vipToken(), wishId: wish.id, action: "pin" });
        toast(copy.pinnedBadge);
        await loadWall(true);
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    actions.append(vipPin);
  }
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
    const del = el("button", "icon-action", "🗑️");
    del.title = copy.delete;
    del.type = "button";
    del.addEventListener("click", async () => {
      if (!window.confirm(copy.deleteWishConfirm)) return;
      try {
        const result = await deleteWish(wish.id, tokens[wish.id]!);
        delete tokens[wish.id];
        writeMap(TOKENS_KEY, tokens);
        state.total = result.total;
        await loadWall(true);
      } catch (error) {
        toast(errorMessage(error));
      }
    });
    actions.append(del);
  }
  card.append(actions, renderReplies(wish));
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

function renderNamePage(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  const title = state.searchMode === "handle" ? `@${state.handleQuery}` : state.nameQuery;
  page.append(el("h1", "", `${copy.namePage} ${title}`), el("p", "hint", copy.nameDisclaimer));
  const actions = el("div", "hero-actions");
  const share = el("button", "ghost", copy.shareName);
  share.type = "button";
  share.addEventListener("click", async () => {
    await navigator.clipboard.writeText(location.href);
    toast(copy.copied);
  });
  const write = el("button", "solid", copy.newLetter);
  write.type = "button";
  write.addEventListener("click", () => {
    state.composeRecipient = state.nameQuery;
    state.composeHandle = state.handleQuery;
    state.composePlatform = state.searchMode === "handle" ? state.platform : "";
    go("/write");
  });
  actions.append(share, write);
  page.append(actions, renderWall());
  return page;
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
    const tokenRow = el("div", "search-row");
    const tokenInput = el("input");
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
  if (state.vip.length) {
    page.append(el("h2", "", copy.vipMembers));
    const vipList = el("div", "vip-list");
    for (const card of state.vip) {
      const item = el("div", "vip-item");
      item.append(el("b", "", card.name), el("span", "", card.handle ? `@${card.handle}` : card.message));
      if (card.handle) {
        const copyBtn = el("button", "ghost", copy.copyHandle);
        copyBtn.type = "button";
        copyBtn.addEventListener("click", async () => {
          await navigator.clipboard.writeText(card.handle);
          toast(copy.copied);
        });
        item.append(copyBtn);
      }
      vipList.append(item);
    }
    page.append(vipList);
  }
  const list = el("div", "trend-list");
  if (!state.trend.length) list.append(el("p", "empty", copy.trendEmpty));
  state.trend.forEach((item, index) => {
    const row = el("a", "trend-item");
    row.href = `/name?name=${encodeURIComponent(item.name)}`;
    row.addEventListener("click", (event) => {
      event.preventDefault();
      go(row.href.replace(location.origin, ""));
    });
    const movement = item.movement === "up" ? copy.movementUp : item.movement === "down" ? copy.movementDown : item.movement === "new" ? copy.movementNew : copy.movementSame;
    row.append(el("span", "rank", String(index + 1)), el("b", "", item.name), el("span", "", `${item.count} ${copy.messagesCount}`), el("span", "", movement));
    list.append(row);
  });
  page.append(list);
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
  const text = el("div");
  text.append(el("div", "credit", copy.credit));
  const links = el("div", "foot-links");
  for (const [label, path] of [
    [copy.about, "/about"],
    [copy.terms, "/terms"],
    [copy.privacy, "/privacy"],
    [copy.contact, "/contact"],
    [copy.haveCoupon, "#coupon"],
    [copy.store, "/store"],
    [copy.adminTitle, "/admin"],
  ] as const) {
    const btn = el("button", "text-link", label);
    btn.type = "button";
    btn.addEventListener("click", () => {
      if (path === "#coupon") {
        state.storeOpen = true;
        render();
      }
      else go(path);
    });
    links.append(btn);
  }
  text.append(links);
  const follow = el("a", "solid", copy.follow);
  follow.href = "https://x.com/plhkla?s=11";
  follow.target = "_blank";
  follow.rel = "noopener noreferrer";
  footer.append(img, text, follow);
  return footer;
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

function renderSpotlight(): HTMLElement {
  const { overlay: node } = overlay("spotlight-modal");
  return node;
}

function renderShareModal(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("share-modal");
  card.append(el("h3", "", copy.shareSite), el("p", "hint", location.origin));
  const share = el("button", "solid", copy.shareSite);
  share.type = "button";
  share.addEventListener("click", async () => {
    if (navigator.share) await navigator.share({ title: copy.brand, url: location.origin });
    else {
      await navigator.clipboard.writeText(location.origin);
      toast(copy.copied);
    }
  });
  const copyBtn = el("button", "ghost", copy.share);
  copyBtn.type = "button";
  copyBtn.addEventListener("click", async () => {
    await navigator.clipboard.writeText(location.origin);
    toast(copy.copied);
  });
  card.append(share, copyBtn);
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
  card.append(head, el("p", "hint", copy.storeHint));
  if (!storeConfig().ready) card.append(el("p", "hint", copy.storeReady));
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
        await redeemCoupon({ code: state.coupon, name: state.vipName, handle: state.vipHandle, platform: state.platform, message: state.vipMessage });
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
  return state.config?.store ?? { url: null, pin: null, royal: null, vip: null, seal: null, ready: false, platform: "rmz" as const };
}

function renderStoreCatalog(compact = false): HTMLElement {
  const copy = t(state.lang);
  const store = storeConfig();
  const wrap = el("div", compact ? "store-grid" : "store-grid");
  for (const product of STORE_PRODUCTS) {
    const card = el("article", "store-card");
    card.append(el("h3", "", `${product.icon} ${state.lang === "ar" ? product.nameAr : product.nameEn}`));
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
  const wish = field(copy.redeemNeedWish, state.redeemWishId, (value) => (state.redeemWishId = value));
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
      if (state.view === "home") await loadWall(true);
      else render();
    } catch (error) {
      toast(errorMessage(error));
    }
  });
  box.append(input, wish, goBtn);
  return box;
}

function renderStorePage(): HTMLElement {
  const copy = t(state.lang);
  const page = el("section", "page-card");
  page.append(el("h1", "", copy.storeTitle), el("p", "hint", copy.storeHint));
  if (!storeConfig().ready) page.append(el("p", "hint", copy.storeReady));
  page.append(renderStoreCatalog(), renderRedeemBox());
  return page;
}

function renderHighlights(): HTMLElement {
  const copy = t(state.lang);
  const section = el("section", "highlights");
  section.append(el("h2", "", copy.forYouNow));
  const items = [...state.highlights.pinned, ...state.highlights.loved].slice(0, 4);
  if (!items.length && !state.highlights.trending.length) {
    section.append(el("p", "empty", copy.empty));
    return section;
  }
  for (const wish of items) {
    const row = el("button", "simple-item");
    row.type = "button";
    row.append(el("span", "", `${wish.isPinned ? `${copy.pinnedBadge} · ` : ""}${wish.text.slice(0, 80)}`));
    row.addEventListener("click", () => {
      document.getElementById(`wish-${wish.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    section.append(row);
  }
  if (state.highlights.trending.length) {
    const names = el("div", "sort-tabs");
    for (const name of state.highlights.trending.slice(0, 6)) {
      const link = el("button", "tab", name.name);
      link.type = "button";
      link.addEventListener("click", () => go(`/name?name=${encodeURIComponent(name.name)}`));
      names.append(link);
    }
    section.append(names);
  }
  return section;
}

function renderCategoryChip(): HTMLElement {
  const copy = t(state.lang);
  const chip = el("div", "suggest-chip");
  if (!state.suggestedCategory) return chip;
  const btn = el("button", "pill", `${copy.suggestCategory}: ${categoryLabel(state.lang, state.suggestedCategory)} · ${copy.applySuggestion}`);
  btn.type = "button";
  btn.addEventListener("click", () => {
    if (!state.suggestedCategory) return;
    state.composeCategory = state.suggestedCategory;
    state.suggestedCategory = "";
    render();
  });
  chip.append(btn);
  return chip;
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

function renderWriteModal(): HTMLElement {
  const { overlay: node, card } = overlay("write-modal");
  card.classList.add("wide");
  if (state.writeOpen) node.classList.add("open");
  card.append(renderCompose(false));
  const close = el("button", "text-link", t(state.lang).close);
  close.type = "button";
  close.addEventListener("click", () => {
    state.writeOpen = false;
    node.classList.remove("open");
  });
  card.append(close);
  node.addEventListener("click", (event) => {
    if (event.target === node) {
      state.writeOpen = false;
      node.classList.remove("open");
    }
  });
  return node;
}

function renderRemember(): HTMLElement {
  const copy = t(state.lang);
  const { overlay: node, card } = overlay("remember-modal");
  if (!localStorage.getItem(VISITED_KEY)) node.classList.add("open");
  card.append(el("h3", "", copy.rememberTitle), el("p", "hint", copy.rememberBody));
  const close = el("button", "solid", copy.close);
  close.type = "button";
  close.addEventListener("click", () => {
    localStorage.setItem(VISITED_KEY, "1");
    node.classList.remove("open");
  });
  card.append(close);
  return node;
}

async function openRandom(wish?: PublicWish, excludeId?: string): Promise<void> {
  const copy = t(state.lang);
  try {
    const current = wish ?? (await fetchRandomWish(excludeId));
    const overlayNode = document.getElementById("spotlight-modal");
    const card = overlayNode?.querySelector(".modal-card");
    if (!overlayNode || !card) return;
    card.replaceChildren();
    card.append(el("p", "kicker", copy.spotlight), el("p", "wish-text", current.text), el("p", "hint", authorLabel(current)));
    const next = el("button", "solid", copy.nextWish);
    next.type = "button";
    next.addEventListener("click", () => void openRandom(undefined, current.id));
    const close = el("button", "ghost", copy.close);
    close.type = "button";
    close.addEventListener("click", () => overlayNode.classList.remove("open"));
    const actions = el("div", "card-actions");
    actions.append(next, close);
    card.append(actions);
    overlayNode.classList.add("open");
  } catch (error) {
    toast(errorMessage(error));
  }
}

async function route(): Promise<void> {
  const url = new URL(location.href);
  const path = url.pathname;
  if (path === "/" || path === "") {
    state.view = "home";
    const q = url.searchParams.get("q");
    if (q) state.query = q;
  }
  else if (path === "/name" || path.startsWith("/name/")) {
    state.view = "name";
    state.nameQuery = url.searchParams.get("name") || decodeURIComponent(path.replace("/name/", "")) || state.nameQuery;
    state.handleQuery = url.searchParams.get("handle") || state.handleQuery;
    const platform = url.searchParams.get("platform");
    if (platform && (SOCIAL_PLATFORMS as readonly string[]).includes(platform)) state.platform = platform as SocialPlatform;
    state.searchMode = state.handleQuery ? "handle" : "name";
  } else if (path === "/write") state.view = "write";
  else if (path === "/mine" || path === "/drafts" || path === "/archive") {
    state.view = "mine";
    if (path === "/drafts" || url.searchParams.get("tab") === "drafts") state.mineTab = "drafts";
    if (path === "/archive") state.mineTab = "archive";
  }   else if (path === "/trend") state.view = "trend";
  else if (path === "/store") {
    state.view = "store";
    state.redeemWishId = "";
  }
  else if (path === "/admin") state.view = "admin";
  else if (path === "/about") state.view = "about";
  else if (path === "/terms") state.view = "terms";
  else if (path === "/privacy") state.view = "privacy";
  else if (path === "/contact") state.view = "contact";
  else state.view = "missing";

  if (state.view === "home" || state.view === "name") {
    if (state.view === "home") {
      try {
        state.highlights = await fetchHighlights();
      } catch {
        state.highlights = { pinned: [], loved: [], trending: [] };
      }
    }
    await loadWall(true);
  } else if (state.view === "trend") {
    try {
      const data = await fetchTrend();
      state.trend = data.names;
      state.vip = data.vip;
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
    if (state.storeOpen || state.writeOpen || state.menuOpen) {
      state.storeOpen = false;
      state.redeemWishId = "";
      state.writeOpen = false;
      state.menuOpen = false;
      render();
    }
  });
  await route();
  const wishId = new URLSearchParams(location.search).get("wish");
  if (wishId) {
    try {
      const wish = await fetchWish(wishId);
      await openRandom(wish);
      document.getElementById(`wish-${wish.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch {
      toast(t(state.lang).error);
    }
  }
}

void boot();
