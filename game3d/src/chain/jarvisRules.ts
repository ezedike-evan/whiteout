// What the browser and the server agree on about talking to Jarvis (server/jarvis.ts).

/** One signature lets a player talk to Jarvis for this long. */
export const JARVIS_PASS_MS = 24 * 3_600_000;

/** What the player signs: it only lets Jarvis read for them, and moves nothing. */
export const jarvisMessage = (player: string, until: number) => new TextEncoder().encode(`WHITEOUT: Jarvis may look at the base and clan of ${player} for me until ${new Date(until).toISOString()}`);

/** A move Jarvis suggests. It goes through the same route and signature as if the player had pressed the place's own button. */
export interface JarvisOffer {
  action: "reinforce" | "withdraw" | "march";
  /** The place's object id, and its key in the catalogue. */
  place: string;
  key: string;
  force: number[];
  label: string;
  why: string;
  /** A march: how many wild guards wait there, or null when a player holds it and their number is not known. */
  guards?: number | null;
}

export interface JarvisReply {
  reply: string;
  offer: JarvisOffer | null;
  /** How many memories he had to hand, and how many new ones he kept. */
  recalled: number;
  saved: number;
  /** What he already did himself, under the player's standing orders. */
  did: string[];
  /** False when the memory could not be reached. */
  remembers: boolean;
}

// ---------------------------------------------------------------- standing orders (move/territory/sources/orders.move)

/** The choices a player has when letting him act alone. */
export const ORDER_CHOICES = { warriors: [10, 20, 50], keep: [0, 10, 20], days: [1, 7, 30] } as const;

/** Letting a Discord user speak to Jarvis for this player. Signed once, in the game. */
export const discordMessage = (player: string, id: string, name: string) => new TextEncoder().encode(`WHITEOUT: Discord user ${name} (${id}) may talk to Jarvis for ${player}, and use the standing orders given to him`);

/** What a link from Discord carries, readable by the page. Only the server can make one (server/discord.ts). */
export interface DiscordLink {
  id: string;
  name: string;
  until: number;
}
