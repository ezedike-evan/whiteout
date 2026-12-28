# Submission sheet (CLAY Hackathon III)

Form: https://hackathon.lofitheyeti.com/ → **Submit Project**. The page gives no closing time, only our own note of
2026-12-31, so aim to send it by **2026-12-30**. It asks for team lead name, email and a contact handle first.

## Paste-ready

**Project title:** WHITEOUT: Territory Wars

**Description**

> The world froze. You are Lofi, and your Yeti fights beside you. WHITEOUT is a 3D action game where the map is the real
> world: 116 real places, from Victoria Falls to the Niger Delta oil spill. March on a place, win the fight yourself, then
> put workers in to clean it, run it and grow it, and hold it with your clan.
>
> Jarvis, your adviser, is an AI agent you can talk to. He sees your real base and clan, remembers what you tell him, and
> puts moves in front of you that you confirm with a fingerprint. Give him orders and he keeps watch while you are away: he
> sends help to a thin wall by himself, and the contract holds him to the limits you set.
>
> It runs in the browser, on a computer or a phone. An account is a fingerprint or a face: no wallet app, no seed phrase, no fees. Underneath, your
> base, troops, places and clan are objects you own on Sui, and the server replays every place fight before the result counts.

| Field | Value |
|---|---|
| Logo (1:1) | `docs/media/brand/logo-square.png` |
| GitHub | https://github.com/ezedike-evan/whiteout |
| Demo video | YouTube link, **to upload** (made, 3:19) |
| Website | https://yeti-whiteout.netlify.app/ |
| Docs | https://github.com/ezedike-evan/whiteout#readme |
| Package ID (testnet) | `0x51e20a88720f60c752789cc2d41073354e28278e7cb4f1639f7ccb4c13740a65` (territory, version 2; version 1 is `0x0f5d0c00c7a736f82187c3a8ae95b3177e4a2b4abe7b756fa91237af2e17e9a4`). Others are in the README |

## Demo video, 3:19

Made: 1080p, 60 frames a second, captions, the game's own music and sounds, no voice. The file is kept out of git; upload it
to YouTube and put the link above.

| Time | On screen |
|---|---|
| 0:00 | RIMEJAW rises, the fight |
| 0:13 | Title, landing page, a new account with a fingerprint and a name |
| 0:32 | World map, Victoria Falls, the Niger Delta spill |
| 0:55 | A player marches on the spill, fights for it, takes it |
| 1:29 | Cleaners trained and sent to work, the machine upgraded, the water clears |
| 1:45 | A second player takes the place |
| 2:05 | Jarvis reports it, troops go to a clanmate |
| 2:16 | Home: the village, the hold underneath, the scout tower |
| 2:41 | The same place in a Sui explorer |
| 2:48 | More places, RIMEJAW falls, web address |

How it was filmed, if anyone asks: frame by frame from the real game. The three-player story ran on Sui testnet with new
accounts. An automatic player does the fighting. Three things are staged: Lofi cannot be hurt in the RIMEJAW fight, the base
shows sample gold, cash and gems, and the higher machine levels at places are previews.

## Before pressing submit

- [ ] Play the live site once from a fresh browser: account, name, one place, one clan action
- [ ] Ask Jarvis something on the live site, from a computer and from a phone (needs the JARVIS_ and MEMWAL_ settings in Netlify)
- [ ] Mention Discord in the description only once the bot is connected, answers `/jarvis` and `@Jarvis`, and a new clan has got its channel
- [ ] Fee wallet above 1 testnet SUI (`cd game3d && node tools/sui-faucet.mjs` refills the admin wallet, not this one)
- [ ] The new look is live on the website: the video shows it, so push it before sharing the video
- [ ] Video on YouTube, opens in a private window
- [ ] README links and pictures load on GitHub
- [ ] Form confirmation email received
