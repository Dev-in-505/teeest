import { WISH_CATEGORIES, WISH_THEMES, type PublicReply, type PublicWish, type WishCategory, type WishSort, type WishTheme } from "../shared/wishes";
import {
  createReply,
  createWish,
  deleteReply,
  deleteWish,
  fetchConfig,
  fetchRandomWish,
  fetchReplies,
  fetchWish,
  fetchWishes,
  likeWish,
  type ConfigResponse,
} from "./api";
import { categoryLabel, t, themeLabel, type Lang } from "./i18n";
import { downloadWishCard } from "./share-card";

const TOKENS_KEY = "saha_wish_tokens";
const REPLY_TOKENS_KEY = "saha_reply_tokens";
const LIKED_KEY = "saha_liked_wishes";
const SAVED_KEY = "saha_saved_wishes";
const LANG_KEY = "saha_lang";
const THEME_KEY = "saha_theme";

const app = document.querySelector<HTMLDivElement>("#app")!;

const state = {
  lang: (localStorage.getItem(LANG_KEY) === "en" ? "en" : "ar") as Lang,
  theme: localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark",
  query: "",
  category: "",
  sort: "newest" as WishSort | "saved",
  composeAnonymous: true,
  composeCategory: "wish" as WishCategory,
  composeTheme: "emerald" as WishTheme,
  composeText: "",
  composeName: "",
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
}

function errorMessage(error: unknown): string {
  const copy = t(state.lang);
  const code = error && typeof error === "object" && "code" in error ? String((error as { code?: string }).code) : "";
  if (code === "rate_limited") return copy.rateLimited;
  if (code === "bad_text") return copy.tooShort;
  return copy.error;
}

async function loadWall(reset = true): Promise<void> {
  state.loading = true;
  if (reset) state.offset = 0;
  render();
  try {
    if (state.sort === "saved") {
      const ids = [...readSet(SAVED_KEY)];
      const wishes = (await Promise.all(ids.map((id) => fetchWish(id).catch(() => null)))).filter((wish): wish is PublicWish => Boolean(wish));
      const q = state.query.trim();
      state.wishes = wishes.filter((wish) => {
        const hay = `${wish.text} ${wish.authorName ?? ""} ${wish.category}`.toLowerCase();
        const categoryOk = !state.category || wish.category === state.category;
        return categoryOk && (!q || hay.includes(q.toLowerCase()));
      });
      const stats = await fetchWishes({ limit: 1 });
      state.total = stats.total;
      state.totalLikes = stats.totalLikes;
      state.todayCount = stats.todayCount;
      state.filteredTotal = state.wishes.length;
    } else {
      const data = await fetchWishes({
        q: state.query,
        category: state.category,
        sort: state.sort,
        limit: 30,
        offset: state.offset,
      });
      state.wishes = reset ? data.wishes : [...state.wishes, ...data.wishes];
      state.total = data.total;
      state.filteredTotal = data.filteredTotal;
      state.totalLikes = data.totalLikes;
      state.todayCount = data.todayCount;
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
  shell.append(renderTopbar(), renderHero(), renderCompose(), renderToolbar(), renderWall(), renderFooter());
  app.append(shell, renderSupportModal(), renderSpotlight());
  document.title = copy.brand;
}

function renderTopbar(): HTMLElement {
  const copy = t(state.lang);
  const bar = el("header", "topbar");
  const brand = el("div", "brand");
  brand.append(el("div", "brand-mark", "✉"), el("span", "", copy.brand));
  const actions = el("div", "top-actions");
  const langBtn = el("button", "ghost lang-btn", copy.language);
  langBtn.type = "button";
  langBtn.setAttribute("aria-label", state.lang === "ar" ? "English" : "العربية");
  langBtn.title = langBtn.getAttribute("aria-label") ?? "";
  langBtn.addEventListener("click", () => {
    state.lang = state.lang === "ar" ? "en" : "ar";
    localStorage.setItem(LANG_KEY, state.lang);
    render();
  });
  const themeBtn = el("button", "ghost", compactUi() ? (state.theme === "dark" ? copy.themeDarkShort : copy.themeLightShort) : state.theme === "dark" ? copy.themeDark : copy.themeLight);
  themeBtn.type = "button";
  themeBtn.setAttribute("aria-label", state.theme === "dark" ? copy.themeDark : copy.themeLight);
  themeBtn.title = state.theme === "dark" ? copy.themeDark : copy.themeLight;
  themeBtn.addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_KEY, state.theme);
    render();
  });
  const supportBtn = el("button", "ghost", compactUi() ? copy.supportShort : copy.support);
  supportBtn.type = "button";
  supportBtn.setAttribute("aria-label", copy.support);
  supportBtn.title = copy.support;
  supportBtn.addEventListener("click", () => document.getElementById("support-modal")?.classList.add("open"));
  actions.append(langBtn, themeBtn, supportBtn);
  bar.append(brand, actions);
  return bar;
}

function renderHero(): HTMLElement {
  const copy = t(state.lang);
  const hero = el("section", "hero");
  hero.append(el("p", "kicker", copy.spotlight), el("h1", "", copy.brand), el("p", "", copy.tagline));
  const stats = el("div", "stats");
  const items: Array<[number, string]> = [
    [state.total, compactUi() ? copy.totalLabelShort : copy.totalLabel],
    [state.todayCount, copy.todayLabel],
    [state.totalLikes, copy.likesLabel],
  ];
  for (const [value, label] of items) {
    const card = el("div", "stat");
    card.append(el("b", "", String(value)), el("span", "", label));
    stats.append(card);
  }
  const randomBtn = el("button", "solid random-btn", copy.random);
  randomBtn.type = "button";
  randomBtn.addEventListener("click", () => void openRandom());
  const meta = el("div", "hero-meta");
  meta.append(stats, randomBtn);
  hero.append(meta);
  return hero;
}

function renderCompose(): HTMLElement {
  const copy = t(state.lang);
  const panel = el("section", "panel");
  panel.append(el("h2", "", copy.composeTitle), el("p", "hint", copy.composeHint));
  const textarea = el("textarea");
  textarea.maxLength = 500;
  textarea.placeholder = copy.placeholder;
  textarea.value = state.composeText;
  const counter = el("div", "counter", `${state.composeText.trim().length} / 500 ${copy.chars}`);
  textarea.addEventListener("input", () => {
    state.composeText = textarea.value;
    counter.textContent = `${textarea.value.trim().length} / 500 ${copy.chars}`;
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
      render();
    });
    categories.append(pill);
  }

  const themes = el("div", "themes");
  for (const theme of WISH_THEMES) {
    const swatch = el("button", `swatch ${theme}${state.composeTheme === theme ? " active" : ""}`);
    swatch.type = "button";
    swatch.title = themeLabel(state.lang, theme);
    swatch.addEventListener("click", () => {
      state.composeTheme = theme;
      render();
    });
    themes.append(swatch);
  }

  const publish = el("button", "solid", copy.publish);
  publish.type = "button";
  publish.addEventListener("click", async () => {
    publish.disabled = true;
    publish.textContent = copy.publishing;
    try {
      const created = await createWish({
        text: textarea.value,
        authorName: nameInput.value,
        isAnonymous: state.composeAnonymous,
        category: state.composeCategory,
        theme: state.composeTheme,
      });
      const tokens = readMap(TOKENS_KEY);
      tokens[created.wish.id] = created.deleteToken;
      writeMap(TOKENS_KEY, tokens);
      state.total = created.total;
      state.composeText = "";
      state.composeName = "";
      state.composeAnonymous = true;
      await loadWall(true);
    } catch (error) {
      toast(errorMessage(error));
      publish.disabled = false;
      publish.textContent = copy.publish;
    }
  });

  const actions = el("div", "spread compose-actions");
  actions.append(themes, counter);
  panel.append(textarea, identity, nameField, categories, actions, publish);
  return panel;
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

  const categories = el("div", "pills");
  const all = el("button", `pill${state.category ? "" : " active"}`, copy.all);
  all.type = "button";
  all.addEventListener("click", () => {
    state.category = "";
    void loadWall(true);
  });
  categories.append(all);
  for (const category of WISH_CATEGORIES) {
    const pill = el("button", `pill${state.category === category ? " active" : ""}`, categoryLabel(state.lang, category));
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.category = category;
      void loadWall(true);
    });
    categories.append(pill);
  }

  const sorts = el("div", "pills");
  const sortItems: Array<[WishSort | "saved", string]> = [
    ["newest", copy.newest],
    ["popular", copy.popular],
    ["saved", copy.saved],
  ];
  for (const [sort, label] of sortItems) {
    const pill = el("button", `pill sort${state.sort === sort ? " active" : ""}`, label);
    pill.type = "button";
    pill.addEventListener("click", () => {
      state.sort = sort;
      void loadWall(true);
    });
    sorts.append(pill);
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
  const card = el("article", `wish-card ${wish.theme}`);
  card.id = `wish-${wish.id}`;
  const meta = el("div", "meta");
  meta.append(el("span", "badge", categoryLabel(state.lang, wish.category)));
  if (tokens[wish.id]) meta.append(el("span", "badge yours", copy.yours));
  meta.append(el("span", "", authorLabel(wish)), el("span", "", relativeTime(wish.createdAt)));
  const text = el("p", "wish-text", wish.text);
  const actions = el("div", "card-actions");

  const likeBtn = el("button", `ghost${liked.has(wish.id) ? " liked" : ""}`, `${copy.ameen} ❤️ ${wish.likes}`);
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

  const replyBtn = el("button", "ghost", `💬 ${wish.replyCount}`);
  replyBtn.type = "button";
  replyBtn.addEventListener("click", () => void toggleReplies(wish.id));

  const saveBtn = el("button", "ghost", saved.has(wish.id) ? copy.savedOn : copy.save);
  saveBtn.type = "button";
  saveBtn.addEventListener("click", () => {
    if (saved.has(wish.id)) saved.delete(wish.id);
    else saved.add(wish.id);
    writeSet(SAVED_KEY, saved);
    if (state.sort === "saved") void loadWall(true);
    else render();
  });

  const shareBtn = el("button", "ghost", copy.share);
  shareBtn.type = "button";
  shareBtn.addEventListener("click", async () => {
    const url = `${location.origin}/?wish=${encodeURIComponent(wish.id)}`;
    await navigator.clipboard.writeText(url);
    toast(copy.copied);
  });

  const imageBtn = el("button", "ghost", copy.saveImage);
  imageBtn.type = "button";
  imageBtn.addEventListener("click", () => void downloadWishCard(wish, state.lang, authorLabel(wish)));

  actions.append(likeBtn, replyBtn, saveBtn, shareBtn, imageBtn);

  if (tokens[wish.id]) {
    const del = el("button", "ghost", copy.delete);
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

  card.append(meta, text, actions, renderReplies(wish));
  return card;
}

function renderReplies(wish: PublicWish): HTMLElement {
  const copy = t(state.lang);
  const box = el("div", `replies${state.openReplies.has(wish.id) ? " open" : ""}`);
  if (!state.openReplies.has(wish.id)) return box;
  const replies = state.replies.get(wish.id) ?? [];
  const replyTokens = readMap(REPLY_TOKENS_KEY);
  for (const reply of replies) {
    const item = el("div", "reply");
    const meta = el("div", "meta");
    meta.append(el("span", "", authorLabel(reply)), el("span", "", relativeTime(reply.createdAt)));
    if (replyTokens[reply.id]) {
      const del = el("button", "ghost", copy.delete);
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
    item.append(meta, el("p", "", reply.text));
    box.append(item);
  }

  const form = el("div", "reply-form");
  const textarea = el("textarea");
  textarea.maxLength = 300;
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
  const follow = el("a", "solid", copy.follow);
  follow.href = "https://x.com/plhkla?s=11";
  follow.target = "_blank";
  follow.rel = "noopener noreferrer";
  footer.append(img, text, follow);
  return footer;
}

function renderSupportModal(): HTMLElement {
  const copy = t(state.lang);
  const overlay = el("div", "overlay");
  overlay.id = "support-modal";
  const card = el("div", "modal-card");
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
    if (!href) continue;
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
  close.addEventListener("click", () => overlay.classList.remove("open"));
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) overlay.classList.remove("open");
  });
  const follow = el("a", "solid", copy.follow);
  follow.href = "https://x.com/plhkla?s=11";
  follow.target = "_blank";
  follow.rel = "noopener noreferrer";
  card.append(list, follow, close);
  overlay.append(card);
  return overlay;
}

function renderSpotlight(): HTMLElement {
  const overlay = el("div", "overlay");
  overlay.id = "spotlight-modal";
  overlay.append(el("div", "modal-card"));
  return overlay;
}

async function openRandom(wish?: PublicWish, excludeId?: string): Promise<void> {
  const copy = t(state.lang);
  try {
    const current = wish ?? (await fetchRandomWish(excludeId));
    const overlay = document.getElementById("spotlight-modal");
    const card = overlay?.querySelector(".modal-card");
    if (!overlay || !card) return;
    card.replaceChildren();
    card.append(el("p", "kicker", copy.spotlight), el("p", "wish-text", current.text), el("p", "hint", authorLabel(current)));
    const next = el("button", "solid", copy.nextWish);
    next.type = "button";
    next.addEventListener("click", () => void openRandom(undefined, current.id));
    const close = el("button", "ghost", copy.close);
    close.type = "button";
    close.addEventListener("click", () => overlay.classList.remove("open"));
    const actions = el("div", "card-actions");
    actions.append(next, close);
    card.append(actions);
    overlay.classList.add("open");
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) overlay.classList.remove("open");
    });
  } catch (error) {
    toast(errorMessage(error));
  }
}

async function boot(): Promise<void> {
  applyChrome();
  try {
    state.config = await fetchConfig();
  } catch {
    state.config = null;
  }
  await loadWall(true);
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
