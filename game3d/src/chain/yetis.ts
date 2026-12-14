// Mystic Yetis (the 5,555 collection that already exists on Sui mainnet) can lead the convoy too. Owners keep their Yeti
// where it is; the game only reads which ones a wallet holds. Used by the browser and by the server's check.

import type { SuiGrpcClient } from "@mysten/sui/grpc";

export const YETI_TYPE = "0xb07b09b016d28f989b6adda8069096da0c0a0ff6490f6e0866858c023b061bee::mystic_yeti::MysticYeti";
/** A kiosk is opened with one of these; marketplaces keep Yetis inside kiosks, not loose in a wallet. */
const CAPS = ["0x2::kiosk::KioskOwnerCap", "0x0cb4bcc0560340eb1a1b929cabe56b33fc6449820ec8c1980d69bb98b649b802::personal_kiosk::PersonalKioskCap"];
const PAGES = 10;

export interface Yeti {
  id: string;
  number: number;
}

/** What the wallet signs to say "my Yetis lead this account". */
export const yetiMessage = (player: string) => new TextEncoder().encode(`WHITEOUT: the Mystic Yetis in this wallet lead the expedition of ${player}`);

async function pages<T>(get: (cursor: string | null) => Promise<{ items: T[]; next: string | null }>): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | null = null;
  for (let i = 0; i < PAGES; i++) {
    const r: { items: T[]; next: string | null } = await get(cursor);
    out.push(...r.items);
    if (!r.next) break;
    cursor = r.next;
  }
  return out;
}

export async function yetisOf(client: SuiGrpcClient, owner: string): Promise<Yeti[]> {
  const kiosks = new Set<string>();
  for (const type of CAPS) {
    const caps = await pages(async (cursor) => {
      const r = await client.listOwnedObjects({ owner, type, cursor, include: { json: true } });
      return { items: r.objects, next: r.hasNextPage ? r.cursor : null };
    });
    for (const c of caps) {
      const json = c.json as { for?: string; cap?: { for?: string } } | null;
      const id = json?.for ?? json?.cap?.for;
      if (id) kiosks.add(id);
    }
  }
  const ids: string[] = [];
  for (const parentId of kiosks) {
    const fields = await pages(async (cursor) => {
      const r = await client.listDynamicFields({ parentId, cursor });
      return { items: r.dynamicFields, next: r.hasNextPage ? r.cursor : null };
    });
    for (const f of fields) if (f.$kind === "DynamicObject" && f.name.type.includes("kiosk::Item")) ids.push(f.childId);
  }
  const found: Yeti[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const { objects } = await client.getObjects({ objectIds: ids.slice(i, i + 50), include: { json: true } });
    for (const o of objects) {
      if (o instanceof Error || o.type !== YETI_TYPE) continue;
      const number = Number(o.json?.number);
      if (Number.isInteger(number) && number > 0) found.push({ id: o.objectId, number });
    }
  }
  return found.sort((a, b) => a.number - b.number);
}
