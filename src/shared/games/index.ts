import { connect4, type C4Move, type C4State } from "./connect4";
import { dots, type DotsMove, type DotsState } from "./dots";
import { memory, type MemoryMove, type MemoryState, type MemoryView } from "./memory";
import { rps, type RpsMove, type RpsState, type RpsView } from "./rps";
import { tictactoe, type TttMove, type TttState } from "./tictactoe";
import type { Engine, GameId, GameOptions, Seat, Winner } from "../types";

export type AnyState = TttState | C4State | RpsState | MemoryState | DotsState;
export type AnyMove = TttMove | C4Move | RpsMove | MemoryMove | DotsMove;

const engines = {
  tictactoe,
  connect4,
  rps,
  memory,
  dots,
} as const;

export function getEngine(gameId: GameId): Engine<AnyState, AnyMove, unknown> {
  return engines[gameId] as unknown as Engine<AnyState, AnyMove, unknown>;
}

export function createGame(gameId: GameId, options: GameOptions, rng?: () => number, now = Date.now()): AnyState {
  const state = getEngine(gameId).create(options, rng);
  if (gameId === "rps") {
    const rpsState = state as RpsState;
    rpsState.deadline = now + 8000;
  }
  return state;
}

export function applyGameMove(
  gameId: GameId,
  state: AnyState,
  seat: Seat,
  move: unknown,
  now: number,
  rng?: () => number,
) {
  return getEngine(gameId).apply(state, seat, move as AnyMove, now, rng);
}

export function viewGame(gameId: GameId, state: AnyState, seat: Seat | null): unknown {
  return getEngine(gameId).view(state, seat);
}

export function botGameMove(gameId: GameId, state: AnyState, seat: Seat, rng?: () => number): unknown {
  return getEngine(gameId).botMove(state, seat, rng);
}

export function gameWinner(gameId: GameId, state: AnyState): Winner {
  return getEngine(gameId).winner(state);
}

export function gameAlarmAt(gameId: GameId, state: AnyState): number | null {
  return getEngine(gameId).alarmAt(state);
}

export function gameOnAlarm(gameId: GameId, state: AnyState, now: number, rng?: () => number): AnyState {
  return getEngine(gameId).onAlarm(state, now, rng);
}

export function gameActingSeat(gameId: GameId, state: AnyState): Seat | null {
  return getEngine(gameId).actingSeat(state);
}

export { tictactoe, connect4, rps, memory, dots };
export type { TttState, TttMove, C4State, C4Move, RpsState, RpsMove, RpsView, MemoryState, MemoryMove, MemoryView, DotsState, DotsMove };
