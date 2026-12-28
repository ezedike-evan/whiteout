// Calls to Discord itself, as the bot.

export type Env = Record<string, string | undefined>;
type Json = Record<string, any>;

export const discordOpen = (env: Env) => !!(env.DISCORD_APP_ID && env.DISCORD_PUBLIC_KEY && env.DISCORD_BOT_TOKEN);
/** Names come from players: never let one ping a channel, or carry a link or style. */
export const plain = (s: string) => s.replace(/[\\*_~`|<>@\[\]()#]/g, "").slice(0, 300);
/** A message that pings nobody, whatever is in it. */
export const say = (content: string, components: object[] = []) => ({ content: content.slice(0, 1900), components, allowed_mentions: { parse: [] as string[] } });
export type Said = ReturnType<typeof say>;

export async function reach(env: Env, method: string, path: string, body?: object): Promise<{ ok: boolean; status: number; data: Json }> {
  try {
    const r = await fetch(`${env.DISCORD_API || "https://discord.com/api/v10"}${path}`, {
      method,
      // An answer to a command carries its own pass in the path; everything else is the bot speaking.
      headers: { ...(body && { "content-type": "application/json" }), ...(!path.startsWith("/webhooks") && { authorization: `Bot ${env.DISCORD_BOT_TOKEN}` }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await r.json().catch(() => ({}))) as Json;
    if (!r.ok) console.error("discord:", method, path.split("/")[1], r.status, String(data.message ?? "").slice(0, 120));
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    console.error("discord:", method, path.split("/")[1], (e as Error).message);
    return { ok: false, status: 0, data: {} };
  }
}
