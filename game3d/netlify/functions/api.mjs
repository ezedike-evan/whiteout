// Every /api route of the live site. The work is in server/api.ts; settings come from the site's environment variables.
import { handle } from "../../server/api";

export default (req) => handle(req, process.env);

export const config = { path: "/api/*" };
