// Ask the testnet proof-of-work faucet to fund the deploy key: node tools/sui-faucet.mjs [payouts]
// One payout is 1 SUI. The puzzle takes a few minutes on a slow machine.
import { requestSuiFromFaucetV3 } from "@mysten/sui/faucet";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { NETWORK, RPC, wallet } from "./sui-key.mjs";

if (NETWORK !== "testnet") throw new Error("the faucet is for testnet only");
const address = wallet().toSuiAddress();
const wanted = Number(process.argv[2] ?? 1);
for (let paid = 0; paid < wanted; ) {
  try {
    const r = await requestSuiFromFaucetV3({ host: "https://faucet.testnet.sui.io", recipient: address, timeout: 900_000 });
    console.log("paid", r.amountMist, "MIST, tx", r.digest);
    paid++;
  } catch (e) {
    console.log("faucet:", e.status ?? "", e.message);
    if (!/timeout|429|retry|Too many|fetch failed/i.test(e.message)) throw e;
    await new Promise((ok) => setTimeout(ok, 30_000));
  }
}
const { balance } = await new SuiGrpcClient({ network: NETWORK, baseUrl: RPC }).getBalance({ owner: address });
console.log(address, "has", Number(balance.balance) / 1e9, "SUI");
