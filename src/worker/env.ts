import type { GameRoom } from "./room";
import type { Matchmaker } from "./matchmaker";

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  MATCHMAKER: DurableObjectNamespace<Matchmaker>;
  ASSETS: Fetcher;
}
