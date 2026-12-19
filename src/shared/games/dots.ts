import { otherSeat, type ApplyResult, type Engine, type Seat, type Winner } from "../types";

export const DOTS_BOXES = 4;
export const DOTS_DOTS = DOTS_BOXES + 1;

export type DotsKind = "h" | "v";

export interface DotsMove {
  kind: DotsKind;
  r: number;
  c: number;
}

export interface DotsState {
  h: boolean[][];
  v: boolean[][];
  boxes: Array<Array<Seat | null>>;
  turn: Seat;
  scores: [number, number];
  winner: Winner;
  lastMove: DotsMove | null;
  claimed: Array<{ r: number; c: number }>;
}

function emptyH(): boolean[][] {
  return Array.from({ length: DOTS_DOTS }, () => Array<boolean>(DOTS_BOXES).fill(false));
}

function emptyV(): boolean[][] {
  return Array.from({ length: DOTS_BOXES }, () => Array<boolean>(DOTS_DOTS).fill(false));
}

function clone(state: DotsState): DotsState {
  return {
    h: state.h.map((row) => row.slice()),
    v: state.v.map((row) => row.slice()),
    boxes: state.boxes.map((row) => row.slice()),
    turn: state.turn,
    scores: [state.scores[0], state.scores[1]],
    winner: state.winner,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    claimed: state.claimed.map((box) => ({ ...box })),
  };
}

function boxSides(state: DotsState, r: number, c: number): number {
  let n = 0;
  if (state.h[r]![c]) n++;
  if (state.h[r + 1]![c]) n++;
  if (state.v[r]![c]) n++;
  if (state.v[r]![c + 1]) n++;
  return n;
}

function completes(state: DotsState, move: DotsMove): Array<{ r: number; c: number }> {
  const claimed: Array<{ r: number; c: number }> = [];
  const candidates: Array<{ r: number; c: number }> = [];
  if (move.kind === "h") {
    if (move.r > 0) candidates.push({ r: move.r - 1, c: move.c });
    if (move.r < DOTS_BOXES) candidates.push({ r: move.r, c: move.c });
  } else {
    if (move.c > 0) candidates.push({ r: move.r, c: move.c - 1 });
    if (move.c < DOTS_BOXES) candidates.push({ r: move.r, c: move.c });
  }
  for (const box of candidates) {
    if (state.boxes[box.r]![box.c] === null && boxSides(state, box.r, box.c) === 4) claimed.push(box);
  }
  return claimed;
}

export function legalMoves(state: DotsState): DotsMove[] {
  const moves: DotsMove[] = [];
  for (let r = 0; r < DOTS_DOTS; r++) {
    for (let c = 0; c < DOTS_BOXES; c++) {
      if (!state.h[r]![c]) moves.push({ kind: "h", r, c });
    }
  }
  for (let r = 0; r < DOTS_BOXES; r++) {
    for (let c = 0; c < DOTS_DOTS; c++) {
      if (!state.v[r]![c]) moves.push({ kind: "v", r, c });
    }
  }
  return moves;
}

function givesBox(state: DotsState, move: DotsMove): boolean {
  const next = clone(state);
  if (move.kind === "h") next.h[move.r]![move.c] = true;
  else next.v[move.r]![move.c] = true;
  const candidates: Array<{ r: number; c: number }> = [];
  if (move.kind === "h") {
    if (move.r > 0) candidates.push({ r: move.r - 1, c: move.c });
    if (move.r < DOTS_BOXES) candidates.push({ r: move.r, c: move.c });
  } else {
    if (move.c > 0) candidates.push({ r: move.r, c: move.c - 1 });
    if (move.c < DOTS_BOXES) candidates.push({ r: move.r, c: move.c });
  }
  return candidates.some((box) => state.boxes[box.r]![box.c] === null && boxSides(next, box.r, box.c) === 3);
}

export function applyMove(state: DotsState, seat: Seat, move: DotsMove): ApplyResult<DotsState> {
  if (state.winner !== null) return { ok: false, error: "game_over" };
  if (seat !== state.turn) return { ok: false, error: "not_your_turn" };
  if (move?.kind !== "h" && move?.kind !== "v") return { ok: false, error: "bad_move" };
  if (!Number.isInteger(move.r) || !Number.isInteger(move.c)) return { ok: false, error: "bad_move" };
  if (move.kind === "h") {
    if (move.r < 0 || move.r >= DOTS_DOTS || move.c < 0 || move.c >= DOTS_BOXES) return { ok: false, error: "bad_move" };
    if (state.h[move.r]![move.c]) return { ok: false, error: "taken" };
  } else {
    if (move.r < 0 || move.r >= DOTS_BOXES || move.c < 0 || move.c >= DOTS_DOTS) return { ok: false, error: "bad_move" };
    if (state.v[move.r]![move.c]) return { ok: false, error: "taken" };
  }

  const next = clone(state);
  if (move.kind === "h") next.h[move.r]![move.c] = true;
  else next.v[move.r]![move.c] = true;
  next.lastMove = { ...move };
  const claimed = completes(next, move);
  next.claimed = claimed;
  for (const box of claimed) {
    next.boxes[box.r]![box.c] = seat;
    next.scores[seat] += 1;
  }
  const filled = next.scores[0] + next.scores[1];
  if (filled >= DOTS_BOXES * DOTS_BOXES) {
    if (next.scores[0] === next.scores[1]) next.winner = "draw";
    else next.winner = next.scores[0] > next.scores[1] ? 0 : 1;
  } else if (claimed.length === 0) {
    next.turn = otherSeat(seat);
  }
  return { ok: true, state: next };
}

export const dots: Engine<DotsState, DotsMove> = {
  id: "dots",
  create() {
    return {
      h: emptyH(),
      v: emptyV(),
      boxes: Array.from({ length: DOTS_BOXES }, () => Array<Seat | null>(DOTS_BOXES).fill(null)),
      turn: 0,
      scores: [0, 0],
      winner: null,
      lastMove: null,
      claimed: [],
    };
  },
  apply(state, seat, move) {
    return applyMove(state, seat, move);
  },
  view(state) {
    return state;
  },
  botMove(state, seat, rng = Math.random) {
    if (state.winner !== null || state.turn !== seat) return null;
    const moves = legalMoves(state);
    if (moves.length === 0) return null;
    const scoring = moves.filter((move) => {
      const next = applyMove(state, seat, move);
      return next.ok && next.state.claimed.length > 0;
    });
    if (scoring.length) {
      scoring.sort((a, b) => {
        const na = applyMove(state, seat, a);
        const nb = applyMove(state, seat, b);
        return (nb.ok ? nb.state.claimed.length : 0) - (na.ok ? na.state.claimed.length : 0);
      });
      return scoring[0]!;
    }
    const safe = moves.filter((move) => !givesBox(state, move));
    const pool = safe.length ? safe : moves;
    return pool[Math.floor(rng() * pool.length)]!;
  },
  winner(state) {
    return state.winner;
  },
  actingSeat(state) {
    return state.winner === null ? state.turn : null;
  },
  alarmAt() {
    return null;
  },
  onAlarm(state) {
    return state;
  },
};
