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
import { ArcadeAudio } from "./audio";
import { avatarSvg } from "./avatar-art";
import { renderGameBoard } from "./boards";
import { burstConfetti, burstEmoji, burstPhrase } from "./fx";
import { gameBlurb, gameTitle, presetLabel, t, type Lang } from "./i18n";
import { createRoom, lookupRoom, makeToken, MatchSocket, RoomSocket, roomToken } from "./net";
import { displayName, loadProfile, saveProfile } from "./profile";
import { loadStats, recordMatch, streakBadge, type StatsState } from "./stats";

type Mode = "bot" | "friend" | "random";
type Screen = "home" | "modes" | "friend" | "search" | "play";

const audio = new ArcadeAudio();
const app = document.querySelector<HTMLDivElement>("#app")!;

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
};

let roomSocket: RoomSocket | null = null;
let matchSocket: MatchSocket | null = null;
let botTimer: number | null = null;
let alarmTimer: number | null = null;
let clockTimer: number | null = null;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function applyDir(): void {
  document.documentElement.lang = state.lang;
  document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
  localStorage.setItem("saha:lang", state.lang);
}

function myName(): string {
  return displayName(state.profile, state.lang === "ar" ? "أنت" : "You");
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
  roomSocket = new RoomSocket(code, token, myName(), state.profile.avatar, {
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
  matchSocket = new MatchSocket(state.gameId, state.options, token, myName(), state.profile.avatar, {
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
        <button class="icon-btn" data-action="profile" type="button" title="${t(state.lang, "profile")}">${avatarSvg(state.profile.avatar, 36)}</button>
        <button class="chip" data-action="lang" type="button">${t(state.lang, "language")}</button>
        <button class="icon-btn" data-action="mute" type="button" aria-label="${audio.muted ? t(state.lang, "unmute") : t(state.lang, "mute")}">${audio.muted ? "🔇" : "🔊"}</button>
      </div>
    </header>
  `;
}

function profileCard(): string {
  return `
    <section class="panel profile-panel">
      <div class="panel-head">
        <h2>${t(state.lang, "profile")}</h2>
        <span>${AVATAR_EMOJI[state.profile.avatar]} ${escapeHtml(myName())}</span>
      </div>
      <label class="field">
        <span>${t(state.lang, "nickname")}</span>
        <input id="nickname" maxlength="16" value="${escapeHtml(state.profile.name)}" placeholder="${t(state.lang, "namePlaceholder")}" />
      </label>
      <div class="avatar-grid">
        ${(["falcon", "lion", "cat", "robot", "star", "ghost", "palm", "rocket"] as AvatarId[])
          .map(
            (id) =>
              `<button type="button" class="avatar-pick ${state.profile.avatar === id ? "on" : ""}" data-avatar="${id}">${avatarSvg(id, 52)}</button>`,
          )
          .join("")}
      </div>
    </section>
  `;
}

function statsPanel(stats: StatsState): string {
  const rows = GAME_IDS.map((id) => {
    const g = stats.byGame[id];
    return `<div class="stat-row"><span>${gameTitle(state.lang, id)}</span><b>${g.wins}-${g.losses}-${g.draws}</b></div>`;
  }).join("");
  const recent = stats.recent
    .slice(0, 5)
    .map(
      (item) =>
        `<li>${gameTitle(state.lang, item.gameId)} · ${item.result === "win" ? t(state.lang, "win") : item.result === "loss" ? t(state.lang, "lose") : t(state.lang, "draw")}</li>`,
    )
    .join("");
  return `
    <section class="panel">
      <div class="panel-head"><h2>${t(state.lang, "stats")}</h2></div>
      <div class="stat-pills">
        <div><b>${stats.wins}</b><span>${t(state.lang, "wins")}</span></div>
        <div><b>${stats.losses}</b><span>${t(state.lang, "losses")}</span></div>
        <div><b>${stats.draws}</b><span>${t(state.lang, "draws")}</span></div>
        <div><b>${stats.bestStreak}</b><span>${t(state.lang, "bestStreak")}</span></div>
      </div>
      <h3>${t(state.lang, "leaderboard")}</h3>
      ${stats.wins + stats.losses + stats.draws === 0 ? `<p class="muted">${t(state.lang, "noStats")}</p>` : rows}
      ${recent ? `<h3>${t(state.lang, "recent")}</h3><ul class="recent">${recent}</ul>` : ""}
    </section>
  `;
}

function homeView(): string {
  return `
    ${header()}
    <main class="page">
      <section class="hero">
        <p class="kicker">${t(state.lang, "heroKicker")}</p>
        <h1>${t(state.lang, "brand")}</h1>
        <p class="lede">${t(state.lang, "tagline")}</p>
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
      <section class="panel how">
        <h2>${t(state.lang, "howTitle")}</h2>
        <ol>
          <li>${t(state.lang, "how1")}</li>
          <li>${t(state.lang, "how2")}</li>
          <li>${t(state.lang, "how3")}</li>
        </ol>
      </section>
      <p class="footer">${t(state.lang, "footer")}</p>
    </main>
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
  const youAvatar = state.profile.avatar;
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
      if (action === "mute") {
        audio.toggle();
        render();
      }
      if (action === "profile") {
        document.querySelector("#nickname")?.scrollIntoView({ behavior: "smooth", block: "center" });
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

  app.querySelectorAll<HTMLElement>("[data-avatar]").forEach((el) => {
    el.addEventListener("click", () => {
      const input = document.querySelector<HTMLInputElement>("#nickname");
      state.profile = saveProfile({ name: input?.value ?? state.profile.name, avatar: el.dataset.avatar as AvatarId });
      render();
    });
  });

  const nickname = document.querySelector<HTMLInputElement>("#nickname");
  nickname?.addEventListener("change", () => {
    state.profile = saveProfile({ name: nickname.value, avatar: state.profile.avatar });
    render();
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
  document.addEventListener("pointerdown", () => audio.unlock(), { once: true });
}

boot();
