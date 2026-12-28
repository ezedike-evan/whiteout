// Every /api route of the live site. The work is in server/api.ts; settings come from the site's environment variables.
import { handle } from "../../server/api";
import { blobStore } from "../store.mjs";

export default (req, context) => handle(req, process.env, { store: blobStore(), later: (work) => context.waitUntil(work) });

export const config = { path: "/api/*" };
