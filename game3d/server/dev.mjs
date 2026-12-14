// The /api routes on the local dev server, so everything works without deploying. Settings come from the environment or
// game3d/.env; without SUI_SPONSOR_KEY it uses the fee key that tools/sui-publish.mjs made in ~/.config/whiteout-deploy.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { loadEnv } from "vite";

export function sponsorDev() {
  let env = {};
  return {
    name: "whiteout-api",
    apply: "serve",
    configResolved(config) {
      env = { ...loadEnv(config.mode, config.envDir || config.root, ""), ...process.env };
      const network = env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet";
      const file = join(homedir(), ".config", "whiteout-deploy", `${network}-sponsor.key`);
      if (!env.SUI_SPONSOR_KEY && existsSync(file)) env.SUI_SPONSOR_KEY = readFileSync(file, "utf8").trim();
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const chunks = [];
          let size = 0;
          for await (const chunk of req) {
            size += chunk.length;
            if (size > 1_000_000) throw new Error("too big");
            chunks.push(chunk);
          }
          const { handle } = await server.ssrLoadModule("/server/api.ts");
          const request = new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method,
            headers: req.headers,
            body: req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks),
          });
          const out = await handle(request, env);
          res.statusCode = out.status;
          res.setHeader("content-type", out.headers.get("content-type") ?? "application/json");
          res.end(await out.text());
        } catch (e) {
          server.config.logger.error(String(e.stack ?? e));
          res.statusCode = 500;
          res.end('{"error":"server error"}');
        }
      });
    },
  };
}
