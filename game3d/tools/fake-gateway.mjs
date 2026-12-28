// Discord's live connection, played on this computer, for the checks of server/listen.mjs: just enough of WebSocket to
// send and receive short text messages.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

export async function gateway({ beat = 400, token = "bot" } = {}) {
  const server = createServer();
  const g = { got: [], open: 0, socket: null, mute: false, url: "" };
  g.send = (o) => {
    const b = Buffer.from(JSON.stringify(o));
    const head = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]);
    g.socket.write(Buffer.concat([head, b]));
  };
  let s = 0;
  g.event = (t, d) => g.send({ op: 0, t, s: ++s, d });
  g.drop = () => g.socket.destroy();
  g.shut = (code) => g.socket.write(Buffer.from([0x88, 2, code >> 8, code & 255]));
  server.on("upgrade", (req, socket) => {
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    g.socket = socket;
    g.open++;
    socket.on("error", () => {});
    let left = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      left = Buffer.concat([left, chunk]);
      for (;;) {
        if (left.length < 2) return;
        let n = left[1] & 127;
        let at = 2;
        if (n === 126) (n = left.readUInt16BE(2)), (at = 4);
        if (left.length < at + 4 + n) return;
        const mask = left.subarray(at, at + 4);
        const body = Buffer.from(left.subarray(at + 4, at + 4 + n).map((x, i) => x ^ mask[i % 4]));
        const op = left[0] & 15;
        left = left.subarray(at + 4 + n);
        if (op === 8) return void socket.end();
        if (op !== 1) continue;
        const m = JSON.parse(body);
        g.got.push(m);
        if (m.op === 1 && !g.mute) g.send({ op: 11 });
        if (m.op === 2) {
          if (m.d.token !== token) return g.shut(4004);
          g.event("READY", { user: { id: "42" }, session_id: "s1", resume_gateway_url: g.url });
          g.event("GUILD_CREATE", { id: "600", roles: [{ id: "601", tags: { bot_id: "42" } }, { id: "602" }] });
        }
        if (m.op === 6) g.event("RESUMED", {});
      }
    });
    g.send({ op: 10, d: { heartbeat_interval: beat } });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  g.url = `ws://127.0.0.1:${server.address().port}`;
  g.close = () => (g.socket?.destroy(), server.close());
  return g;
}
