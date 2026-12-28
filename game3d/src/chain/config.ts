// Which Sui network this build talks to, and the little that can be known without loading the Sui SDK.
//
// VITE_SUI_NETWORK is the one switch: unset or "testnet" means testnet; "mainnet" means mainnet. Set it in game3d/.env
// for local work and in the Netlify site's environment variables for the live site. Contract addresses per network are
// in deployments.json, written by tools/sui-publish.mjs; a network with none shows Commanders as "not open yet".

import deployments from "./deployments.json";

export type Network = "testnet" | "mainnet";
export interface Deployment {
  packageId: string;
  collectionId: string;
  recordsId: string;
  /** The player-name contract (tools/sui-publish-names.mjs). */
  namesPackageId?: string;
  namesId?: string;
  /** Bases, troops, places and clans (tools/sui-publish-territory.mjs). */
  territory?: { packageId: string; originalId?: string; configId: string; bookId?: string; places: Record<string, string> };
}

export const NETWORK: Network = import.meta.env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet";
export const DEPLOYMENT: Deployment | null = (deployments as Record<Network, Deployment | null>)[NETWORK];
export const RPC = `https://fullnode.${NETWORK}.sui.io:443`;
/** The game's server routes (server/api.ts). */
export const API = "/api";

/** The player's account as remembered in this browser. Only public things: the key never leaves their device. */
export interface Account {
  publicKey: string;
  credentialId?: string;
  address: string;
  /** What the player is called: null when they have none, undefined when not yet looked up. */
  name?: string | null;
  /** When the name last changed (ms); it may change again 30 days later. */
  nameAt?: number;
}

const KEY = "whiteout.account";
/** Fired on the window when someone signs in or out. */
export const ACCOUNT_EVENT = "whiteout-account";

export function loadAccount(): Account | null {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return a && typeof a.publicKey === "string" && /^0x[0-9a-f]{64}$/.test(a.address) ? a : null;
  } catch {
    return null;
  }
}

export function saveAccount(a: Account | null) {
  try {
    if (a) localStorage.setItem(KEY, JSON.stringify(a));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage blocked: the account is recovered from the passkey next time */
  }
  window.dispatchEvent(new Event(ACCOUNT_EVENT));
}
