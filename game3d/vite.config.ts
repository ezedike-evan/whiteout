import { defineConfig } from "vite";
import { sponsorDev } from "./server/dev.mjs";

// Port 5200 (5199 is the 2D game). NO_HMR=1 stops the dev server from reloading open pages when files
// change, which keeps headless test runs stable while code is being edited.
// base "./" makes the built game work from any folder of a static host (judges just click a link).
export default defineConfig({
  base: "./",
  // /api/sponsor while developing; on the live site it is netlify/functions/sponsor.mjs.
  plugins: [sponsorDev()],
  // allowedHosts: true lets tunnel URLs (localhost.run, ngrok, cloudflared) reach the server.
  server: { port: 5200, strictPort: true, host: true, allowedHosts: true, hmr: process.env.NO_HMR ? false : undefined },
  preview: { port: 5200, strictPort: true, host: true, allowedHosts: true },
  build: { target: "es2022", chunkSizeWarningLimit: 2000 },
});
