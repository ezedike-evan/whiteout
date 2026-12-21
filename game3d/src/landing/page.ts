// The landing page: what the bare address shows. One full screen with no scrolling: the living world behind, the
// words for each place, the account card that stays put, and the buttons that move along.

import beasts from "./beasts.webp";
import "./landing.css";
import { AccountPanel } from "../ui/account";

const PLACES = [
  { button: "The gate", head: `The mountain froze. <span>Take it back.</span>`, line: "Drive your convoy to the caves, fight beside your Yeti, and call the archers when it counts." },
  { button: "Your Yeti", head: "You're Lofi. Meet your Yeti.", line: "It fights beside you, throws you into the fight, and shouts when the boss is open." },
  { button: "The road", head: "Pack the trucks.", line: "Thirty soldiers to start. Drive them across the snow to any cave you can see." },
  { button: "The volley", head: "Call the volley.", line: "Land your hits, fill the meter, and the archers fire when you say." },
];

export async function startLanding() {
  const root = document.createElement("div");
  root.className = "lp";
  root.style.backgroundImage = `url(${beasts})`;
  root.innerHTML = `
    <canvas class="lp-world" aria-label="A frozen mountain country with Lofi, his Yeti and the snow beasts"></canvas>
    <div class="lp-shade"></div>
    <span class="lp-brand">WHITEOUT</span>
    <a class="lp-more" href="?play">Chapter 1 and 2 players</a>
    <main>${PLACES.map((p, i) => `<section class="lp-panel${i ? "" : " on"}" data-panel><${i ? "h2" : "h1"}>${p.head}</${i ? "h2" : "h1"}><p>${p.line}</p></section>`).join("")}</main>
    <aside class="lp-card" aria-label="Your account"></aside>
    <nav class="lp-trail" aria-label="Places">
      <button type="button" data-prev aria-label="Previous place">&larr;</button>
      ${PLACES.map((p, i) => `<button type="button" data-go data-short="${i + 1}" aria-current="${!i}">${p.button}</button>`).join("")}
      <button type="button" data-next aria-label="Next place">&rarr;</button>
    </nav>`;
  document.getElementById("app")?.remove();
  document.body.append(root);
  new AccountPanel(root.querySelector<HTMLElement>(".lp-card")!);

  // The words and the card are up already; the world takes a moment to build, so let them paint first.
  await new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done, 20)));
  const canvas = root.querySelector("canvas")!;
  try {
    const { startWorld } = await import("./world");
    (window as unknown as { landing: unknown }).landing = startWorld(root, canvas);
    root.classList.add("live");
  } catch (e) {
    // No 3D here: the picture stays, and signing in and playing still work.
    console.error(e);
    canvas.remove();
    root.querySelector(".lp-trail")!.remove();
  }
}
