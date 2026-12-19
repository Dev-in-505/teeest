import { ACHIEVEMENT_IDS, type FriendCard, type FriendRequestCard, type GameInvite, type LeaderboardRow, type PaymentConfig, type PublicUser, type QuestState } from "../shared/accounts";
import { AVATAR_EMOJI, type AvatarId } from "../shared/avatars";
import { isRoomCode, normalizeRoomCode } from "../shared/codes";
import {
  applyGameMove,
  botGameMove,
  createGame,
  gameAlarmAt,
  gameOnAlarm,
  gameWinner,
  viewGame,
  type AnyState,
} from "../shared/games/index";
import type { MemoryState } from "../shared/games/memory";
import type { RpsState } from "../shared/games/rps";
import { PRESETS, REACTIONS, type RoomSnapshot } from "../shared/protocol";
import { GAME_IDS, type GameId, type GameOptions, type Seat, type TttMode, type Winner } from "../shared/types";
import {
  acceptFriend,
  declineFriend,
  dismissInvite,
  fetchConfig,
  fetchLeaderboard,
  fetchMe,
  guestId,
  heartbeat,
  inviteFriend,
  recordBotProgress,
  removeFriend,
  requestFriend,
  saveAccountProfile,
  searchPlayers,
  signin,
  signout,
  signup,
} from "./api";
import { ArcadeAudio } from "./audio";
import { avatarSvg } from "./avatar-art";
import { renderGameBoard } from "./boards";
import { burstConfetti, burstEmoji, burstPhrase } from "./fx";
import { achievementLabel, gameBlurb, gameTitle, presetLabel, questLabel, t, type Lang } from "./i18n";
import { createRoom, lookupRoom, makeToken, MatchSocket, RoomSocket, roomToken } from "./net";
import { displayName, loadProfile, saveProfile } from "./profile";
import { loadStats, recordMatch, streakBadge, type StatsState } from "./stats";

type Mode = "bot" | "friend" | "random";
type Screen = "home" | "modes" | "friend" | "search" | "play" | "auth" | "account" | "friends" | "leaderboard" | "support";

const audio = new ArcadeAudio();
const app = document.querySelector<HTMLDivElement>("#app")!;
const DEV_X = "https://x.com/plhkla?s=11";

const state = {
  lang: (localStorage.getItem("saha:lang") === "en" ? "en" : "ar") as Lang,
  profile: loadProfile(),
  stats: loadStats(),
  screen: "home" as Screen,
  gameId: "tictactoe" as GameId,
  options: { tttMode: "infinite" } as GameOptions,
  mode: "bot" as Mode,
  error: "",
  notice: "",
  roomCode: "",
  joinInput: "",
  you: 0 as Seat,
  snapshot: null as RoomSnapshot | null,
  localGame: null as AnyState | null,
  localWinner: null as Winner,
  botThinking: false,
  botRound: 0,
  recordedKey: "",
  celebratedKey: "",
  netStatus: "open" as "open" | "reconnecting" | "closed",
  user: null as PublicUser | null,
  quests: [] as QuestState[],
  invites: [] as GameInvite[],
  friends: [] as FriendCard[],
  incoming: [] as FriendRequestCard[],
  outgoing: [] as FriendRequestCard[],
  searchRows: [] as Array<Omit<FriendCard, "friendshipId">>,
  searchQuery: "",
  board: [] as LeaderboardRow[],
  boardSort: "xp" as "xp" | "wins" | "streak",
  payments: { stripe: null, paypal: null, moyasar: null, buyMeACoffee: null, stcPay: null } as PaymentConfig,
  onlinePlayers: 0,
  activeRooms: 0,
  authMode: "signin" as "signin" | "signup",
  authUser: "",
  authPass: "",
  authName: "",
};

let roomSocket: RoomSocket | null = null;
let matchSocket: MatchSocket | null = null;
let botTimer: number | null = null;
let alarmTimer: number | null = null;
let clockTimer: number | null = null;
let presenceTimer: number | null = null;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function applyDir(): void {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  localStorage.setItem("saha:lang", state.lang);
}

function myName(): string {
  if (state.user) return state.user.displayName;
  return displayName(state.profile, state.lang === "ar" ? "أنت" : "You");
}

function myAvatar(): AvatarId {
  return state.user?.avatar ?? state.profile.avatar;
}

function clearTimers(): void {
  if (botTimer) window.clearTimeout(botTimer);
  if (alarmTimer) window.clearTimeout(alarmTimer);
  botTimer = null;
  alarmTimer = null;
}

function leaveSession(): void {
  clearTimers();
  roomSocket?.close();
  matchSocket?.cancel();
  roomSocket = null;
  matchSocket = null;
  state.snapshot = null;
  state.localGame = null;
  state.localWinner = null;
  state.botThinking = false;
  state.roomCode = "";
  state.recordedKey = "";
  state.celebratedKey = "";
  state.notice = "";
}

function go(screen: Screen): void {
  state.screen = screen;
  state.error = "";
  state.notice = "";
  render();
}

function currentGame(): unknown {
  if (state.mode === "bot") {
    if (!state.localGame) return null;
    return viewGame(state.gameId, state.localGame, 0);
  }
  return state.snapshot?.game ?? null;
}

function currentWinner(): Winner {
  if (state.mode === "bot") return state.localWinner;
  return state.snapshot?.winner ?? null;
}

function canAct(): boolean {
  if (state.mode === "bot") {
    if (!state.localGame || state.localWinner !== null || state.botThinking) return false;
    if (state.gameId === "rps") {
      const game = state.localGame as RpsState;
      return game.phase === "picking" && game.picks[0] === null;
    }
    if (state.gameId === "memory") {
      const game = state.localGame as MemoryState;
      return game.turn === 0 && game.lockUntil === null;
    }
    return (state.localGame as { turn?: Seat }).turn === 0;
  }
  const snap = state.snapshot;
  if (!snap || snap.status !== "playing" || !snap.game) return false;
  if (state.gameId === "rps") {
    const game = snap.game as { phase: string; picks: Array<unknown> };
    return game.phase === "picking" && game.picks[state.you] == null;
  }
  if (state.gameId === "memory") {
    const game = snap.game as { turn: Seat; lockUntil: number | null };
    return game.turn === state.you && game.lockUntil === null;
  }
  return (snap.game as { turn?: Seat }).turn === state.you;
}

function matchKey(): string {
  if (state.mode === "bot") return `bot:${state.botRound}`;
  const snap = state.snapshot;
  return `${state.roomCode}:${snap?.series.join("-") ?? "0-0"}:${snap?.status ?? ""}:${snap?.winner ?? ""}`;
}

function settleLocal(): void {
  if (!state.localGame) return;
  state.localWinner = gameWinner(state.gameId, state.localGame);
}

function scheduleLocalAlarm(): void {
  if (alarmTimer) window.clearTimeout(alarmTimer);
  if (state.mode !== "bot" || !state.localGame || state.localWinner !== null) return;
  const at = gameAlarmAt(state.gameId, state.localGame);
  if (at === null) return;
  alarmTimer = window.setTimeout(() => {
    if (!state.localGame) return;
    state.localGame = gameOnAlarm(state.gameId, state.localGame, Date.now());
    settleLocal();
    if (state.gameId === "rps") audio.play("reveal");
    render();
    scheduleLocalAlarm();
    scheduleBot();
  }, Math.max(0, at - Date.now()));
}

function scheduleBot(): void {
  if (botTimer) window.clearTimeout(botTimer);
  if (state.mode !== "bot" || !state.localGame || state.localWinner !== null) return;
  const move = botGameMove(state.gameId, state.localGame, 1);
  if (move == null) return;
  state.botThinking = true;
  render();
  botTimer = window.setTimeout(() => {
    if (!state.localGame) return;
    const result = applyGameMove(state.gameId, state.localGame, 1, move, Date.now());
    state.botThinking = false;
    if (result.ok) {
      state.localGame = result.state;
      settleLocal();
      audio.play(state.gameId === "connect4" ? "drop" : state.gameId === "memory" ? "flip" : "place");
    }
    render();
    scheduleLocalAlarm();
    scheduleBot();
  }, 480 + Math.random() * 420);
}

function startBotGame(): void {
  leaveSession();
  state.mode = "bot";
  state.you = 0;
  state.botRound += 1;
  state.localGame = createGame(state.gameId, state.options, Math.random, Date.now());
  state.localWinner = null;
  state.screen = "play";
  audio.play("join");
  render();
  scheduleLocalAlarm();
  scheduleBot();
}

function connectRoom(code: string): void {
  roomSocket?.close();
  const token = roomToken(code);
  roomSocket = new RoomSocket(code, token, myName(), myAvatar(), {
    onWelcome: (_you, snapshot) => {
      state.you = snapshot.you ?? 0;
      state.snapshot = snapshot;
      state.screen = "play";
      audio.play("join");
      render();
    },
    onState: (snapshot) => {
      const prev = state.snapshot?.status;
      state.snapshot = snapshot;
      if (snapshot.status === "playing" && prev !== "playing") audio.play("join");
      render();
    },
    onReaction: (from, emoji, preset) => {
      audio.play("react");
      const host = document.querySelector<HTMLElement>(".play-shell") ?? app;
      if (emoji) burstEmoji(host, emoji, from === state.you);
      if (preset) burstPhrase(host, presetLabel(state.lang, preset), from === state.you);
    },
    onError: (code) => {
      state.error = code === "room_full" ? t(state.lang, "roomFull") : t(state.lang, "errorGeneric");
      render();
    },
    onStatus: (status) => {
      state.netStatus = status;
      if (state.screen === "play") render();
    },
  });
  roomSocket.connect();
}

async function createFriendRoom(): Promise<void> {
  try {
    const created = await createRoom(state.gameId, state.options);
    state.roomCode = created.code;
    state.mode = "friend";
    history.replaceState({}, "", `/?room=${created.code}`);
    connectRoom(created.code);
    state.screen = "play";
    render();
  } catch {
    state.error = t(state.lang, "errorGeneric");
    render();
  }
}

async function joinByCode(raw: string): Promise<void> {
  const code = normalizeRoomCode(raw);
  if (!isRoomCode(code)) {
    state.error = t(state.lang, "invalidCode");
    render();
    return;
  }
  try {
    const info = await lookupRoom(code);
    state.gameId = info.gameId;
    state.options = info.options;
    state.roomCode = code;
    state.mode = "friend";
    history.replaceState({}, "", `/?room=${code}`);
    connectRoom(code);
    state.screen = "play";
    render();
  } catch {
    state.error = t(state.lang, "invalidCode");
    render();
  }
}

function startSearch(): void {
  leaveSession();
  state.mode = "random";
  state.screen = "search";
  render();
  const token = makeToken();
  matchSocket = new MatchSocket(state.gameId, state.options, token, myName(), myAvatar(), {
    onQueued: () => render(),
    onMatched: (code) => {
      matchSocket = null;
      state.roomCode = code;
      sessionStorage.setItem(`saha:token:${code}`, token);
      history.replaceState({}, "", `/?room=${code}`);
      connectRoom(code);
      state.screen = "play";
      render();
    },
    onError: () => {
      state.error = t(state.lang, "errorGeneric");
      go("modes");
    },
    onClose: () => {
      if (state.screen === "search") {
        state.error = t(state.lang, "errorGeneric");
        go("modes");
      }
    },
  });
  matchSocket.connect();
}

function xIcon(): string {
  return `<svg class="x-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18.9 2H22l-7.7 8.8L23.2 22h-6.5l-5.1-6.7L5.8 22H2.7l8.2-9.4L1 2h6.7l4.6 6.1L18.9 2zm-1.1 18h1.8L6.3 3.9H4.4L17.8 20z"/></svg>`;
}

function followLink(): string {
  return `<a class="follow-btn" href="${DEV_X}" target="_blank" rel="noopener noreferrer">${xIcon()} ${t(state.lang, "followDev")}</a>`;
}

function footer(): string {
  return `
    <footer class="site-footer">
      <div class="footer-inner">
        <div class="dev-brand">
          <img src="/developer.jpg" alt="${escapeHtml(state.lang === "ar" ? "ابو قحط" : "Abu Qaht")}" width="64" height="64" />
          <div>
            <strong>${t(state.lang, "createdBy")}</strong>
            <div class="muted">${t(state.lang, "footer")}</div>
          </div>
        </div>
        ${followLink()}
      </div>
    </footer>
  `;
}

function header(): string {
  const badge = streakBadge(state.stats);
  const badgeText =
    badge === "hot" ? t(state.lang, "badgeHot") : badge === "warm" ? t(state.lang, "badgeWarm") : badge === "start" ? t(state.lang, "badgeStart") : "";
  return `
    <header class="topbar">
      <button class="brand" data-action="home" type="button">
        <span class="brand-mark">س</span>
        <span>${t(state.lang, "brand")}</span>
      </button>
      <div class="top-actions">
        ${badge ? `<span class="streak-badge ${badge}">🔥 ${state.stats.streak} · ${badgeText}</span>` : ""}
        ${state.user ? `<span class="player-id-chip"><b>${escapeHtml(state.user.playerId)}</b><button class="id-copy" data-action="copy-id" type="button">${t(state.lang, "copyId")}</button></span>` : ""}
        <button class="support-btn" data-action="support" type="button">${t(state.lang, "support")}</button>
        <button class="chip hide-mobile" data-action="friends" type="button">${t(state.lang, "friends")}</button>
        <button class="chip hide-mobile" data-action="leaderboard" type="button">${t(state.lang, "leaderboard")}</button>
        ${
          state.user
            ? `<button class="auth-btn" data-action="account" type="button">${escapeHtml(state.user.displayName)}</button>
               <button class="chip" data-action="signout" type="button">${t(state.lang, "signOut")}</button>`
            : `<button class="auth-btn" data-action="auth" type="button">${t(state.lang, "signIn")}</button>`
        }
        <button class="icon-btn" data-action="account" type="button" title="${t(state.lang, "profile")}">${avatarSvg(myAvatar(), 32)}</button>
        <button class="chip" data-action="lang" type="button">${t(state.lang, "language")}</button>
        <button class="icon-btn" data-action="music" type="button" aria-label="${audio.musicMuted ? t(state.lang, "musicOff") : t(state.lang, "musicOn")}">${audio.musicMuted ? "🎵" : "🎶"}</button>
        <button class="icon-btn" data-action="sfx" type="button" aria-label="${audio.sfxMuted ? t(state.lang, "unmute") : t(state.lang, "mute")}">${audio.sfxMuted ? "🔇" : "🔊"}</button>
      </div>
    </header>
  `;
}

function inviteBanner(): string {
  const invite = state.invites[0];
  if (!invite) return "";
  return `
    <div class="invite-banner">
      <strong>${t(state.lang, "inviteBanner")}</strong>
      <div>${escapeHtml(invite.fromName)} · ${gameTitle(state.lang, invite.gameId)} · ${escapeHtml(invite.roomCode)}</div>
      <div class="auth-actions">
        <button class="primary" data-action="join-invite" data-code="${escapeHtml(invite.roomCode)}" data-invite="${escapeHtml(invite.id)}" type="button">${t(state.lang, "joinInvite")}</button>
        <button class="ghost" data-action="dismiss-invite" data-invite="${escapeHtml(invite.id)}" type="button">${t(state.lang, "dismiss")}</button>
      </div>
    </div>
  `;
}

function profileCard(): string {
  return `
    <section class="panel profile-panel">
      <div class="panel-head">
        <h2>${t(state.lang, "profile")}</h2>
        <span>${AVATAR_EMOJI[myAvatar()]} ${escapeHtml(myName())}</span>
      </div>
      ${state.user ? `<p class="muted">${t(state.lang, "playerId")}: <b>${escapeHtml(state.user.playerId)}</b> · ${t(state.lang, "level")} ${state.user.level} · ${state.user.xp} ${t(state.lang, "xp")}</p>` : `<p class="muted">${t(state.lang, "guestNote")}</p>`}
      <label class="field">
        <span>${t(state.lang, "nickname")}</span>
        <input id="nickname" maxlength="16" value="${escapeHtml(state.user?.displayName ?? state.profile.name)}" placeholder="${t(state.lang, "namePlaceholder")}" />
      </label>
      <div class="avatar-grid">
        ${(["falcon", "lion", "cat", "robot", "star", "ghost", "palm", "rocket"] as AvatarId[])
          .map(
            (id) =>
              `<button type="button" class="avatar-pick ${myAvatar() === id ? "on" : ""}" data-avatar="${id}">${avatarSvg(id, 52)}</button>`,
          )
          .join("")}
      </div>
    </section>
  `;
}

function statsPanel(stats: StatsState): string {
  const source = state.user
    ? { wins: state.user.wins, losses: state.user.losses, draws: state.user.draws, bestStreak: state.user.bestStreak }
    : stats;
  const rows = GAME_IDS.map((id) => {
    const g = stats.byGame[id];
    return `<div class="stat-row"><span>${gameTitle(state.lang, id)}</span><b>${g.wins}-${g.losses}-${g.draws}</b></div>`;
  }).join("");
  return `
    <section class="panel">
      <div class="panel-head"><h2>${state.user ? t(state.lang, "stats") : t(state.lang, "localStats")}</h2></div>
      <div class="stat-pills">
        <div><b>${source.wins}</b><span>${t(state.lang, "wins")}</span></div>
        <div><b>${source.losses}</b><span>${t(state.lang, "losses")}</span></div>
        <div><b>${source.draws}</b><span>${t(state.lang, "draws")}</span></div>
        <div><b>${source.bestStreak}</b><span>${t(state.lang, "bestStreak")}</span></div>
      </div>
      ${stats.wins + stats.losses + stats.draws === 0 && !state.user ? `<p class="muted">${t(state.lang, "noStats")}</p>` : rows}
    </section>
  `;
}

function questsPanel(): string {
  const quests = state.quests.length
    ? state.quests
    : [
        { id: "win_2" as const, progress: 0, target: 2, completed: false, xpReward: 50 },
        { id: "play_2_games" as const, progress: 0, target: 2, completed: false, xpReward: 35 },
        { id: "play_3" as const, progress: 0, target: 3, completed: false, xpReward: 25 },
      ];
  return `
    <section class="panel">
      <h2>${t(state.lang, "quests")}</h2>
      ${
        state.user
          ? quests
              .map(
                (quest) =>
                  `<div class="quest-row"><span>${questLabel(state.lang, quest.id)}</span><b>${quest.progress}/${quest.target}${quest.completed ? " ✓" : ""}</b></div>`,
              )
              .join("")
          : `<p class="muted">${t(state.lang, "needAccount")}</p>`
      }
    </section>
  `;
}

function achievementsPanel(): string {
  const unlocked = new Set(state.user?.achievements ?? []);
  return `
    <section class="panel">
      <h2>${t(state.lang, "achievements")}</h2>
      <div class="badge-grid">
        ${ACHIEVEMENT_IDS.map(
          (id) =>
            `<div class="badge-card ${unlocked.has(id) ? "" : "off"}"><strong>${achievementLabel(state.lang, id)}</strong><div class="muted">${unlocked.has(id) ? t(state.lang, "unlockedBadge") : t(state.lang, "lockedBadge")}</div></div>`,
        ).join("")}
      </div>
    </section>
  `;
}

function homeView(): string {
  return `
    ${header()}
    <main class="page">
      ${inviteBanner()}
      <section class="hero">
        <p class="kicker">${t(state.lang, "heroKicker")}</p>
        <h1>${t(state.lang, "brand")}</h1>
        <p class="lede">${t(state.lang, "tagline")}</p>
        <div class="live-pills">
          <span>${t(state.lang, "liveNow")}</span>
          <span>${state.onlinePlayers} ${state.onlinePlayers === 1 ? t(state.lang, "onlinePlayerOne") : t(state.lang, "onlinePlayers")}</span>
          <span>${state.activeRooms} ${state.activeRooms === 1 ? t(state.lang, "activeRoomOne") : t(state.lang, "activeRooms")}</span>
        </div>
        <div class="auth-actions show-mobile" style="justify-content:center">
          <button class="chip" data-action="friends" type="button">${t(state.lang, "friends")}</button>
          <button class="chip" data-action="leaderboard" type="button">${t(state.lang, "leaderboard")}</button>
          <button class="chip" data-action="account" type="button">${t(state.lang, "account")}</button>
        </div>
      </section>
      <section class="game-grid">
        ${GAME_IDS.map(
          (id) => `
          <button class="game-card ${id}" data-game="${id}" type="button">
            <span class="game-icon">${id === "tictactoe" ? "♾️" : id === "connect4" ? "🟡" : id === "rps" ? "✊" : id === "memory" ? "🃏" : "⬛"}</span>
            <strong>${gameTitle(state.lang, id)}</strong>
            <small>${gameBlurb(state.lang, id)}</small>
          </button>`,
        ).join("")}
      </section>
      <div class="home-split">
        ${profileCard()}
        ${statsPanel(state.stats)}
      </div>
      <div class="triple" style="margin-top:12px">
        ${questsPanel()}
        ${achievementsPanel()}
        <section class="panel how">
          <h2>${t(state.lang, "howTitle")}</h2>
          <ol>
            <li>${t(state.lang, "how1")}</li>
            <li>${t(state.lang, "how2")}</li>
            <li>${t(state.lang, "how3")}</li>
          </ol>
        </section>
      </div>
    </main>
    ${footer()}
  `;
}

function modesView(): string {
  return `
    ${header()}
    <main class="page narrow">
      <button class="text-btn" data-action="home" type="button">← ${t(state.lang, "back")}</button>
      <h1>${gameTitle(state.lang, state.gameId)}</h1>
      <p class="lede">${gameBlurb(state.lang, state.gameId)}</p>
      ${
        state.gameId === "tictactoe"
          ? `<div class="mode-toggle">
              <button type="button" class="chip ${state.options.tttMode !== "classic" ? "on" : ""}" data-ttt="infinite">${t(state.lang, "infinite")}</button>
              <button type="button" class="chip ${state.options.tttMode === "classic" ? "on" : ""}" data-ttt="classic">${t(state.lang, "classic")}</button>
            </div>
            <p class="muted">${state.options.tttMode === "classic" ? t(state.lang, "classicHint") : t(state.lang, "infiniteHint")}</p>`
          : ""
      }
      <div class="mode-list">
        <button class="mode-card" data-mode="friend" type="button"><strong>${t(state.lang, "friend")}</strong><small>${t(state.lang, "friendHint")}</small></button>
        <button class="mode-card" data-mode="random" type="button"><strong>${t(state.lang, "random")}</strong><small>${t(state.lang, "randomHint")}</small></button>
        <button class="mode-card accent" data-mode="bot" type="button"><strong>${t(state.lang, "bot")}</strong><small>${t(state.lang, "botHint")}</small></button>
      </div>
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    </main>
    ${footer()}
  `;
}

function friendView(): string {
  return `
    ${header()}
    <main class="page narrow">
      <button class="text-btn" data-action="modes" type="button">← ${t(state.lang, "back")}</button>
      <h1>${t(state.lang, "friend")}</h1>
      <button class="primary wide" data-action="create" type="button">${t(state.lang, "createRoom")}</button>
      <div class="join-box">
        <label class="field">
          <span>${t(state.lang, "enterCode")}</span>
          <input id="join-code" maxlength="6" value="${escapeHtml(state.joinInput)}" placeholder="ABC234" />
        </label>
        <button class="primary" data-action="join" type="button">${t(state.lang, "join")}</button>
      </div>
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    </main>
    ${footer()}
  `;
}

function searchView(): string {
  return `
    ${header()}
    <main class="page narrow center">
      <div class="radar"><span></span><span></span><span></span></div>
      <h1>${t(state.lang, "searching")}</h1>
      <p class="muted">${gameTitle(state.lang, state.gameId)}</p>
      <button class="ghost" data-action="cancel-search" type="button">${t(state.lang, "cancelSearch")}</button>
    </main>
    ${footer()}
  `;
}

function authErrorText(code: string): string {
  if (code === "username_taken") return t(state.lang, "usernameTaken");
  if (code === "bad_credentials") return t(state.lang, "badCredentials");
  if (code === "bad_username") return t(state.lang, "badUsername");
  if (code === "bad_password") return t(state.lang, "badPassword");
  if (code === "rate_limited") return t(state.lang, "rateLimited");
  return t(state.lang, "errorGeneric");
}

function authView(): string {
  return `
    ${header()}
    <main class="page narrow">
      <button class="text-btn" data-action="home" type="button">← ${t(state.lang, "back")}</button>
      <h1>${state.authMode === "signup" ? t(state.lang, "signUp") : t(state.lang, "signIn")}</h1>
      <p class="lede">${t(state.lang, "authLead")}</p>
      <section class="panel">
        <label class="field"><span>${t(state.lang, "username")}</span><input id="auth-user" maxlength="16" value="${escapeHtml(state.authUser)}" /></label>
        ${state.authMode === "signup" ? `<label class="field"><span>${t(state.lang, "nickname")}</span><input id="auth-name" maxlength="16" value="${escapeHtml(state.authName)}" /></label>` : ""}
        <label class="field"><span>${t(state.lang, "password")}</span><input id="auth-pass" type="password" maxlength="72" value="${escapeHtml(state.authPass)}" /></label>
        <div class="auth-actions">
          <button class="primary" data-action="auth-submit" type="button">${state.authMode === "signup" ? t(state.lang, "signUp") : t(state.lang, "signIn")}</button>
          <button class="ghost" data-action="auth-toggle" type="button">${state.authMode === "signup" ? t(state.lang, "signIn") : t(state.lang, "signUp")}</button>
        </div>
        <p class="muted">${t(state.lang, "guestNote")}</p>
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
      </section>
    </main>
    ${footer()}
  `;
}

function accountView(): string {
  return `
    ${header()}
    <main class="page">
      <button class="text-btn" data-action="home" type="button">← ${t(state.lang, "back")}</button>
      <h1>${t(state.lang, "account")}</h1>
      ${state.user ? `<p class="lede">${t(state.lang, "playerId")}: <b>${escapeHtml(state.user.playerId)}</b> <button class="chip" data-action="copy-id" type="button">${t(state.lang, "copyId")}</button></p>` : `<p class="muted">${t(state.lang, "guestPlay")}</p>`}
      <div class="home-split">
        ${profileCard()}
        ${statsPanel(state.stats)}
      </div>
      <div class="home-split" style="margin-top:12px">
        ${questsPanel()}
        ${achievementsPanel()}
      </div>
      ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
    </main>
    ${footer()}
  `;
}

function friendsView(): string {
  if (!state.user) {
    return `
      ${header()}
      <main class="page narrow">
        <h1>${t(state.lang, "friends")}</h1>
        <p class="lede">${t(state.lang, "needAccount")}</p>
        <button class="primary" data-action="auth" type="button">${t(state.lang, "signIn")}</button>
      </main>
      ${footer()}
    `;
  }
  return `
    ${header()}
    <main class="page">
      <h1>${t(state.lang, "friends")}</h1>
      ${inviteBanner()}
      <section class="panel">
        <label class="field">
          <span>${t(state.lang, "searchFriends")}</span>
          <input id="friend-query" maxlength="24" value="${escapeHtml(state.searchQuery)}" />
        </label>
        <div class="auth-actions">
          <button class="primary" data-action="friend-search" type="button">${t(state.lang, "search")}</button>
          <button class="ghost" data-action="friend-add" type="button">${t(state.lang, "addFriend")}</button>
        </div>
        ${state.searchRows
          .map(
            (row) =>
              `<div class="friend-row"><div class="who">${avatarSvg(row.avatar, 36)}<div><strong>${escapeHtml(row.displayName)}</strong><div class="muted">${escapeHtml(row.playerId)}</div></div></div><button class="chip" data-action="friend-add-id" data-query="${escapeHtml(row.playerId)}" type="button">${t(state.lang, "addFriend")}</button></div>`,
          )
          .join("")}
      </section>
      <div class="home-split" style="margin-top:12px">
        <section class="panel">
          <h2>${t(state.lang, "incoming")}</h2>
          ${
            state.incoming.length
              ? state.incoming
                  .map(
                    (row) =>
                      `<div class="friend-row"><div class="who">${avatarSvg(row.avatar, 36)}<div><strong>${escapeHtml(row.displayName)}</strong><div class="muted">${escapeHtml(row.playerId)}</div></div></div><div class="auth-actions"><button class="chip" data-action="friend-accept" data-id="${escapeHtml(row.id)}" type="button">${t(state.lang, "accept")}</button><button class="chip" data-action="friend-decline" data-id="${escapeHtml(row.id)}" type="button">${t(state.lang, "decline")}</button></div></div>`,
                  )
                  .join("")
              : `<p class="muted">${t(state.lang, "noRequests")}</p>`
          }
        </section>
        <section class="panel">
          <h2>${t(state.lang, "outgoing")}</h2>
          ${
            state.outgoing.length
              ? state.outgoing
                  .map((row) => `<div class="friend-row"><div class="who">${avatarSvg(row.avatar, 36)}<div><strong>${escapeHtml(row.displayName)}</strong><div class="muted">${escapeHtml(row.playerId)}</div></div></div></div>`)
                  .join("")
              : `<p class="muted">${t(state.lang, "noRequests")}</p>`
          }
        </section>
      </div>
      <section class="panel" style="margin-top:12px">
        <h2>${t(state.lang, "friends")}</h2>
        ${
          state.friends.length
            ? state.friends
                .map(
                  (row) =>
                    `<div class="friend-row"><div class="who"><span class="dot ${row.online ? "on" : ""}"></span>${avatarSvg(row.avatar, 36)}<div><strong>${escapeHtml(row.displayName)}</strong><div class="muted">${escapeHtml(row.playerId)} · ${row.online ? t(state.lang, "online") : t(state.lang, "offline")}</div></div></div><div class="auth-actions"><button class="primary" data-action="friend-invite" data-id="${escapeHtml(row.userId)}" type="button">${t(state.lang, "invitePlay")}</button><button class="chip" data-action="friend-remove" data-id="${escapeHtml(row.friendshipId)}" type="button">${t(state.lang, "remove")}</button></div></div>`,
                )
                .join("")
            : `<p class="muted">${t(state.lang, "noFriends")}</p>`
        }
      </section>
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
      ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
    </main>
    ${footer()}
  `;
}

function leaderboardView(): string {
  return `
    ${header()}
    <main class="page">
      <h1>${t(state.lang, "leaderboard")}</h1>
      <div class="mode-toggle">
        <button class="chip ${state.boardSort === "xp" ? "on" : ""}" data-sort="xp" type="button">${t(state.lang, "sortXp")}</button>
        <button class="chip ${state.boardSort === "wins" ? "on" : ""}" data-sort="wins" type="button">${t(state.lang, "sortWins")}</button>
        <button class="chip ${state.boardSort === "streak" ? "on" : ""}" data-sort="streak" type="button">${t(state.lang, "sortStreak")}</button>
      </div>
      <section class="panel">
        ${
          state.board.length
            ? state.board
                .map(
                  (row) =>
                    `<div class="board-row"><div class="who"><b>#${row.rank}</b>${avatarSvg(row.avatar, 36)}<div><strong>${escapeHtml(row.displayName)}</strong><div class="muted">${escapeHtml(row.playerId)} · ${t(state.lang, "level")} ${row.level}</div></div></div><b>${row.xp} ${t(state.lang, "xp")} · ${row.wins} ${t(state.lang, "wins")}</b></div>`,
                )
                .join("")
            : `<p class="muted">${t(state.lang, "emptyBoard")}</p>`
        }
      </section>
    </main>
    ${footer()}
  `;
}

function paymentButtons(): string {
  const p = state.payments;
  const buttons = [
    p.stripe ? `<a class="primary" href="${escapeHtml(p.stripe)}" target="_blank" rel="noopener noreferrer">${t(state.lang, "payStripe")}</a>` : "",
    p.paypal ? `<a class="primary" href="${escapeHtml(p.paypal)}" target="_blank" rel="noopener noreferrer">${t(state.lang, "payPaypal")}</a>` : "",
    p.moyasar ? `<a class="primary" href="${escapeHtml(p.moyasar)}" target="_blank" rel="noopener noreferrer">${t(state.lang, "payMoyasar")}</a>` : "",
    p.buyMeACoffee ? `<a class="primary" href="${escapeHtml(p.buyMeACoffee)}" target="_blank" rel="noopener noreferrer">${t(state.lang, "payCoffee")}</a>` : "",
  ].filter(Boolean);
  if (p.stcPay) buttons.push(`<span class="chip">${t(state.lang, "payStc")}: ${escapeHtml(p.stcPay)}</span>`);
  if (!buttons.length) {
    return `
      <div class="notice-card">
        <p>${t(state.lang, "paymentsSoon")}</p>
        ${followLink()}
      </div>
    `;
  }
  return `<div class="pay-row">${buttons.join("")}</div><p class="muted">${t(state.lang, "donateHint")}</p>`;
}

function supportView(): string {
  const tiers = [
    ["donate5", "tierHint5"],
    ["donate15", "tierHint15"],
    ["donate50", "tierHint50"],
    ["donate100", "tierHint100"],
  ] as const;
  return `
    ${header()}
    <main class="page">
      <h1>${t(state.lang, "supportTitle")}</h1>
      <p class="lede">${t(state.lang, "supportLead")}</p>
      <section class="panel">
        <div class="dev-brand dev-hero">
          <img src="/developer.jpg" alt="${escapeHtml(state.lang === "ar" ? "ابو قحط" : "Abu Qaht")}" width="92" height="92" />
          <div>
            <strong>${state.lang === "ar" ? "ابو قحط" : "Abu Qaht"}</strong>
            <div class="muted">${t(state.lang, "createdBy")}</div>
          </div>
        </div>
      </section>
      <div class="tier-grid" style="margin-top:12px">
        ${tiers
          .map(
            ([amount, hint]) =>
              `<article class="tier-card"><div><strong>${t(state.lang, amount)}</strong><div class="muted">${t(state.lang, hint)}</div></div></article>`,
          )
          .join("")}
        <article class="tier-card"><div><strong>${t(state.lang, "customAmount")}</strong><div class="muted">${t(state.lang, "donateHint")}</div></div></article>
      </div>
      <section class="panel" style="margin-top:12px">
        ${paymentButtons()}
      </section>
    </main>
    ${footer()}
  `;
}

function playerChip(name: string, avatar: AvatarId, score: string, active: boolean, connected = true): string {
  return `
    <div class="player-chip ${active ? "active" : ""}">
      ${avatarSvg(avatar, 48)}
      <div>
        <strong>${escapeHtml(name)}</strong>
        <small>${connected ? score : t(state.lang, "offline")}</small>
      </div>
    </div>
  `;
}

function playView(): string {
  const snap = state.snapshot;
  const winner = currentWinner();
  const you = state.mode === "bot" ? 0 : state.you;
  const opp = you === 0 ? 1 : 0;
  const youName = myName();
  const oppName = state.mode === "bot" ? t(state.lang, "botName") : (snap?.players[opp]?.name ?? t(state.lang, "opponent"));
  const youAvatar = myAvatar();
  const oppAvatar = state.mode === "bot" ? "robot" : (snap?.players[opp]?.avatar ?? "lion");
  const series = state.mode === "bot" ? "" : `${t(state.lang, "series")} ${snap?.series[you] ?? 0} - ${snap?.series[opp] ?? 0}`;
  const waiting = state.mode !== "bot" && snap?.status === "waiting";
  const finished = winner !== null || snap?.status === "finished" || snap?.status === "abandoned";
  let status = "";
  if (state.netStatus === "reconnecting") status = t(state.lang, "reconnecting");
  else if (waiting) status = t(state.lang, "waitingFriend");
  else if (snap?.status === "abandoned") status = t(state.lang, "opponentLeft");
  else if (finished) status = winner === you ? t(state.lang, "win") : winner === "draw" ? t(state.lang, "draw") : t(state.lang, "lose");
  else if (state.botThinking) status = t(state.lang, "thinking");
  else status = canAct() ? t(state.lang, "yourTurn") : t(state.lang, "theirTurn");

  const invite = state.roomCode
    ? `<div class="invite-bar">
        <div><small>${t(state.lang, "roomCode")}</small><b>${state.roomCode}</b></div>
        <button class="chip" data-action="copy" type="button">${t(state.lang, "copyLink")}</button>
      </div>`
    : "";

  return `
    ${header()}
    <main class="page play-shell">
      <div class="play-top">
        <button class="text-btn" data-action="leave" type="button">← ${t(state.lang, "leave")}</button>
        <strong>${gameTitle(state.lang, state.gameId)}</strong>
        <span class="muted">${series}</span>
      </div>
      ${invite}
      <div class="versus">
        ${playerChip(youName, youAvatar, t(state.lang, "you"), canAct(), true)}
        <div class="status-pill">${status}</div>
        ${playerChip(oppName, oppAvatar, t(state.lang, "opponent"), !canAct() && !finished && !waiting, snap?.players[opp]?.connected ?? true)}
      </div>
      <div id="board-slot" class="board-slot"></div>
      ${
        finished
          ? `<div class="end-actions">
              ${state.mode === "bot" ? `<button class="primary" data-action="again" type="button">${t(state.lang, "playAgainBot")}</button>` : `<button class="primary" data-action="rematch" type="button">${t(state.lang, "rematch")}</button>`}
              ${winner === you ? `<button class="ghost" data-action="share-win" type="button">${t(state.lang, "shareWin")}</button>` : ""}
            </div>
            ${snap?.rematch[opp] ? `<p class="muted">${t(state.lang, "rematchAsked")}</p>` : ""}
            ${snap?.rematch[you] && !snap?.rematch[opp] ? `<p class="muted">${t(state.lang, "rematchWait")}</p>` : ""}`
          : ""
      }
      <div class="react-bar">
        <span>${t(state.lang, "reactions")}</span>
        <div class="react-row">
          ${REACTIONS.map((emoji) => `<button type="button" class="react-btn" data-emoji="${emoji}">${emoji}</button>`).join("")}
        </div>
        <div class="react-row presets">
          ${PRESETS.map((id) => `<button type="button" class="preset-btn" data-preset="${id}">${presetLabel(state.lang, id)}</button>`).join("")}
        </div>
      </div>
      ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    </main>
    ${footer()}
  `;
}

function afterRenderEffects(): void {
  if (state.screen !== "play") return;
  const winner = currentWinner();
  if (winner === null) return;
  const key = matchKey();
  const you = state.mode === "bot" ? 0 : state.you;
  if (state.recordedKey !== key) {
    state.recordedKey = key;
    state.stats = recordMatch(state.gameId, winner, you, state.mode);
    if (state.user && state.mode === "bot") {
      const result = winner === "draw" || winner === null ? "draw" : winner === you ? "win" : "loss";
      void recordBotProgress(state.gameId, result)
        .then((data) => {
          state.user = data.user;
          state.quests = data.quests;
        })
        .catch(() => undefined);
    } else if (state.user) {
      void refreshMe();
    }
  }
  if (state.celebratedKey !== key) {
    state.celebratedKey = key;
    if (winner === you) {
      audio.play("win");
      const host = document.querySelector<HTMLElement>(".play-shell");
      if (host) burstConfetti(host);
    } else if (winner === "draw") audio.play("draw");
    else audio.play("lose");
  }
}

function render(): void {
  applyDir();
  if (state.screen === "home") app.innerHTML = homeView();
  else if (state.screen === "modes") app.innerHTML = modesView();
  else if (state.screen === "friend") app.innerHTML = friendView();
  else if (state.screen === "search") app.innerHTML = searchView();
  else if (state.screen === "auth") app.innerHTML = authView();
  else if (state.screen === "account") app.innerHTML = accountView();
  else if (state.screen === "friends") app.innerHTML = friendsView();
  else if (state.screen === "leaderboard") app.innerHTML = leaderboardView();
  else if (state.screen === "support") app.innerHTML = supportView();
  else app.innerHTML = playView();
  bind();
  if (state.screen === "play") mountBoard();
  afterRenderEffects();
}

function mountBoard(): void {
  const slot = document.querySelector<HTMLElement>("#board-slot");
  const game = currentGame();
  if (!slot) return;
  if (!game) {
    slot.innerHTML = `<div class="waiting-card">${t(state.lang, "waitingFriend")}</div>`;
    return;
  }
  const board = renderGameBoard(state.gameId, game, state.mode === "bot" ? 0 : state.you, state.lang, canAct(), {
    onMove: (move) => {
      audio.unlock();
      if (state.mode === "bot") {
        if (!state.localGame) return;
        const result = applyGameMove(state.gameId, state.localGame, 0, move, Date.now());
        if (!result.ok) {
          audio.play("tap");
          return;
        }
        state.localGame = result.state;
        settleLocal();
        audio.play(state.gameId === "connect4" ? "drop" : state.gameId === "memory" ? "flip" : "place");
        render();
        scheduleLocalAlarm();
        scheduleBot();
      } else {
        roomSocket?.sendMove(move);
      }
    },
  });
  slot.replaceChildren(board);
}

async function refreshMe(): Promise<void> {
  try {
    const me = await fetchMe();
    state.user = me.user;
    state.quests = me.quests ?? [];
    state.invites = me.invites ?? [];
    state.friends = me.friends ?? [];
    state.incoming = me.incoming ?? [];
    state.outgoing = me.outgoing ?? [];
    if (me.user) {
      state.profile = saveProfile({ name: me.user.displayName, avatar: me.user.avatar });
    }
  } catch {
    state.user = null;
  }
}

async function refreshPresence(): Promise<void> {
  try {
    const stats = await heartbeat(guestId());
    state.onlinePlayers = stats.onlinePlayers;
    state.activeRooms = stats.activeRooms;
    if (state.screen === "home") render();
  } catch {
    // ignore
  }
}

function bind(): void {
  app.querySelectorAll<HTMLElement>("[data-action]").forEach((el) => {
    el.addEventListener("click", () => {
      audio.unlock();
      audio.play("tap");
      const action = el.dataset.action;
      if (action === "home") {
        leaveSession();
        history.replaceState({}, "", "/");
        go("home");
      }
      if (action === "modes") go("modes");
      if (action === "lang") {
        state.lang = state.lang === "ar" ? "en" : "ar";
        render();
      }
      if (action === "sfx") {
        audio.toggleSfx();
        render();
      }
      if (action === "music") {
        audio.toggleMusic();
        render();
      }
      if (action === "support") go("support");
      if (action === "auth") go("auth");
      if (action === "account") go("account");
      if (action === "leaderboard") {
        void fetchLeaderboard(state.boardSort).then((data) => {
          state.board = data.rows;
          go("leaderboard");
        });
      }
      if (action === "friends") {
        void refreshMe().then(() => go("friends"));
      }
      if (action === "signout") {
        void signout().then(() => {
          state.user = null;
          state.quests = [];
          state.friends = [];
          state.invites = [];
          go("home");
        });
      }
      if (action === "copy-id" && state.user) {
        void navigator.clipboard.writeText(state.user.playerId).then(() => {
          state.notice = t(state.lang, "copiedId");
          render();
        });
      }
      if (action === "auth-toggle") {
        state.authMode = state.authMode === "signin" ? "signup" : "signin";
        render();
      }
      if (action === "auth-submit") {
        const username = document.querySelector<HTMLInputElement>("#auth-user")?.value ?? "";
        const password = document.querySelector<HTMLInputElement>("#auth-pass")?.value ?? "";
        const display = document.querySelector<HTMLInputElement>("#auth-name")?.value ?? username;
        state.authUser = username;
        state.authPass = password;
        state.authName = display;
        const run = state.authMode === "signup" ? signup(username, password, display) : signin(username, password);
        void run
          .then(async () => {
            state.authPass = "";
            await refreshMe();
            go("account");
          })
          .catch((error: Error & { code?: string }) => {
            state.error = authErrorText(error.code || "");
            render();
          });
      }
      if (action === "friend-search" || action === "friend-add") {
        const query = document.querySelector<HTMLInputElement>("#friend-query")?.value ?? "";
        state.searchQuery = query;
        if (action === "friend-search") {
          void searchPlayers(query)
            .then((data) => {
              state.searchRows = data.rows;
              render();
            })
            .catch(() => {
              state.error = t(state.lang, "errorGeneric");
              render();
            });
        } else {
          void requestFriend(query)
            .then(() => refreshMe())
            .then(() => {
              state.notice = t(state.lang, "addFriend");
              render();
            })
            .catch(() => {
              state.error = t(state.lang, "errorGeneric");
              render();
            });
        }
      }
      if (action === "friend-add-id") {
        void requestFriend(el.dataset.query ?? "")
          .then(() => refreshMe())
          .then(() => render());
      }
      if (action === "friend-accept") {
        void acceptFriend(el.dataset.id ?? "")
          .then(() => refreshMe())
          .then(() => render());
      }
      if (action === "friend-decline") {
        void declineFriend(el.dataset.id ?? "")
          .then(() => refreshMe())
          .then(() => render());
      }
      if (action === "friend-remove") {
        void removeFriend(el.dataset.id ?? "")
          .then(() => refreshMe())
          .then(() => render());
      }
      if (action === "friend-invite") {
        void inviteFriend(el.dataset.id ?? "", state.gameId, state.options)
          .then((created) => {
            state.notice = `${t(state.lang, "invitePlay")} · ${created.code}`;
            state.roomCode = created.code;
            state.mode = "friend";
            history.replaceState({}, "", `/?room=${created.code}`);
            connectRoom(created.code);
            state.screen = "play";
            render();
          })
          .catch(() => {
            state.error = t(state.lang, "errorGeneric");
            render();
          });
      }
      if (action === "join-invite") {
        const code = el.dataset.code ?? "";
        const inviteId = el.dataset.invite ?? "";
        void dismissInvite(inviteId).finally(() => {
          void joinByCode(code);
        });
      }
      if (action === "dismiss-invite") {
        void dismissInvite(el.dataset.invite ?? "")
          .then(() => refreshMe())
          .then(() => render());
      }
      if (action === "create") void createFriendRoom();
      if (action === "join") {
        const input = document.querySelector<HTMLInputElement>("#join-code");
        state.joinInput = input?.value ?? "";
        void joinByCode(state.joinInput);
      }
      if (action === "cancel-search") {
        matchSocket?.cancel();
        matchSocket = null;
        go("modes");
      }
      if (action === "leave") {
        leaveSession();
        history.replaceState({}, "", "/");
        go("home");
      }
      if (action === "again") startBotGame();
      if (action === "rematch") roomSocket?.rematch();
      if (action === "copy") {
        const link = `${location.origin}/?room=${state.roomCode}`;
        void navigator.clipboard.writeText(link).then(() => {
          state.notice = t(state.lang, "copied");
          render();
        });
      }
      if (action === "share-win") {
        const text = `${myName()} ${t(state.lang, "win")} · ${gameTitle(state.lang, state.gameId)} · ${location.origin}`;
        void navigator.clipboard.writeText(text).then(() => {
          state.notice = t(state.lang, "copiedWin");
          render();
        });
      }
    });
  });

  app.querySelectorAll<HTMLElement>("[data-game]").forEach((el) => {
    el.addEventListener("click", () => {
      audio.unlock();
      audio.play("tap");
      state.gameId = el.dataset.game as GameId;
      state.options = { tttMode: "infinite" };
      go("modes");
    });
  });

  app.querySelectorAll<HTMLElement>("[data-mode]").forEach((el) => {
    el.addEventListener("click", () => {
      audio.unlock();
      audio.play("tap");
      const mode = el.dataset.mode as Mode;
      if (mode === "bot") startBotGame();
      if (mode === "friend") go("friend");
      if (mode === "random") startSearch();
    });
  });

  app.querySelectorAll<HTMLElement>("[data-ttt]").forEach((el) => {
    el.addEventListener("click", () => {
      state.options = { tttMode: el.dataset.ttt as TttMode };
      render();
    });
  });

  app.querySelectorAll<HTMLElement>("[data-sort]").forEach((el) => {
    el.addEventListener("click", () => {
      state.boardSort = (el.dataset.sort as "xp" | "wins" | "streak") ?? "xp";
      void fetchLeaderboard(state.boardSort).then((data) => {
        state.board = data.rows;
        render();
      });
    });
  });

  app.querySelectorAll<HTMLElement>("[data-avatar]").forEach((el) => {
    el.addEventListener("click", () => {
      const input = document.querySelector<HTMLInputElement>("#nickname");
      const avatar = el.dataset.avatar as AvatarId;
      const name = input?.value ?? state.profile.name;
      state.profile = saveProfile({ name, avatar });
      if (state.user) {
        void saveAccountProfile(name, avatar).then((data) => {
          state.user = data.user;
          render();
        });
      } else {
        render();
      }
    });
  });

  const nickname = document.querySelector<HTMLInputElement>("#nickname");
  nickname?.addEventListener("change", () => {
    state.profile = saveProfile({ name: nickname.value, avatar: myAvatar() });
    if (state.user) {
      void saveAccountProfile(nickname.value, myAvatar()).then((data) => {
        state.user = data.user;
        render();
      });
    } else {
      render();
    }
  });

  app.querySelectorAll<HTMLElement>("[data-emoji]").forEach((el) => {
    el.addEventListener("click", () => {
      const emoji = el.dataset.emoji!;
      audio.play("react");
      const host = document.querySelector<HTMLElement>(".play-shell") ?? app;
      burstEmoji(host, emoji, true);
      if (state.mode !== "bot") roomSocket?.react(emoji);
    });
  });

  app.querySelectorAll<HTMLElement>("[data-preset]").forEach((el) => {
    el.addEventListener("click", () => {
      const preset = el.dataset.preset!;
      audio.play("react");
      const host = document.querySelector<HTMLElement>(".play-shell") ?? app;
      burstPhrase(host, presetLabel(state.lang, preset), true);
      if (state.mode !== "bot") roomSocket?.react(undefined, preset);
    });
  });
}

function boot(): void {
  applyDir();
  const params = new URLSearchParams(location.search);
  const room = params.get("room");
  render();
  void refreshMe().then(() => render());
  void fetchConfig()
    .then((data) => {
      state.payments = data.payments;
      if (state.screen === "support") render();
    })
    .catch(() => undefined);
  void refreshPresence();
  if (room) void joinByCode(room);
  if (clockTimer) window.clearInterval(clockTimer);
  clockTimer = window.setInterval(() => {
    if (state.screen === "play" && state.gameId === "rps" && currentWinner() === null) {
      const status = document.querySelector(".status-pill");
      const game = currentGame() as { deadline?: number | null } | null;
      if (status && game?.deadline) {
        const left = Math.max(0, Math.ceil((game.deadline - Date.now()) / 1000));
        status.textContent = `${canAct() ? t(state.lang, "yourTurn") : t(state.lang, "theirTurn")} · ${left}`;
      }
    }
  }, 250);
  if (presenceTimer) window.clearInterval(presenceTimer);
  presenceTimer = window.setInterval(() => {
    void refreshPresence();
    if (state.user) void refreshMe().then(() => {
      if (state.screen === "friends" || state.screen === "home") render();
    });
  }, 20000);
  document.addEventListener("pointerdown", () => audio.unlock(), { once: true });
}

boot();
