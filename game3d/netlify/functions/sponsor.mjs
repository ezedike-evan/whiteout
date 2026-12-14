// The live site's /api/sponsor. Needs SUI_SPONSOR_KEY in the Netlify site's environment variables; without it this
// answers 503 and the game asks the player to pay the (tiny) fee themselves. See server/sponsor.mjs.
import { sponsorRecruit } from "../../server/sponsor.mjs";

export default async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  let address;
  try {
    ({ address } = await req.json());
  } catch {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  const network = process.env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet";
  const r = await sponsorRecruit(address, { network, secretKey: process.env.SUI_SPONSOR_KEY });
  return Response.json(r.body, { status: r.status });
};

export const config = { path: "/api/sponsor" };
