import { otherSeat, type ApplyResult, type Engine, type Seat, type Winner } from "../types";

export const C4_COLS = 7;
export const C4_ROWS = 6;

export interface C4State {
  board: Array<Seat | null>;
  turn: Seat;
  winner: Winner;
  winLine: number[] | null;
  lastDrop: { col: number; row: number } | null;
  moves: number;
}

export interface C4Move {
  col: number;
}

function idx(row: number, col: number): number {
  return row * C4_COLS + col;
}

function clone(state: C4State): C4State {
  return {
    board: state.board.slice(),
    turn: state.turn,
    winner: state.winner,
    winLine: state.winLine ? state.winLine.slice() : null,
    lastDrop: state.lastDrop ? { ...state.lastDrop } : null,
    moves: state.moves,
  };
}

function dropRow(board: Array<Seat | null>, col: number): number {
  for (let row = 0; row < C4_ROWS; row++) {
    if (board[idx(row, col)] === null) return row;
  }
  return -1;
}

function findWin(board: Array<Seat | null>, row: number, col: number, seat: Seat): number[] | null {
  const dirs = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ] as const;
  for (const [dr, dc] of dirs) {
    const line = [idx(row, col)];
    for (const sign of [1, -1] as const) {
      let r = row + dr * sign;
      let c = col + dc * sign;
      while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLS && board[idx(r, c)] === seat) {
        line.push(idx(r, c));
        r += dr * sign;
        c += dc * sign;
      }
    }
    if (line.length >= 4) return line;
  }
  return null;
}

function legalCols(board: Array<Seat | null>): number[] {
  const cols: number[] = [];
  for (let col = 0; col < C4_COLS; col++) if (dropRow(board, col) >= 0) cols.push(col);
  return cols;
}

function windowScore(board: Array<Seat | null>, cells: number[], me: Seat): number {
  let mine = 0;
  let theirs = 0;
  let empty = 0;
  for (const cell of cells) {
    const v = board[cell];
    if (v === me) mine++;
    else if (v === otherSeat(me)) theirs++;
    else empty++;
  }
  if (mine === 4) return 10000;
  if (theirs === 4) return -10000;
  if (mine === 3 && empty === 1) return 80;
  if (theirs === 3 && empty === 1) return -90;
  if (mine === 2 && empty === 2) return 8;
  if (theirs === 2 && empty === 2) return -8;
  return 0;
}

function evaluate(board: Array<Seat | null>, me: Seat): number {
  let score = 0;
  for (let row = 0; row < C4_ROWS; row++) {
    if (board[idx(row, 3)] === me) score += 4;
  }
  for (let row = 0; row < C4_ROWS; row++) {
    for (let col = 0; col < C4_COLS; col++) {
      if (col + 3 < C4_COLS) {
        score += windowScore(board, [idx(row, col), idx(row, col + 1), idx(row, col + 2), idx(row, col + 3)], me);
      }
      if (row + 3 < C4_ROWS) {
        score += windowScore(board, [idx(row, col), idx(row + 1, col), idx(row + 2, col), idx(row + 3, col)], me);
      }
      if (row + 3 < C4_ROWS && col + 3 < C4_COLS) {
        score += windowScore(board, [idx(row, col), idx(row + 1, col + 1), idx(row + 2, col + 2), idx(row + 3, col + 3)], me);
      }
      if (row + 3 < C4_ROWS && col - 3 >= 0) {
        score += windowScore(board, [idx(row, col), idx(row + 1, col - 1), idx(row + 2, col - 2), idx(row + 3, col - 3)], me);
      }
    }
  }
  return score;
}

export function applyMove(state: C4State, seat: Seat, move: C4Move): ApplyResult<C4State> {
  if (state.winner !== null) return { ok: false, error: "game_over" };
  if (seat !== state.turn) return { ok: false, error: "not_your_turn" };
  const col = move?.col;
  if (!Number.isInteger(col) || col < 0 || col >= C4_COLS) return { ok: false, error: "bad_move" };
  const row = dropRow(state.board, col);
  if (row < 0) return { ok: false, error: "column_full" };

  const next = clone(state);
  next.board[idx(row, col)] = seat;
  next.lastDrop = { col, row };
  next.moves += 1;
  const win = findWin(next.board, row, col, seat);
  if (win) {
    next.winner = seat;
    next.winLine = win;
  } else if (next.moves >= C4_COLS * C4_ROWS) {
    next.winner = "draw";
  } else {
    next.turn = otherSeat(seat);
  }
  return { ok: true, state: next };
}

function search(state: C4State, me: Seat, depth: number, alpha: number, beta: number, maximizing: boolean): number {
  if (state.winner !== null || depth === 0) {
    if (state.winner === me) return 100000 + depth;
    if (state.winner === otherSeat(me)) return -100000 - depth;
    if (state.winner === "draw") return 0;
    return evaluate(state.board, me);
  }
  const order = [3, 2, 4, 1, 5, 0, 6];
  const cols = order.filter((col) => dropRow(state.board, col) >= 0);
  if (maximizing) {
    let best = -Infinity;
    for (const col of cols) {
      const next = applyMove(state, state.turn, { col });
      if (!next.ok) continue;
      best = Math.max(best, search(next.state, me, depth - 1, alpha, beta, false));
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  }
  let best = Infinity;
  for (const col of cols) {
    const next = applyMove(state, state.turn, { col });
    if (!next.ok) continue;
    best = Math.min(best, search(next.state, me, depth - 1, alpha, beta, true));
    beta = Math.min(beta, best);
    if (beta <= alpha) break;
  }
  return best;
}

export const connect4: Engine<C4State, C4Move> = {
  id: "connect4",
  create() {
    return {
      board: Array<Seat | null>(C4_COLS * C4_ROWS).fill(null),
      turn: 0,
      winner: null,
      winLine: null,
      lastDrop: null,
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
    const cols = legalCols(state.board);
    if (cols.length === 0) return null;
    let bestCol = cols.includes(3) ? 3 : cols[0]!;
    let bestScore = -Infinity;
    const order = [3, 2, 4, 1, 5, 0, 6].filter((col) => cols.includes(col));
    for (const col of order) {
      const next = applyMove(state, seat, { col });
      if (!next.ok) continue;
      const score = search(next.state, seat, 4, -Infinity, Infinity, false);
      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
    }
    return { col: bestCol };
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
