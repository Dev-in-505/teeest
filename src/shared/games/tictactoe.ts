import { otherSeat, type ApplyResult, type Engine, type GameOptions, type Seat, type TttMode, type Winner } from "../types";

export interface TttState {
  mode: TttMode;
  board: Array<Seat | null>;
  queues: [number[], number[]];
  turn: Seat;
  winner: Winner;
  winLine: number[] | null;
  moves: number;
}

export interface TttMove {
  cell: number;
}

const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

function clone(state: TttState): TttState {
  return {
    mode: state.mode,
    board: state.board.slice(),
    queues: [state.queues[0].slice(), state.queues[1].slice()],
    turn: state.turn,
    winner: state.winner,
    winLine: state.winLine ? state.winLine.slice() : null,
    moves: state.moves,
  };
}

function findWin(board: Array<Seat | null>): { seat: Seat; line: number[] } | null {
  for (const line of LINES) {
    const a = board[line[0]]!;
    if (a !== null && a === board[line[1]] && a === board[line[2]]) {
      return { seat: a, line: [...line] };
    }
  }
  return null;
}

function emptyCells(board: Array<Seat | null>): number[] {
  const cells: number[] = [];
  for (let i = 0; i < 9; i++) if (board[i] === null) cells.push(i);
  return cells;
}

function evaluate(state: TttState, me: Seat): number {
  if (state.winner === me) return 1000 - state.moves;
  if (state.winner === otherSeat(me)) return -1000 + state.moves;
  if (state.winner === "draw") return 0;
  let score = 0;
  for (const line of LINES) {
    let mine = 0;
    let theirs = 0;
    for (const cell of line) {
      if (state.board[cell] === me) mine++;
      else if (state.board[cell] === otherSeat(me)) theirs++;
    }
    if (mine === 2 && theirs === 0) score += 8;
    if (theirs === 2 && mine === 0) score -= 9;
    if (mine === 1 && theirs === 0) score += 1;
  }
  if (state.board[4] === me) score += 2;
  if (state.board[4] === otherSeat(me)) score -= 2;
  return score;
}

function search(state: TttState, me: Seat, depth: number, alpha: number, beta: number, maximizing: boolean): number {
  if (state.winner !== null || depth === 0) return evaluate(state, me);
  const seat = state.turn;
  const moves = emptyCells(state.board);
  if (maximizing) {
    let best = -Infinity;
    for (const cell of moves) {
      const next = applyMove(state, seat, { cell });
      if (!next.ok) continue;
      best = Math.max(best, search(next.state, me, depth - 1, alpha, beta, false));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const cell of moves) {
    const next = applyMove(state, seat, { cell });
    if (!next.ok) continue;
    best = Math.min(best, search(next.state, me, depth - 1, alpha, beta, true));
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

export function applyMove(state: TttState, seat: Seat, move: TttMove): ApplyResult<TttState> {
  if (state.winner !== null) return { ok: false, error: "game_over" };
  if (seat !== state.turn) return { ok: false, error: "not_your_turn" };
  const cell = move?.cell;
  if (!Number.isInteger(cell) || cell < 0 || cell > 8) return { ok: false, error: "bad_move" };
  if (state.board[cell] !== null) return { ok: false, error: "occupied" };

  const next = clone(state);
  if (next.mode === "infinite" && next.queues[seat].length >= 3) {
    const faded = next.queues[seat].shift();
    if (faded !== undefined) next.board[faded] = null;
  }
  next.board[cell] = seat;
  next.queues[seat].push(cell);
  next.moves += 1;

  const win = findWin(next.board);
  if (win) {
    next.winner = win.seat;
    next.winLine = win.line;
  } else if (next.mode === "classic" && next.board.every((c) => c !== null)) {
    next.winner = "draw";
  } else if (next.mode === "infinite" && next.moves >= 60) {
    next.winner = "draw";
  } else {
    next.turn = otherSeat(seat);
  }
  return { ok: true, state: next };
}

export const tictactoe: Engine<TttState, TttMove> = {
  id: "tictactoe",
  create(options: GameOptions) {
    return {
      mode: options.tttMode === "classic" ? "classic" : "infinite",
      board: Array<Seat | null>(9).fill(null),
      queues: [[], []],
      turn: 0,
      winner: null,
      winLine: null,
      moves: 0,
    };
  },
  apply(state, seat, move) {
    return applyMove(state, seat, move);
  },
  view(state) {
    return state;
  },
  botMove(state, seat) {
    if (state.winner !== null || state.turn !== seat) return null;
    const moves = emptyCells(state.board);
    if (moves.length === 0) return null;
    const depth = state.mode === "classic" ? 9 : 7;
    let bestCell = moves[0]!;
    let bestScore = -Infinity;
    for (const cell of moves) {
      const next = applyMove(state, seat, { cell });
      if (!next.ok) continue;
      const score = search(next.state, seat, depth - 1, -Infinity, Infinity, false);
      if (score > bestScore) {
        bestScore = score;
        bestCell = cell;
      }
    }
    return { cell: bestCell };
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

export function fadingCell(state: TttState, seat: Seat): number | null {
  if (state.mode !== "infinite") return null;
  if (state.queues[seat].length < 3) return null;
  return state.queues[seat][0] ?? null;
}
