// Every five minutes Jarvis looks round for the players who gave him standing orders, and tells the clans' Discord
// channels what changed. The work is in server/orders.ts.
import { setup } from "../../server/api";
import { watch } from "../../server/orders";
import { blobStore } from "../store.mjs";

/** The listener's free host sleeps when nobody visits it (render.yaml). */
async function visit(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) console.error("listener:", r.status);
  } catch (e) {
    console.error("listener:", e.message);
  }
}

export default async () => {
  const left = process.env.LISTENER_URL ? [visit(process.env.LISTENER_URL)] : [];
  const c = setup(process.env);
  if (!c) return void (await Promise.allSettled(left));
  console.log(JSON.stringify(await watch(c, process.env, { store: blobStore(), later: (work) => left.push(work) })));
  await Promise.allSettled(left);
};

export const config = { schedule: "*/5 * * * *" };
