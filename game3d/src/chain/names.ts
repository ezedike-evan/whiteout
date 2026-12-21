// Player names on Sui: what an account is called, so nobody has to see an address. Loaded only when needed.

import { ask, client, sendSponsored, type Sponsored } from "./commanders";
import { DEPLOYMENT, saveAccount, type Account } from "./config";
import { NAME_RULE, NAME_WAIT_MS } from "./nameRules";

const SAYS: Record<string, string> = {
  "bad name": "That name is not allowed. Use 3 to 16 letters, numbers or _.",
  taken: "That name is taken. Try another.",
  "too soon": "You changed your name in the last 30 days.",
};

/** The account with its name as the chain has it now (`name: null` when it has none). Saves it. */
export async function withName(a: Account): Promise<Account> {
  if (!DEPLOYMENT?.namesPackageId) return a;
  const { objects } = await client.listOwnedObjects({ owner: a.address, type: `${DEPLOYMENT.namesPackageId}::names::Profile`, include: { json: true } });
  const name = objects[0]?.json?.name;
  const next: Account = typeof name === "string" && NAME_RULE.test(name) ? { ...a, name, nameAt: Number(objects[0].json?.changed_ms) } : { ...a, name: null, nameAt: undefined };
  saveAccount(next);
  return next;
}

/** Take a first name or change it. The server pays the fee; the player's device signs. */
export async function setName(a: Account, name: string): Promise<Account> {
  if (!NAME_RULE.test(name)) throw new Error(SAYS["bad name"]);
  if (!DEPLOYMENT?.namesPackageId) throw new Error("Names are not open yet.");
  if (a.nameAt && Date.now() < a.nameAt + NAME_WAIT_MS) throw new Error(SAYS["too soon"]);
  const help = await ask<Sponsored>("name", { address: a.address, name });
  if (!help.data) throw new Error(SAYS[help.error ?? ""] ?? "Names cannot be saved right now. Try again later.");
  await sendSponsored(a, help.data, ["names::claim", "names::rename"], DEPLOYMENT.namesPackageId);
  return withName(a);
}
