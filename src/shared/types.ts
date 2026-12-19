export const GAME_IDS = ["tictactoe", "connect4", "rps", "memory", "dots"] as const;
export type GameId = (typeof GAME_IDS)[number];

export type Seat = 0 | 1;
export type Winner = Seat | "draw" | null;
export type TttMode = "classic" | "infinite";
export type RpsPick = "rock" | "paper" | "scissors";

export interface GameOptions {
  tttMode?: TttMode;
}

export type ApplyOk<S> = { ok: true; state: S };
export type ApplyErr = { ok: false; error: string };
export type ApplyResult<S> = ApplyOk<S> | ApplyErr;

export interface Engine<S, M, V = S> {
  id: GameId;
  create(options: GameOptions, rng?: () => number): S;
  apply(state: S, seat: Seat, move: M, now: number, rng?: () => number): ApplyResult<S>;
  view(state: S, seat: Seat | null): V;
  botMove(state: S, seat: Seat, rng?: () => number): M | null;
  winner(state: S): Winner;
  /** Seat that must act, or null when both may act / game over / locked. */
  actingSeat(state: S): Seat | null;
  alarmAt(state: S): number | null;
  onAlarm(state: S, now: number, rng?: () => number): S;
}

export function isGameId(value: string): value is GameId {
  return (GAME_IDS as readonly string[]).includes(value);
}

export function otherSeat(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

export function normalizeOptions(gameId: GameId, raw: unknown): GameOptions {
  const input = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (gameId === "tictactoe") {
    return { tttMode: input.tttMode === "classic" ? "classic" : "infinite" };
  }
  return {};
}

export function matchQueueKey(gameId: GameId, options: GameOptions): string {
  if (gameId === "tictactoe") return `tictactoe:${options.tttMode ?? "infinite"}`;
  return gameId;
}
