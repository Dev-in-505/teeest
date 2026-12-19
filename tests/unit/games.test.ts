import { describe, expect, it } from "vitest";
import { applyMove as applyC4, connect4 } from "../../src/shared/games/connect4";
import { applyMove as applyDots, dots } from "../../src/shared/games/dots";
import { applyMove as applyMemory, memory } from "../../src/shared/games/memory";
import { applyMove as applyRps, createRpsAt, rps, rpsWinner } from "../../src/shared/games/rps";
import { applyMove as applyTtt, fadingCell, tictactoe } from "../../src/shared/games/tictactoe";
import { generateRoomCode, isRoomCode, normalizeRoomCode, sanitizeName } from "../../src/shared/codes";
import { mulberry32 } from "../../src/shared/rng";

describe("room codes", () => {
  it("normalizes and validates shareable codes", () => {
    expect(normalizeRoomCode(" ab-c234 ")).toBe("ABC234");
    expect(isRoomCode("ABC234")).toBe(true);
    expect(isRoomCode("IIIIII")).toBe(false);
    expect(isRoomCode(generateRoomCode(mulberry32(7)))).toBe(true);
    expect(sanitizeName("  فهد  ", "لاعب")).toBe("فهد");
  });
});

describe("tic-tac-toe", () => {
  it("detects a classic win", () => {
    let state = tictactoe.create({ tttMode: "classic" });
    for (const [seat, cell] of [
      [0, 0],
      [1, 3],
      [0, 1],
      [1, 4],
      [0, 2],
    ] as const) {
      const result = applyTtt(state, seat, { cell });
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
    }
    expect(state.winner).toBe(0);
    expect(state.winLine).toEqual([0, 1, 2]);
  });

  it("fades the oldest mark in infinite mode", () => {
    let state = tictactoe.create({ tttMode: "infinite" });
    const sequence: Array<[0 | 1, number]> = [
      [0, 0],
      [1, 1],
      [0, 2],
      [1, 3],
      [0, 4],
      [1, 5],
      [0, 8],
    ];
    for (const [seat, cell] of sequence) {
      const result = applyTtt(state, seat, { cell });
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
    }
    expect(state.board[0]).toBeNull();
    expect(state.board[8]).toBe(0);
    expect(state.queues[0]).toEqual([2, 4, 8]);
    expect(fadingCell(state, 1)).toBe(1);
  });

  it("lets the bot pick a legal cell", () => {
    const state = tictactoe.create({ tttMode: "classic" });
    const move = tictactoe.botMove(state, 0);
    expect(move).not.toBeNull();
    expect(applyTtt(state, 0, move!).ok).toBe(true);
  });
});

describe("connect 4", () => {
  it("drops discs with gravity and finds a vertical win", () => {
    let state = connect4.create({});
    const cols = [0, 1, 0, 1, 0, 1, 0];
    cols.forEach((col, i) => {
      const seat = (i % 2) as 0 | 1;
      const result = applyC4(state, seat, { col });
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
    });
    expect(state.winner).toBe(0);
    expect(state.board[0]).toBe(0);
    expect(state.board[7]).toBe(0);
  });

  it("rejects a full column", () => {
    let state = connect4.create({});
    for (let i = 0; i < 6; i++) {
      const result = applyC4(state, (i % 2) as 0 | 1, { col: 3 });
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
    }
    expect(applyC4(state, 0, { col: 3 }).ok).toBe(false);
  });
});

describe("rock paper scissors", () => {
  it("hides the opponent pick until reveal", () => {
    const now = 1_000;
    let state = createRpsAt(now);
    const first = applyRps(state, 0, { pick: "rock" }, now);
    expect(first.ok).toBe(true);
    if (first.ok) state = first.state;
    const view = rps.view(state, 1);
    expect(view.picks[0]).toBeNull();
    expect(view.locked[0]).toBe(true);
    const second = applyRps(state, 1, { pick: "scissors" }, now + 10);
    expect(second.ok).toBe(true);
    if (second.ok) state = second.state;
    expect(state.phase).toBe("reveal");
    expect(state.scores[0]).toBe(1);
    expect(rpsWinner("paper", "rock")).toBe(0);
  });

  it("auto-picks on timeout and starts the next round after reveal", () => {
    let state = createRpsAt(0);
    state = rps.onAlarm(state, 8000, () => 0);
    expect(state.phase).toBe("reveal");
    state = rps.onAlarm(state, 8000 + 2200, () => 0);
    expect(state.phase).toBe("picking");
    expect(state.round).toBe(2);
  });
});

describe("memory", () => {
  it("keeps the turn after a match and locks after a miss", () => {
    const rng = mulberry32(42);
    let state = memory.create({}, rng);
    const first = state.cards.findIndex((card) => card.symbol === state.cards[0]!.symbol);
    const pair = state.cards.findIndex((card, index) => index !== first && card.symbol === state.cards[first]!.symbol);
    let result = applyMemory(state, 0, { index: first }, 0);
    expect(result.ok).toBe(true);
    if (result.ok) state = result.state;
    result = applyMemory(state, 0, { index: pair }, 10);
    expect(result.ok).toBe(true);
    if (result.ok) state = result.state;
    expect(state.scores[0]).toBe(1);
    expect(state.turn).toBe(0);

    const missA = state.cards.findIndex((card) => card.matchedBy === null);
    const missB = state.cards.findIndex((card, index) => card.matchedBy === null && index !== missA && card.symbol !== state.cards[missA]!.symbol);
    result = applyMemory(state, 0, { index: missA }, 20);
    if (result.ok) state = result.state;
    result = applyMemory(state, 0, { index: missB }, 30);
    if (result.ok) state = result.state;
    expect(state.lockUntil).toBe(930);
    expect(applyMemory(state, 0, { index: missA }, 40).ok).toBe(false);
    state = memory.onAlarm(state, 930);
    expect(state.turn).toBe(1);
    expect(state.faceUp).toEqual([]);
  });
});

describe("dots and boxes", () => {
  it("awards a box and an extra turn", () => {
    let state = dots.create({});
    const moves = [
      { kind: "h" as const, r: 0, c: 0 },
      { kind: "h" as const, r: 1, c: 0 },
      { kind: "v" as const, r: 0, c: 0 },
      { kind: "v" as const, r: 0, c: 1 },
    ];
    moves.forEach((move, i) => {
      const seat = i < 3 ? ((i % 2) as 0 | 1) : 1;
      const result = applyDots(state, state.turn, move);
      expect(result.ok).toBe(true);
      if (result.ok) state = result.state;
      void seat;
    });
    expect(state.scores[1]).toBe(1);
    expect(state.boxes[0]![0]).toBe(1);
    expect(state.turn).toBe(1);
  });
});
