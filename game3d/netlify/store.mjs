// The server's small store (server/store.ts) on Netlify Blobs. The site needs no setup for it.
import { getStore } from "@netlify/blobs";

export function blobStore() {
  // Strong: a name linked a moment ago must be there for the next command.
  const s = getStore({ name: "whiteout", consistency: "strong" });
  return {
    get: (key) => s.get(key, { type: "json" }),
    set: async (key, value) => void (await s.setJSON(key, value)),
    claim: async (key, value) => (await s.setJSON(key, value, { onlyIfNew: true })).modified,
    remove: (key) => s.delete(key),
    list: async (prefix) => (await s.list({ prefix })).blobs.map((b) => b.key),
  };
}
