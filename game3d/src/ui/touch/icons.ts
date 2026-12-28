// One set of solid icons for the touch controls and Jarvis, 48 x 48, drawn for this game.
const S = (b: string) => `<svg viewBox="0 0 48 48" aria-hidden="true" fill="currentColor">${b}</svg>`;
export const I = {
  hit: S(`<rect x="8" y="11" width="8.4" height="17" rx="4.2"/><rect x="17" y="8" width="8.4" height="20" rx="4.2"/><rect x="26" y="8" width="8.4" height="20" rx="4.2"/><rect x="35" y="11" width="7.6" height="17" rx="3.8"/><path d="M8 30h16a4 4 0 0 1 0 8h-7c2 3 6 5 10 5h2c8 0 13.6-5 13.6-13v-1H8z"/><path d="M8 32.500h15.500a2.7 2.7 0 0 1 0 5.400H12c-2.5-1-4-3-4-5.400z"/>`),
  heavy: S(`<path d="M17 6h14v9h7L24 31 10 15h7z"/><path d="M5 35l8 1 4-4 7 6 7-6 4 4 8-1-6 8H11z"/>`),
  dodge: S(`<path d="M22 10l14 14-14 14v-9H12V19h10z"/><path d="M8 14h7M4 24h5M8 34h7" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M41 12v24" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>`),
  toss: S(`<path d="M31 12l3.5 2.6 4.3-.6.8 4.2 4 1.8-1.8 4 1.8 4-4 1.8-.8 4.2-4.3-.6L31 36l-3.5-2.6-4.3.6-.8-4.2-4-1.8 1.8-4-1.8-4 4-1.8.8-4.2 4.3.6z"/><circle cx="28" cy="23" r="2" fill="#0a0f1c"/><circle cx="35" cy="23" r="2" fill="#0a0f1c"/><path d="M4 40c1-9 5-14 11-17" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="5 6"/>`),
  volley: S(`<g stroke="currentColor" stroke-width="3.4" stroke-linecap="round" fill="none"><path d="M14 6v26M24 10v28M34 6v26"/></g><path d="M8.5 30h11L14 41zM18.5 35h11L24 46zM28.5 30h11L34 41z"/>`),
  order: S(`<path d="M12 5v38" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M15 8c8-4 13 4 23 0v17c-10 4-15-4-23 0z"/>`),
  lock: S(`<g fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"><path d="M10 17a16 16 0 0 1 7-7M31 10a16 16 0 0 1 7 7M38 31a16 16 0 0 1-7 7M17 38a16 16 0 0 1-7-7"/></g><circle cx="24" cy="24" r="4"/>`),
  pause: S(`<path d="M14 10h7v28h-7zM27 10h7v28h-7z"/>`),
  gas: S(`<path d="M24 8l13 16h-8v16H19V24h-8z"/>`),
  brake: S(`<path d="M15 8h18l7 7v18l-7 7H15l-7-7V15z"/><path d="M16 24h16" stroke="#0a0f1c" stroke-width="5" stroke-linecap="round"/>`),
  left: S(`<path d="M31 8L13 24l18 16z"/>`), right: S(`<path d="M17 8l18 16-18 16z"/>`),
  cam: S(`<path d="M6 14h9l3-5h12l3 5h9v24H6z"/><circle cx="24" cy="25" r="7" fill="#0a0f1c"/>`),
  cave: S(`<path d="M4 41L12 18l8-10 10 4 9 10 5 19H32c0-9-3-14-8-14s-8 5-8 14z"/>`),
  close: S(`<path d="M12 12l24 24M36 12L12 36" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>`),
  send: S(`<path d="M6 8l37 16L6 40l5-13 15-3-15-3z"/>`),
  mem: S(`<path d="M24 4l13 13-5 20-8 7-8-7-5-20z" opacity=".55"/><path d="M24 4l6 14-6 26-6-26z"/>`),
  finger: S(`<g fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M11 30c1-3 1-5 1-8a12 12 0 0 1 21-8M36 19c1 5 1 11-1 17M17 37c2-5 2-10 2-15a5 5 0 0 1 10 0c0 7-1 13-4 19M24 22c0 7-1 12-3 17"/></g>`),
  shield: S(`<path d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"/>`),
  bow: S(`<path d="M14 6c18 4 24 14 24 34" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M14 6l24 34M12 36l18-18" stroke="currentColor" stroke-width="2.6"/><path d="M34 14l-2 9-7-7z"/>`),
};
// Jarvis: in the game he is the crystal in the record chamber. Here it has a lit core that brightens when he speaks.
export const JARVIS = `<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 3l15 15-4 30-11 13-11-13-4-30z" fill="#7fb4de"/><path d="M32 3l15 15-15 8z" fill="#cfe6f7"/><path d="M32 3L17 18l15 8z" fill="#eaf5fd"/><path d="M17 18l15 8v35L21 48z" fill="#a9cfea"/><path d="M47 18l-15 8v35l11-13z" fill="#5a8fc0"/><g class="core"><path d="M32 27l6 7-6 11-6-11z" fill="#e3b965"/></g></svg>`;
