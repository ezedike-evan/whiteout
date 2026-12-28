// The little the server must remember that does not belong on a public chain: which Discord user is which player, which
// channels a clan's news goes to, and what was last reported there. On the live site it is Netlify Blobs
// (netlify/functions), on the dev server a file (server/dev.mjs), in the checks a Map.

export interface Store {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
  /** Write only if nothing is there yet; says whether it did. */
  claim(key: string, value: unknown): Promise<boolean>;
  remove(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export interface Host {
  store: Store | null;
  /** Keep running for this after the answer has been sent. */
  later(work: Promise<unknown>): void;
}
export const noStore: Host = { store: null, later: () => {} };
