import { shuffle } from "../rng";
import { otherSeat, type ApplyResult, type Engine, type Seat, type Winner } from "../types";

export const MEMORY_SIZE = 16;
export const MEMORY_PAIRS = 8;
export const MEMORY_REVEAL_MS = 900;

export const MEMORY_SYMBOLS = ["🌙", "⭐", "🔥", "💎", "🎯", "🍀", "🎵", "👑"] as const;

export interface MemoryCard {
  symbol: string;
  matchedBy: Seat | null;
}

export interface MemoryState {
  cards: MemoryCard[];
  faceUp: number[];
  turn: Seat;
  scores: [number, number];
  winner: Winner;
  lockUntil: number | null;
  seen: string[];
}

export interface MemoryMove {
  index: number;
}

export interface MemoryView {
  cards: Array<{ symbol: string | null; matchedBy: Seat | null; faceUp: boolean }>;
  faceUp: number[];
  turn: Seat;
  scores: [number, number];
  winner: Winner;
  lockUntil: number | null;
}

function clone(state: MemoryState): MemoryState {
  return {
    cards: state.cards.map((card) => ({ ...card })),
    faceUp: state.faceUp.slice(),
    turn: state.turn,
    scores: [state.scores[0], state.scores[1]],
    winner: state.winner,
    lockUntil: state.lockUntil,
    seen: state.seen.slice(),
  };
}

function finishIfDone(state: MemoryState): void {
  if (state.cards.every((card) => card.matchedBy !== null)) {
    if (state.scores[0] === state.scores[1]) state.winner = "draw";
    else state.winner = state.scores[0] > state.scores[1] ? 0 : 1;
    state.lockUntil = null;
    state.faceUp = [];
  }
}

export function applyMove(state: MemoryState, seat: Seat, move: MemoryMove, now: number): ApplyResult<MemoryState> {
  if (state.winner !== null) return { ok: false, error: "game_over" };
  if (state.lockUntil !== null && now < state.lockUntil) return { ok: false, error: "locked" };
  if (seat !== state.turn) return { ok: false, error: "not_your_turn" };
  const index = move?.index;
  if (!Number.isInteger(index) || index < 0 || index >= state.cards.length) return { ok: false, error: "bad_move" };
  const card = state.cards[index]!;
  if (card.matchedBy !== null || state.faceUp.includes(index)) return { ok: false, error: "unavailable" };

  const next = clone(state);
  if (next.lockUntil !== null && now >= next.lockUntil) {
    next.faceUp = [];
    next.lockUntil = null;
  }
  next.faceUp.push(index);
  if (!next.seen.includes(next.cards[index]!.symbol + ":" + index)) {
    next.seen.push(`${next.cards[index]!.symbol}:${index}`);
  }

  if (next.faceUp.length === 2) {
    const [a, b] = next.faceUp;
    const first = next.cards[a!]!;
    const second = next.cards[b!]!;
    if (first.symbol === second.symbol) {
      first.matchedBy = seat;
      second.matchedBy = seat;
      next.scores[seat] += 1;
      next.faceUp = [];
      finishIfDone(next);
    } else {
      next.lockUntil = now + MEMORY_REVEAL_MS;
    }
  }
  return { ok: true, state: next };
}

function knownMap(state: MemoryState): Map<number, string> {
  const map = new Map<number, string>();
  for (const entry of state.seen) {
    const split = entry.lastIndexOf(":");
    const symbol = entry.slice(0, split);
    const index = Number(entry.slice(split + 1));
    map.set(index, symbol);
  }
  for (let i = 0; i < state.cards.length; i++) {
    const card = state.cards[i]!;
    if (card.matchedBy !== null) map.set(i, card.symbol);
    if (state.faceUp.includes(i)) map.set(i, card.symbol);
  }
  return map;
}

export const memory: Engine<MemoryState, MemoryMove, MemoryView> = {
  id: "memory",
  create(_options, rng = Math.random) {
    const deck = shuffle([...MEMORY_SYMBOLS, ...MEMORY_SYMBOLS], rng);
    return {
      cards: deck.map((symbol) => ({ symbol, matchedBy: null })),
      faceUp: [],
      turn: 0,
      scores: [0, 0],
      winner: null,
      lockUntil: null,
      seen: [],
    };
  },
  apply(state, seat, move, now) {
    return applyMove(state, seat, move, now);
  },
  view(state) {
    return {
      cards: state.cards.map((card, index) => {
        const faceUp = card.matchedBy !== null || state.faceUp.includes(index);
        return {
          symbol: faceUp ? card.symbol : null,
          matchedBy: card.matchedBy,
          faceUp,
        };
      }),
      faceUp: state.faceUp.slice(),
      turn: state.turn,
      scores: [state.scores[0], state.scores[1]],
      winner: state.winner,
      lockUntil: state.lockUntil,
    };
  },
  botMove(state, seat, rng = Math.random) {
    if (state.winner !== null || state.turn !== seat) return null;
    if (state.lockUntil !== null) return null;
    const known = knownMap(state);
    const available = state.cards
      .map((card, index) => ({ card, index }))
      .filter(({ card, index }) => card.matchedBy === null && !state.faceUp.includes(index));
    if (available.length === 0) return null;

    if (state.faceUp.length === 1) {
      const first = state.faceUp[0]!;
      const symbol = state.cards[first]!.symbol;
      const match = available.find(({ index }) => known.get(index) === symbol);
      if (match) return { index: match.index };
      const unknown = available.filter(({ index }) => !known.has(index));
      const pool = unknown.length ? unknown : available;
      return { index: pool[Math.floor(rng() * pool.length)]!.index };
    }

    const bySymbol = new Map<string, number[]>();
    for (const [index, symbol] of known) {
      if (state.cards[index]?.matchedBy !== null) continue;
      const list = bySymbol.get(symbol) ?? [];
      list.push(index);
      bySymbol.set(symbol, list);
    }
    for (const indexes of bySymbol.values()) {
      if (indexes.length >= 2) return { index: indexes[0]! };
    }
    const unknown = available.filter(({ index }) => !known.has(index));
    const pool = unknown.length ? unknown : available;
    return { index: pool[Math.floor(rng() * pool.length)]!.index };
  },
  winner(state) {
    return state.winner;
  },
  actingSeat(state) {
    if (state.winner !== null || state.lockUntil !== null) return null;
    return state.turn;
  },
  alarmAt(state) {
    return state.lockUntil;
  },
  onAlarm(state, now) {
    if (state.lockUntil === null || now < state.lockUntil) return state;
    const next = clone(state);
    next.faceUp = [];
    next.lockUntil = null;
    if (next.winner === null) next.turn = otherSeat(next.turn);
    return next;
  },
};
