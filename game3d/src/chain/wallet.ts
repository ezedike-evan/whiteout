// The player's existing Sui wallet, used for one thing: showing that they hold a Mystic Yeti. It signs a plain message
// (no transaction, nothing is spent or moved). Loaded only when the player asks for it.

import { SuiGrpcClient } from "@mysten/sui/grpc";
import { toBase64 } from "@mysten/sui/utils";
import { getWallets, type WalletWithFeatures, type StandardConnectFeature, type SuiSignPersonalMessageFeature } from "@mysten/wallet-standard";
import { yetiMessage, yetisOf, type Yeti } from "./yetis";

type Wallet = WalletWithFeatures<StandardConnectFeature & SuiSignPersonalMessageFeature>;

const suiWallets = () => getWallets().get().filter((w): w is Wallet => "standard:connect" in w.features && "sui:signPersonalMessage" in w.features);

export const walletNames = () => suiWallets().map((w) => w.name);

export interface Holding {
  wallet: string;
  signature: string;
  yetis: Yeti[];
}

/** Connect, sign, and look up the Yetis on mainnet (they exist only there, whichever network the game runs on). */
export async function readHolding(name: string, player: string): Promise<Holding> {
  const w = suiWallets().find((x) => x.name === name);
  if (!w) throw new Error("That wallet is no longer there.");
  const { accounts } = await w.features["standard:connect"].connect();
  const account = accounts[0];
  if (!account) throw new Error("The wallet shared no account.");
  const message = yetiMessage(player);
  const signed = await w.features["sui:signPersonalMessage"].signPersonalMessage({ message, account });
  if (signed.bytes !== toBase64(message)) throw new Error("The wallet signed something else.");
  const client = new SuiGrpcClient({ network: "mainnet", baseUrl: "https://fullnode.mainnet.sui.io:443" });
  return { wallet: account.address, signature: signed.signature, yetis: await yetisOf(client, account.address) };
}
