import type { GameId, Winner } from "../shared/types";

export interface MatchRecord {
  gameId: GameId;
  result: "win" | "loss" | "draw";
  mode: "bot" | "friend" | "random";
  at: number;
}

export interface StatsState {
  wins: number;
  losses: number;
  draws: number;
  streak: number;
  bestStreak: number;
  byGame: Record<GameId, { wins: number; losses: number; draws: number }>;
  recent: MatchRecord[];
}

const KEY = "saha:stats";
const GAMES: GameId[] = ["tictactoe", "connect4", "rps", "memory", "dots"];

function empty(): StatsState {
  const byGame = {} as StatsState["byGame"];
  for (const id of GAMES) byGame[id] = { wins: 0, losses: 0, draws: 0 };
  return { wins: 0, losses: 0, draws: 0, streak: 0, bestStreak: 0, byGame, recent: [] };
}

export function loadStats(): StatsState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return empty();
    const data = JSON.parse(raw) as Partial<StatsState>;
    const base = empty();
    return {
      ...base,
      ...data,
      byGame: { ...base.byGame, ...(data.byGame ?? {}) },
      recent: Array.isArray(data.recent) ? data.recent.slice(0, 12) : [],
    };
  } catch {
    return empty();
  }
}

export function recordMatch(gameId: GameId, winner: Winner, you: 0 | 1, mode: MatchRecord["mode"]): StatsState {
  const stats = loadStats();
  const result: MatchRecord["result"] = winner === "draw" || winner === null ? "draw" : winner === you ? "win" : "loss";
  if (result === "win") {
    stats.wins += 1;
    stats.streak += 1;
    stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
    stats.byGame[gameId].wins += 1;
  } else if (result === "loss") {
    stats.losses += 1;
    stats.streak = 0;
    stats.byGame[gameId].losses += 1;
  } else {
    stats.draws += 1;
    stats.byGame[gameId].draws += 1;
  }
  stats.recent = [{ gameId, result, mode, at: Date.now() }, ...stats.recent].slice(0, 12);
  localStorage.setItem(KEY, JSON.stringify(stats));
  return stats;
}

export function streakBadge(stats: StatsState): "hot" | "warm" | "start" | null {
  if (stats.streak >= 5) return "hot";
  if (stats.streak >= 3) return "warm";
  if (stats.wins >= 1 && stats.streak >= 1) return "start";
  return null;
}
