import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

/** Kept so the live Worker can apply migration v3 without deleting v1 classes. */
export class GameRoom extends DurableObject<Env> {}

/** Kept so the live Worker can apply migration v3 without deleting v1 classes. */
export class Matchmaker extends DurableObject<Env> {}

/** Kept so the live Worker can apply migration v3 without deleting the v2 class. */
export class AccountHub extends DurableObject<Env> {}
