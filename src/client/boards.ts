import { C4_COLS, C4_ROWS, type C4State } from "../shared/games/connect4";
import { DOTS_BOXES, DOTS_DOTS, type DotsMove, type DotsState } from "../shared/games/dots";
import type { MemoryView } from "../shared/games/memory";
import type { RpsView } from "../shared/games/rps";
import type { RpsPick } from "../shared/types";
import { fadingCell, type TttState } from "../shared/games/tictactoe";
import type { GameId, Seat } from "../shared/types";
import { t, type Lang } from "./i18n";

export interface BoardHandlers {
  onMove: (move: unknown) => void;
}

function mark(seat: Seat | null): string {
  if (seat === 0) return "X";
  if (seat === 1) return "O";
  return "";
}

export function renderTtt(state: TttState, you: Seat, canAct: boolean, handlers: BoardHandlers): HTMLElement {
  const board = document.createElement("div");
  board.className = "ttt-board";
  const fade0 = fadingCell(state, 0);
  const fade1 = fadingCell(state, 1);
  state.board.forEach((cell, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ttt-cell";
    if (cell === 0) btn.classList.add("p0");
    if (cell === 1) btn.classList.add("p1");
    if (state.winLine?.includes(index)) btn.classList.add("win");
    if (index === fade0 || index === fade1) btn.classList.add("fading");
    btn.textContent = mark(cell);
    btn.disabled = !canAct || cell !== null || state.winner !== null;
    btn.addEventListener("click", () => handlers.onMove({ cell: index }));
    board.appendChild(btn);
  });
  void you;
  return board;
}

export function renderConnect4(state: C4State, canAct: boolean, handlers: BoardHandlers): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "c4-wrap";
  const cols = document.createElement("div");
  cols.className = "c4-cols";
  for (let col = 0; col < C4_COLS; col++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "c4-colbtn";
    btn.textContent = "↓";
    btn.setAttribute("aria-label", `column ${col + 1}`);
    btn.disabled = !canAct || state.winner !== null || state.board[(C4_ROWS - 1) * C4_COLS + col] !== null;
    btn.addEventListener("click", () => handlers.onMove({ col }));
    cols.appendChild(btn);
  }
  const board = document.createElement("div");
  board.className = "c4-board";
  for (let row = C4_ROWS - 1; row >= 0; row--) {
    for (let col = 0; col < C4_COLS; col++) {
      const index = row * C4_COLS + col;
      const cell = document.createElement("div");
      cell.className = "c4-cell";
      const value = state.board[index];
      if (value === 0 || value === 1) {
        const disc = document.createElement("span");
        disc.className = `c4-disc p${value}`;
        if (state.lastDrop && state.lastDrop.col === col && state.lastDrop.row === row) disc.classList.add("drop");
        if (state.winLine?.includes(index)) disc.classList.add("win");
        cell.appendChild(disc);
      }
      board.appendChild(cell);
    }
  }
  wrap.append(cols, board);
  return wrap;
}

const RPS_EMOJI: Record<RpsPick, string> = { rock: "✊", paper: "✋", scissors: "✌️" };

export function renderRps(state: RpsView, you: Seat, lang: Lang, canAct: boolean, handlers: BoardHandlers): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "rps-wrap";
  const stage = document.createElement("div");
  stage.className = "rps-stage";
  const mine = state.picks[you];
  const theirs = state.picks[you === 0 ? 1 : 0];
  const show = state.phase !== "picking";
  stage.innerHTML = `
    <div class="rps-hand ${show ? "reveal" : ""}">${show && theirs ? RPS_EMOJI[theirs] : state.locked[you === 0 ? 1 : 0] ? "❔" : "…"}</div>
    <div class="rps-vs">${state.phase === "reveal" ? t(lang, "reveal") : t(lang, "vs")}</div>
    <div class="rps-hand mine ${show ? "reveal" : ""}">${mine ? RPS_EMOJI[mine] : "…"}</div>
  `;
  const picks = document.createElement("div");
  picks.className = "rps-picks";
  (["rock", "paper", "scissors"] as RpsPick[]).forEach((pick) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rps-pick";
    if (mine === pick) btn.classList.add("chosen");
    btn.disabled = !canAct || state.phase !== "picking" || mine !== null;
    btn.innerHTML = `<span>${RPS_EMOJI[pick]}</span><small>${t(lang, pick)}</small>`;
    btn.addEventListener("click", () => handlers.onMove({ pick }));
    picks.appendChild(btn);
  });
  const meta = document.createElement("div");
  meta.className = "rps-meta";
  meta.textContent = `${t(lang, "round")} ${state.round} · ${state.scores[you]} - ${state.scores[you === 0 ? 1 : 0]} · ${t(lang, "firstTo")}`;
  wrap.append(stage, picks, meta);
  return wrap;
}

export function renderMemory(state: MemoryView, canAct: boolean, handlers: BoardHandlers): HTMLElement {
  const board = document.createElement("div");
  board.className = "memory-board";
  state.cards.forEach((card, index) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "memory-card";
    if (card.faceUp) btn.classList.add("up");
    if (card.matchedBy !== null) btn.classList.add(`matched p${card.matchedBy}`);
    btn.disabled = !canAct || card.faceUp || card.matchedBy !== null || state.lockUntil !== null;
    btn.innerHTML = `<span class="memory-face back">✦</span><span class="memory-face front">${card.symbol ?? ""}</span>`;
    btn.addEventListener("click", () => handlers.onMove({ index }));
    board.appendChild(btn);
  });
  return board;
}

export function renderDots(state: DotsState, canAct: boolean, handlers: BoardHandlers): HTMLElement {
  const board = document.createElement("div");
  board.className = "dots-board";
  board.style.setProperty("--dots", String(DOTS_DOTS));
  for (let r = 0; r < DOTS_DOTS; r++) {
    for (let c = 0; c < DOTS_DOTS; c++) {
      const dot = document.createElement("span");
      dot.className = "dots-dot";
      dot.style.gridColumn = String(c * 2 + 1);
      dot.style.gridRow = String(r * 2 + 1);
      board.appendChild(dot);
      if (c < DOTS_BOXES) {
        const line = document.createElement("button");
        line.type = "button";
        line.className = "dots-line h";
        if (state.h[r]![c]) line.classList.add("on");
        if (state.lastMove?.kind === "h" && state.lastMove.r === r && state.lastMove.c === c) line.classList.add("fresh");
        line.style.gridColumn = String(c * 2 + 2);
        line.style.gridRow = String(r * 2 + 1);
        line.disabled = !canAct || state.h[r]![c] || state.winner !== null;
        line.addEventListener("click", () => handlers.onMove({ kind: "h", r, c } satisfies DotsMove));
        board.appendChild(line);
      }
      if (r < DOTS_BOXES) {
        const line = document.createElement("button");
        line.type = "button";
        line.className = "dots-line v";
        if (state.v[r]![c]) line.classList.add("on");
        if (state.lastMove?.kind === "v" && state.lastMove.r === r && state.lastMove.c === c) line.classList.add("fresh");
        line.style.gridColumn = String(c * 2 + 1);
        line.style.gridRow = String(r * 2 + 2);
        line.disabled = !canAct || state.v[r]![c] || state.winner !== null;
        line.addEventListener("click", () => handlers.onMove({ kind: "v", r, c } satisfies DotsMove));
        board.appendChild(line);
      }
      if (r < DOTS_BOXES && c < DOTS_BOXES) {
        const box = document.createElement("div");
        box.className = "dots-box";
        const owner = state.boxes[r]![c];
        if (owner === 0 || owner === 1) box.classList.add(`p${owner}`);
        box.style.gridColumn = String(c * 2 + 2);
        box.style.gridRow = String(r * 2 + 2);
        board.appendChild(box);
      }
    }
  }
  return board;
}

export function renderGameBoard(
  gameId: GameId,
  game: unknown,
  you: Seat,
  lang: Lang,
  canAct: boolean,
  handlers: BoardHandlers,
): HTMLElement {
  if (gameId === "tictactoe") return renderTtt(game as TttState, you, canAct, handlers);
  if (gameId === "connect4") return renderConnect4(game as C4State, canAct, handlers);
  if (gameId === "rps") return renderRps(game as RpsView, you, lang, canAct, handlers);
  if (gameId === "memory") return renderMemory(game as MemoryView, canAct, handlers);
  return renderDots(game as DotsState, canAct, handlers);
}
