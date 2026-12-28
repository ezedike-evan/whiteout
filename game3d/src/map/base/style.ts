// The base's screen furniture in the game's own HUD look: Lilita One headings, navy panels (#0d1124, #14182b, #1b2244), snow text,
// mist for small print, ONE accent (gold #ffd166), 12 px corners, dark ink on gold buttons that press down.
//
// The layer `.bv` sits over the picture (it is moved onto the 16:9 stage by Base.ts). On a tall window (a phone held upright) the stage
// is a strip in the middle and the places bar and the card sit below it, so nothing covers the picture.

export const CSS = `
.bv { --night:#0d1124; --navy:#14182b; --deep:#1b2244; --line:#3a4673; --gold:#ffd166; --snow:#f4f8ff; --mist:#bfd3f3; --ice:#8fd3ff; --r:12px;
  position:fixed; z-index:15; left:0; top:0; width:100vw; height:100vh; pointer-events:none; color:var(--snow); font:600 15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif; letter-spacing:0; }
.bv * { box-sizing:border-box; }
.bv .game, .bv .btn, .bv .big, .bv h2 { font-family:var(--game-font,"Lilita One"),system-ui,sans-serif; font-weight:400; letter-spacing:.03em; }
.bv button { font:inherit; color:inherit; cursor:pointer; }
.bv :focus-visible { outline:3px solid var(--gold); outline-offset:3px; }
.bv .in { transition:opacity .45s cubic-bezier(.16,1,.3,1), transform .5s cubic-bezier(.16,1,.3,1), visibility 0s; }
.bv[data-layer="map"] .base-only, .bv[data-busy="1"] .calm { opacity:0; visibility:hidden; pointer-events:none; transform:translateY(12px); transition:opacity .45s cubic-bezier(.16,1,.3,1), transform .5s cubic-bezier(.16,1,.3,1), visibility 0s .45s; }
.bv:not([data-layer="hold"]) .hold-only { opacity:0; visibility:hidden; pointer-events:none; }

/* The box over the 16:9 picture; Base.ts sets its position and size from the stage. Everything below is placed inside it. */
.bv .st { position:absolute; left:0; top:0; width:100%; height:100%; }

/* Gold, cash and gems */
.bv .chips { position:absolute; left:14px; top:12px; display:flex; gap:8px; pointer-events:none; }
.bv .chip { display:inline-flex; align-items:center; gap:8px; min-height:38px; padding:0 14px; border-radius:var(--r); background:rgb(13 17 36 / .86); border:2px solid var(--night); box-shadow:0 4px 0 var(--night); font:400 20px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; white-space:nowrap; }
.bv .chip .ico { width:14px; height:14px; border-radius:50%; background:var(--gold); box-shadow:inset 0 -3px 0 rgb(0 0 0 / .2); flex:none; }
.bv .chip.cash .ico { border-radius:3px; width:17px; height:11px; background:var(--mist); }
.bv .chip.gems .ico { border-radius:2px; background:var(--ice); transform:rotate(45deg) scale(.82); }
.bv .chip.gold { color:var(--gold); }

/* Buttons */
.bv .btn { display:inline-flex; align-items:center; justify-content:center; min-height:44px; padding:0 18px; border:2px solid var(--night); border-radius:var(--r); font-size:19px; white-space:nowrap; box-shadow:0 5px 0 var(--night); transition:transform .12s, box-shadow .12s, filter .2s; pointer-events:auto; }
.bv .btn:hover { filter:brightness(1.08); transform:translateY(-1px); box-shadow:0 6px 0 var(--night); }
.bv .btn:active { transform:translateY(4px); box-shadow:0 1px 0 var(--night); }
.bv .btn.gold { background:var(--gold); color:var(--navy); }
.bv .btn.line { background:var(--deep); color:var(--snow); }
.bv .btn:disabled { filter:saturate(.3) brightness(.8); cursor:default; transform:none; box-shadow:0 5px 0 var(--night); }
.bv .btn.wide { width:100%; margin-top:8px; white-space:normal; text-align:center; line-height:1.15; padding:9px 14px; }

/* The places bar */
.bv .bar { position:absolute; left:50%; bottom:16px; transform:translateX(-50%); display:flex; gap:6px; max-width:calc(100% - 20px); padding:7px; border-radius:16px; background:rgb(13 17 36 / .88); border:2px solid var(--night); box-shadow:0 6px 0 var(--night); pointer-events:auto; }
.bv .bar button { min-height:40px; padding:0 11px; border-radius:var(--r); border:2px solid var(--line); background:transparent; color:var(--mist); font:400 16px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; white-space:nowrap; transition:transform .12s, border-color .2s, color .2s, background .2s; }
.bv .bar button em { font:700 11px system-ui,sans-serif; font-style:normal; color:#8d9bc4; margin-right:6px; letter-spacing:0; }
.bv .bar button:hover { border-color:var(--gold); color:var(--snow); }
.bv .bar button:active { transform:translateY(2px); }
.bv .bar button[aria-pressed="true"] { background:var(--gold); border-color:var(--gold); color:var(--navy); }
.bv .bar button[aria-pressed="true"] em { color:var(--navy); }
.bv .bar .sep { width:2px; background:var(--line); margin:6px 2px; border-radius:2px; flex:none; }
.bv .bar .home { color:var(--gold); border-color:var(--gold); display:none; }

/* Tags that ride on things in the world */
.bv .tags { position:absolute; inset:0; overflow:hidden; pointer-events:none; }
.bv .tag { position:absolute; left:0; top:0; translate:-50% -50%; padding:3px 10px; border-radius:10px; background:rgb(13 17 36 / .88); border:2px solid var(--night); color:var(--snow); font:400 16px/1.25 var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; white-space:nowrap; box-shadow:0 3px 0 var(--night); text-align:center; will-change:transform; }
.bv .tag small { display:block; font:600 12px system-ui,sans-serif; color:var(--mist); letter-spacing:0; }
.bv .tag.gold { color:var(--gold); }
.bv .tag.dim { color:#8d9bc4; border-style:dashed; border-color:var(--line); }
.bv .tag.spot { pointer-events:auto; cursor:pointer; min-height:32px; font-size:17px; transition:background .2s, color .2s, scale .15s; }
.bv .tag.spot:hover { background:var(--gold); color:var(--navy); scale:1.06; }
.bv .tag.spot:hover small { color:var(--navy); }
.bv .tag.out { visibility:hidden; }

/* The card */
.bv .card { position:absolute; left:14px; top:64px; width:min(380px, calc(100% - 28px)); max-height:calc(100% - 150px); overflow:auto; padding:14px 16px 12px; border-radius:var(--r); background:var(--night); border:3px solid var(--gold); box-shadow:0 18px 60px rgb(4 6 18 / .6); pointer-events:auto; user-select:text; touch-action:pan-y; scrollbar-width:thin; }
.bv .card.off { opacity:0; visibility:hidden; pointer-events:none; transition:opacity .3s, visibility 0s .3s; }
.bv .card h2 { margin:0; font-size:24px; color:var(--gold); text-shadow:0 2px 0 var(--navy); }
.bv .card .head { display:flex; align-items:center; justify-content:space-between; gap:10px; }
.bv .card .fold { display:none; min-height:30px; padding:0 12px; border-radius:10px; border:2px solid var(--line); background:transparent; color:var(--mist); font:600 13px system-ui,sans-serif; }
.bv .card .big { font-size:32px; line-height:1; color:var(--snow); margin:10px 0 8px; }
.bv .card .sub { font:600 14px/1.45 system-ui,sans-serif; color:var(--mist); letter-spacing:0; margin:0 0 10px; max-width:60ch; }
.bv .card .sub b { color:var(--snow); }
.bv .card .stats, .bv .card .powers { display:grid; grid-template-columns:repeat(2,1fr); gap:8px; margin:12px 0; }
.bv .card .stat { padding:8px 10px; border-radius:var(--r); background:#151b38; }
.bv .card .stat span { display:block; font:600 12px/1.3 system-ui,sans-serif; color:#9fb0d4; letter-spacing:0; }
.bv .card .stat strong { font:400 22px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; display:block; }
.bv .card .powers .stat strong { font-size:17px; }
.bv .card .stat.mine { background:#2a2f4f; box-shadow:inset 0 0 0 2px var(--gold); }
.bv .card .runs { list-style:none; display:grid; gap:6px; margin:8px 0 4px; padding:0; }
.bv .card .runs li { display:grid; grid-template-columns:50px 78px 1fr; gap:8px; font:600 14px/1.25 system-ui,sans-serif; letter-spacing:0; }
.bv .card .runs .w { color:var(--gold); } .bv .card .runs .l { color:#ff8a96; } .bv .card .runs .r { color:var(--mist); }
.bv .card .msg { min-height:18px; margin-top:8px; font:700 14px/1.3 system-ui,sans-serif; color:var(--gold); letter-spacing:0; }
.bv .card .close { margin-top:6px; background:none; border:0; color:var(--mist); font:600 13px system-ui,sans-serif; padding:6px 0; letter-spacing:0; }
.bv .card .close:hover { color:var(--snow); }
.bv .card code { font:600 13px/1.5 ui-monospace,monospace; color:var(--snow); word-break:break-all; user-select:all; }
.bv .card .row { display:flex; flex-wrap:wrap; gap:8px; margin:8px 0; }
.bv .card .act, .bv .card .alt { padding:0 16px; min-height:44px; border-radius:var(--r); font:400 18px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; transition:transform .12s, box-shadow .12s, filter .2s; }
.bv .card .act { border:2px solid var(--night); background:var(--gold); color:var(--navy); box-shadow:0 5px 0 var(--night); }
.bv .card .act:hover:not(:disabled) { filter:brightness(1.08); }
.bv .card .act:active:not(:disabled) { transform:translateY(4px); box-shadow:0 1px 0 var(--night); }
.bv .card .alt { border:2px solid var(--line); background:transparent; color:var(--snow); }
.bv .card .alt:hover:not(:disabled) { border-color:var(--gold); }
.bv .card .act:disabled, .bv .card .alt:disabled { filter:saturate(.3) brightness(.8); cursor:default; }
.bv .card .tabs { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0 2px; }
.bv .card .tabs button { min-height:32px; padding:0 10px; border-radius:10px; border:2px solid var(--line); background:transparent; color:var(--mist); font:400 15px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; }
.bv .card .tabs button[aria-pressed="true"] { background:var(--gold); border-color:var(--gold); color:var(--navy); }
.bv .card .tabs button.soon { color:#8d9bc4; border-style:dashed; }
.bv .card .tabs button.soon[aria-pressed="true"] { color:var(--navy); border-style:solid; }
.bv .card .prog { height:14px; border-radius:8px; background:#151b38; border:2px solid var(--night); overflow:hidden; margin:6px 0 4px; }
.bv .card .prog i { display:block; height:100%; width:0; background:var(--gold); border-radius:6px; }
.bv .card .row2 { display:flex; justify-content:space-between; font:600 13px system-ui,sans-serif; color:var(--mist); letter-spacing:0; }
.bv .card .quote { font:400 22px/1.2 var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; color:var(--snow); margin:8px 0; }
.bv .card .quote b { color:var(--gold); font-weight:400; }
.bv .card .kick { font:700 12px system-ui,sans-serif; color:var(--gold); letter-spacing:.08em; text-transform:uppercase; margin-top:10px; }
.bv .card .sw { display:flex; align-items:center; gap:10px; margin:12px 0 4px; padding:8px 10px; border-radius:var(--r); background:#151b38; cursor:pointer; user-select:none; }
.bv .card .sw input { position:absolute; opacity:0; width:1px; height:1px; }
.bv .card .sw i { position:relative; flex:none; width:42px; height:24px; border-radius:14px; background:var(--deep); border:2px solid var(--line); transition:background .2s, border-color .2s; }
.bv .card .sw i::after { content:""; position:absolute; left:2px; top:2px; width:16px; height:16px; border-radius:50%; background:var(--mist); transition:transform .2s, background .2s; }
.bv .card .sw input:checked + i { background:var(--gold); border-color:var(--gold); }
.bv .card .sw input:checked + i::after { transform:translateX(18px); background:var(--navy); }
.bv .card .sw input:focus-visible + i { outline:3px solid var(--gold); outline-offset:3px; }
.bv .card .sw span { font:600 15px system-ui,sans-serif; color:var(--snow); letter-spacing:0; }
.bv .card .fine { font:600 12px/1.4 system-ui,sans-serif; color:#9fb0d4; letter-spacing:0; margin:6px 0 0; }
.bv .card .prog.stock i { background:var(--gold); transition:width .6s; }
.bv .card .prog.stock.low i { background:#ff8a96; }
.bv .card .banks { display:grid; gap:6px; margin:10px 0; }
.bv .card .bank { display:grid; grid-template-columns:16px 1fr auto; align-items:center; gap:10px; padding:7px 10px; border-radius:var(--r); background:#151b38; }
.bv .card .bank.locked { opacity:.55; }
.bv .card .bank span.d { width:12px; height:12px; border-radius:50%; background:var(--gold); }
.bv .card .bank.cash span.d { border-radius:3px; background:var(--mist); }
.bv .card .bank.gems span.d { border-radius:2px; background:var(--ice); transform:rotate(45deg) scale(.85); }
.bv .card .bank.locked span.d { background:#46517f; }
.bv .card .bank b { font:400 20px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; }
.bv .card .bank em { font:600 12px system-ui,sans-serif; font-style:normal; color:#9fb0d4; letter-spacing:0; display:block; }

/* Where is the base: a pill that points at it, and turns into an arrow on the edge of the picture when it is out of view */
.bv .ptr { position:absolute; left:0; top:0; display:grid; justify-items:center; gap:4px; will-change:transform; transition:opacity .3s; pointer-events:none; }
.bv .ptr b { font:400 20px var(--game-font,"Lilita One"),system-ui,sans-serif; letter-spacing:.03em; padding:4px 12px; border-radius:var(--r); background:var(--gold); color:var(--navy); border:2px solid var(--night); box-shadow:0 4px 0 var(--night); white-space:nowrap; }
.bv .ptr i { display:block; width:0; height:0; border-left:11px solid transparent; border-right:11px solid transparent; border-top:16px solid var(--gold); filter:drop-shadow(0 3px 0 var(--night)); }
.bv .ptr.edge { transform-origin:0 0; }
.bv .ptr.hide { opacity:0; }

/* A tall window (a phone held upright): the stage is a strip, and the bar and the card sit below it. */
.bv.tall .chips { left:6px; top:6px; gap:5px; }
.bv.tall .chip { min-height:26px; padding:0 8px; font-size:14px; gap:5px; }
.bv.tall .tag { font-size:12px; padding:1px 6px; }
.bv.tall .tag small { font-size:10px; }
.bv.tall .tag.spot { min-height:24px; font-size:12px; }
.bv.tall .bar { position:absolute; left:0; right:0; top:calc(100% + 8px); bottom:auto; transform:none; max-width:none; overflow-x:auto; border-radius:12px; scrollbar-width:none; }
.bv.tall .bar button { padding:0 10px; font-size:15px; }
.bv.tall .bar button em { display:none; }
.bv.tall .bar .home { display:inline-block; }
.bv.tall .card { left:0; right:0; width:auto; top:calc(100% + 66px); max-height:calc(100vh - var(--sb) - 74px); border-width:2px; padding:10px 12px 10px; }
.bv.tall .card .fold { display:inline-block; }
.bv.tall .card .big { font-size:26px; margin:6px 0; }
.bv.tall .card .stats { grid-template-columns:repeat(4,1fr); }
.bv.tall .card .stat strong { font-size:18px; }
.bv.tall .card.folded > :not(.head) { display:none; }
.bv.tall .ptr b { font-size:14px; padding:2px 8px; }

.bv-fade { position:fixed; inset:0; z-index:14; background:#0d1124; opacity:0; pointer-events:none; transition:opacity .38s; }
@media (prefers-reduced-motion: reduce) { .bv .in, .bv .tag, .bv-fade { transition-duration:.01s !important; } }
`;
