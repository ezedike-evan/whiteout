// Every five minutes Jarvis looks round for the players who gave him standing orders, and tells the clans' Discord
// channels what changed. The work is in server/orders.ts.
import { setup } from "../../server/api";
import { watch } from "../../server/orders";
import { blobStore } from "../store.mjs";

export default async () => {
  const c = setup(process.env);
  if (!c) return;
  const left = [];
  console.log(JSON.stringify(await watch(c, process.env, { store: blobStore(), later: (work) => left.push(work) })));
  await Promise.allSettled(left);
};

export const config = { schedule: "*/5 * * * *" };
