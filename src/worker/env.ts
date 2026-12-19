import type { AccountHub } from "./account-hub";
import type { GameRoom } from "./room";
import type { Matchmaker } from "./matchmaker";

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  MATCHMAKER: DurableObjectNamespace<Matchmaker>;
  ACCOUNT_HUB: DurableObjectNamespace<AccountHub>;
  ASSETS: Fetcher;
  SESSION_SECRET?: string;
  STRIPE_PAYMENT_LINK?: string;
  PAYPAL_ME_URL?: string;
  MOYASAR_PAYMENT_URL?: string;
  BUYMEACOFFEE_URL?: string;
  STC_PAY_INFO?: string;
}
