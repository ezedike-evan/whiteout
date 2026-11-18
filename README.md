# WHITEOUT

A curse froze the mountain. You are **Lofi**, and at your side is your **Yeti**, a partner that fights with you,
throws you into the fight, and shouts when the boss is wide open.

An action game for **CLAY Hackathon III** (Lofi the Yeti × Sui). Chapter 1: three waves on a frozen mountain pass,
then **RIMEJAW, Keeper of the Frozen Pass**.

![RIMEJAW broken and stunned](docs/media/3d/16-boss-broken-stun.png)

## Play it

Needs Node 20+ and a browser with graphics acceleration on (Chrome or Edge recommended).

```
cd game3d
npm install
npm run dev
```

Open http://localhost:5200. Click the game so the mouse can turn the camera.

| Action | Gamepad | Keyboard / mouse |
|---|---|---|
| Move | Left stick | WASD |
| Look | Right stick | Mouse (or arrow keys) |
| Attack (3-hit combo) | X | Left click / J |
| Heavy | Y | Right click / K |
| Dodge roll | A | Space |
| Yeti throws you | RB | E |
| Yeti order (attack / guard / follow) | LB | Q |
| First / third person | L3 | C |
| Lock on | R3 | Tab |
| Pause | START | Esc |

Shortcuts: `?boss` jumps to RIMEJAW, `?wave=3` starts at wave 3, `?fps` shows the frame rate.

## What's in here

| Folder | What |
|---|---|
| `game3d/` | The game: 3D, Three.js + TypeScript + Vite. Every model and animation is built in code. |
| `game/` | The original 2D version (Phaser), kept as the gameplay reference. `npm run dev` → http://localhost:5199 |
| `docs/` | Game design, the 3D build spec, screenshots. |
| `tools/` | Small headless-browser helper used for testing. |

More detail: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md) and [docs/3D_SPEC.md](docs/3D_SPEC.md).
