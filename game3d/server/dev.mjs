// /api/sponsor on the local dev server, so recruiting works without deploying. Reads SUI_SPONSOR_KEY, or the fee key
// that tools/sui-publish.mjs made in ~/.config/whiteout-deploy.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { sponsorRecruit } from "./sponsor.mjs";

export function sponsorDev() {
  let network = "testnet";
  return {
    name: "whiteout-sponsor",
    apply: "serve",
    configResolved(config) {
      if (config.env.VITE_SUI_NETWORK === "mainnet") network = "mainnet";
    },
    configureServer(server) {
      server.middlewares.use("/api/sponsor", async (req, res) => {
        const send = (status, body) => {
          res.statusCode = status;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        if (req.method !== "POST") return send(405, { error: "POST only" });
        let raw = "";
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 1000) return send(413, { error: "too big" });
        }
        const file = join(homedir(), ".config", "whiteout-deploy", `${network}-sponsor.key`);
        const secretKey = process.env.SUI_SPONSOR_KEY ?? (existsSync(file) ? readFileSync(file, "utf8").trim() : undefined);
        try {
          const r = await sponsorRecruit(JSON.parse(raw).address, { network, secretKey });
          send(r.status, r.body);
        } catch {
          send(400, { error: "bad request" });
        }
      });
    },
  };
}
