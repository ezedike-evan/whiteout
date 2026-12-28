// The /api routes on the local dev server, so everything works without deploying. Settings come from the environment or
// game3d/.env; without SUI_SPONSOR_KEY it uses the fee key that tools/sui-publish.mjs made in ~/.config/whiteout-deploy.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { loadEnv } from "vite";

/** What Netlify Blobs does on the live site, in one file. */
function fileStore(file) {
  const read = () => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  const write = (all) => (mkdirSync(dirname(file), { recursive: true }), writeFileSync(file, JSON.stringify(all)));
  return {
    get: async (key) => read()[key] ?? null,
    set: async (key, value) => write({ ...read(), [key]: value }),
    claim: async (key, value) => {
      const all = read();
      if (key in all) return false;
      write({ ...all, [key]: value });
      return true;
    },
    remove: async (key) => {
      const all = read();
      delete all[key];
      write(all);
    },
    list: async (prefix) => Object.keys(read()).filter((k) => k.startsWith(prefix)),
  };
}

export function sponsorDev() {
  let env = {};
  const host = { store: fileStore("node_modules/.cache/whiteout-store.json"), later: (work) => void work.catch((e) => console.error(e)) };
  return {
    name: "whiteout-api",
    apply: "serve",
    configResolved(config) {
      env = { ...loadEnv(config.mode, config.envDir || config.root, ""), ...process.env };
      const network = env.VITE_SUI_NETWORK === "mainnet" ? "mainnet" : "testnet";
      const file = join(homedir(), ".config", "whiteout-deploy", `${network}-sponsor.key`);
      if (!env.SUI_SPONSOR_KEY && existsSync(file)) env.SUI_SPONSOR_KEY = readFileSync(file, "utf8").trim();
      // Jarvis's memory account, made by tools/memwal-setup.mjs.
      const memwal = join(homedir(), ".config", "whiteout-deploy", `${network}-memwal.json`);
      if (!env.MEMWAL_PRIVATE_KEY && existsSync(memwal)) {
        const m = JSON.parse(readFileSync(memwal, "utf8"));
        env.MEMWAL_ACCOUNT_ID = m.accountId;
        env.MEMWAL_PRIVATE_KEY = m.key;
      }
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
          const out = await handle(request, env, host);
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
