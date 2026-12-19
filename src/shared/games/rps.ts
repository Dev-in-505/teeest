import { pick } from "../rng";
import type { ApplyResult, Engine, RpsPick, Seat, Winner } from "../types";

export const RPS_PICKS: RpsPick[] = ["rock", "paper", "scissors"];
export const RPS_PICK_MS = 8000;
export const RPS_REVEAL_MS = 2200;
export const RPS_TARGET = 3;

export interface RpsRound {
  picks: [RpsPick, RpsPick];
  winner: Winner;
}

export interface RpsState {
  phase: "picking" | "reveal" | "done";
  picks: [RpsPick | null, RpsPick | null];
  scores: [number, number];
  streak: [number, number];
  round: number;
  history: RpsRound[];
  deadline: number | null;
  winner: Winner;
  lastRoundWinner: Winner;
}

export interface RpsMove {
  pick: RpsPick;
}

export interface RpsView {
  phase: RpsState["phase"];
  picks: [RpsPick | null, RpsPick | null];
  locked: [boolean, boolean];
  scores: [number, number];
  streak: [number, number];
  round: number;
  history: RpsRound[];
  deadline: number | null;
  winner: Winner;
  lastRoundWinner: Winner;
}

function clone(state: RpsState): RpsState {
  return {
    ...state,
    picks: [state.picks[0], state.picks[1]],
    scores: [state.scores[0], state.scores[1]],
    streak: [state.streak[0], state.streak[1]],
    history: state.history.map((round) => ({ picks: [round.picks[0], round.picks[1]], winner: round.winner })),
  };
}

export function rpsWinner(a: RpsPick, b: RpsPick): Winner {
  if (a === b) return "draw";
  if ((a === "rock" && b === "scissors") || (a === "paper" && b === "rock") || (a === "scissors" && b === "paper")) {
    return 0;
  }
  return 1;
}

function beats(pickValue: RpsPick): RpsPick {
  if (pickValue === "rock") return "paper";
  if (pickValue === "paper") return "scissors";
  return "rock";
}

function resolve(state: RpsState, now: number): RpsState {
  const a = state.picks[0];
  const b = state.picks[1];
  if (!a || !b) return state;
  const next = clone(state);
  const result = rpsWinner(a, b);
  next.history.push({ picks: [a, b], winner: result });
  next.lastRoundWinner = result;
  if (result === 0) {
    next.scores[0] += 1;
    next.streak[0] += 1;
    next.streak[1] = 0;
  } else if (result === 1) {
    next.scores[1] += 1;
    next.streak[1] += 1;
    next.streak[0] = 0;
  }
  next.phase = "reveal";
  next.deadline = now + RPS_REVEAL_MS;
  if (next.scores[0] >= RPS_TARGET || next.scores[1] >= RPS_TARGET) {
    next.winner = next.scores[0] === next.scores[1] ? "draw" : next.scores[0] > next.scores[1] ? 0 : 1;
  }
  return next;
}

function startNextRound(state: RpsState, now: number): RpsState {
  const next = clone(state);
  if (next.winner !== null) {
    next.phase = "done";
    next.deadline = null;
    next.picks = [null, null];
    return next;
  }
  next.phase = "picking";
  next.picks = [null, null];
  next.round += 1;
  next.deadline = now + RPS_PICK_MS;
  next.lastRoundWinner = null;
  return next;
}

export function applyMove(state: RpsState, seat: Seat, move: RpsMove, now: number): ApplyResult<RpsState> {
  if (state.winner !== null || state.phase !== "picking") return { ok: false, error: "not_picking" };
  if (state.picks[seat] !== null) return { ok: false, error: "already_picked" };
  if (!RPS_PICKS.includes(move?.pick)) return { ok: false, error: "bad_move" };
  const next = clone(state);
  next.picks[seat] = move.pick;
  if (next.picks[0] && next.picks[1]) return { ok: true, state: resolve(next, now) };
  return { ok: true, state: next };
}

export const rps: Engine<RpsState, RpsMove, RpsView> = {
  id: "rps",
  create(_options, _rng) {
    const now = Date.now();
    return {
      phase: "picking",
      picks: [null, null],
      scores: [0, 0],
      streak: [0, 0],
      round: 1,
      history: [],
      deadline: now + RPS_PICK_MS,
      winner: null,
      lastRoundWinner: null,
    };
  },
  apply(state, seat, move, now) {
    return applyMove(state, seat, move, now);
  },
  view(state, seat) {
    const reveal = state.phase !== "picking";
    return {
      phase: state.phase,
      picks: [
        reveal || seat === 0 ? state.picks[0] : null,
        reveal || seat === 1 ? state.picks[1] : null,
      ],
      locked: [state.picks[0] !== null, state.picks[1] !== null],
      scores: [state.scores[0], state.scores[1]],
      streak: [state.streak[0], state.streak[1]],
      round: state.round,
      history: state.history,
      deadline: state.deadline,
      winner: state.winner,
      lastRoundWinner: state.phase === "picking" ? null : state.lastRoundWinner,
    };
  },
  botMove(state, seat, rng = Math.random) {
    if (state.phase !== "picking" || state.picks[seat] !== null) return null;
    const opponent = seat === 0 ? 1 : 0;
    const last = state.history.at(-1)?.picks[opponent];
    if (last && rng() < 0.55) return { pick: beats(last) };
    const counts: Record<RpsPick, number> = { rock: 0, paper: 0, scissors: 0 };
    for (const round of state.history) counts[round.picks[opponent]] += 1;
    const favorite = (Object.entries(counts) as Array<[RpsPick, number]>).sort((a, b) => b[1] - a[1])[0];
    if (favorite && favorite[1] > 0 && rng() < 0.4) return { pick: beats(favorite[0]) };
    return { pick: pick(RPS_PICKS, rng) };
  },
  winner(state) {
    return state.phase === "done" ? state.winner : null;
  },
  actingSeat() {
    return null;
  },
  alarmAt(state) {
    return state.deadline;
  },
  onAlarm(state, now, rng = Math.random) {
    if (state.deadline === null || now < state.deadline) return state;
    if (state.phase === "picking") {
      const next = clone(state);
      if (!next.picks[0]) next.picks[0] = pick(RPS_PICKS, rng);
      if (!next.picks[1]) next.picks[1] = pick(RPS_PICKS, rng);
      return resolve(next, now);
    }
    if (state.phase === "reveal") return startNextRound(state, now);
    return state;
  },
};

export function createRpsAt(now: number): RpsState {
  const state = rps.create({});
  state.deadline = now + RPS_PICK_MS;
  return state;
}
