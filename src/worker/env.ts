import type { AccountHub, GameRoom, Matchmaker } from "./legacy";
import type { WishWall } from "./wish-wall";

export interface Env {
  GAME_ROOM: DurableObjectNamespace<GameRoom>;
  MATCHMAKER: DurableObjectNamespace<Matchmaker>;
  ACCOUNT_HUB: DurableObjectNamespace<AccountHub>;
  WISH_WALL: DurableObjectNamespace<WishWall>;
  ASSETS: Fetcher;
  STRIPE_PAYMENT_LINK?: string;
  PAYPAL_ME_URL?: string;
  MOYASAR_PAYMENT_URL?: string;
  BUYMEACOFFEE_URL?: string;
  STC_PAY_INFO?: string;
  VIP_COUPON_CODES?: string;
  STORE_URL?: string;
  STORE_PIN_URL?: string;
  STORE_ROYAL_URL?: string;
  STORE_VIP_URL?: string;
  STORE_SEAL_URL?: string;
  STORE_WEBHOOK_SECRET?: string;
  ADMIN_SECRET?: string;
}
