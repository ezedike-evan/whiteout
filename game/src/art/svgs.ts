// Placeholder art, drawn as SVG in Lofi's thick-outline cartoon style.
// These get replaced by hand-drawn sprites later; keys and sizes stay the same.

const INK = "#14182b";
const SNOW = "#f4f8ff";
const BLUE = "#4f8fd6";
const BLUE_DK = "#3a6fb0";
const GOLD = "#ffd166";
const CURSE = "#232338";
const CURSE_HI = "#2e3150";
const EMBER = "#ff7a3d";
const ICE = "#9fd0f0";

const wrap = (viewBox: string, w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${w}" height="${h}">` +
  `<g stroke="${INK}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round">${body}</g></svg>`;

const LOFI_BODY = `
  <ellipse cx="42" cy="128" rx="14" ry="8" fill="${BLUE}"/>
  <ellipse cx="78" cy="128" rx="14" ry="8" fill="${BLUE}"/>
  <path d="M26 66 L12 84 L9 100 L20 104 L30 88 Z" fill="${SNOW}"/>
  <path d="M94 66 L108 84 L111 100 L100 104 L90 88 Z" fill="${SNOW}"/>
  <path d="M30 60 L22 70 L26 78 L18 92 L26 98 L24 112 L36 118 L46 124 L60 120 L74 124 L84 118 L96 112 L94 98 L102 92 L94 78 L98 70 L90 60 Z" fill="${SNOW}"/>
  <path d="M44 96 L52 104 M68 100 L76 92 M56 84 L62 90" stroke-width="3" fill="none" stroke="#c9d6ea"/>
  <circle cx="15" cy="104" r="9" fill="${BLUE}"/>
  <circle cx="105" cy="104" r="9" fill="${BLUE}"/>`;

const LOFI_HEAD = `
  <path d="M60 6 L70 12 L82 10 L86 20 L96 26 L94 38 L100 48 L92 58 L94 66 L80 70 L60 72 L40 70 L26 66 L28 58 L20 48 L26 38 L24 26 L34 20 L38 10 L50 12 Z" fill="${SNOW}"/>
  <path d="M40 30 Q60 22 80 30 Q87 46 80 58 Q60 66 40 58 Q33 46 40 30 Z" fill="${BLUE}"/>
  <ellipse cx="51" cy="41" rx="7.5" ry="6.5" fill="${SNOW}" stroke-width="3"/>
  <ellipse cx="69" cy="41" rx="7.5" ry="6.5" fill="${SNOW}" stroke-width="3"/>
  <circle cx="52" cy="43" r="2.8" fill="${INK}" stroke="none"/>
  <circle cx="70" cy="43" r="2.8" fill="${INK}" stroke="none"/>
  <path d="M43.5 41 A7.5 6.5 0 0 1 58.5 41 Z" fill="${BLUE}" stroke-width="3"/>
  <path d="M61.5 41 A7.5 6.5 0 0 1 76.5 41 Z" fill="${BLUE}" stroke-width="3"/>
  <path d="M45 52 Q60 47 75 52 Q60 60 45 52 Z" fill="${BLUE_DK}" stroke-width="3"/>`;

const CUB_BODY = `
  <ellipse cx="30" cy="80" rx="10" ry="6" fill="${BLUE}"/>
  <ellipse cx="54" cy="80" rx="10" ry="6" fill="${BLUE}"/>
  <path d="M20 50 L8 62 L10 72 L20 70 L24 60 Z" fill="${SNOW}"/>
  <path d="M64 50 L76 62 L74 72 L64 70 L60 60 Z" fill="${SNOW}"/>
  <circle cx="10" cy="72" r="6" fill="${BLUE}"/>
  <circle cx="74" cy="72" r="6" fill="${BLUE}"/>
  <path d="M20 46 L14 56 L18 66 L16 76 L28 82 L42 78 L56 82 L68 76 L66 66 L70 56 L64 46 Z" fill="${SNOW}"/>
  <path d="M56 52 L68 68 L58 70 L51 56 Z" fill="${GOLD}" stroke-width="4"/>`;

const CUB_HEAD = `
  <path d="M22 46 Q42 54 62 46 L64 55 Q42 63 20 55 Z" fill="${GOLD}" stroke-width="4"/>
  <path d="M42 4 L50 10 L60 8 L62 18 L72 24 L68 34 L74 42 L62 48 L42 50 L22 48 L10 42 L16 34 L12 24 L22 18 L24 8 L34 10 Z" fill="${SNOW}"/>
  <path d="M26 22 Q42 16 58 22 Q62 33 58 41 Q42 47 26 41 Q22 33 26 22 Z" fill="${BLUE}"/>
  <ellipse cx="35" cy="30" rx="6" ry="7" fill="${SNOW}" stroke-width="3"/>
  <ellipse cx="49" cy="30" rx="6" ry="7" fill="${SNOW}" stroke-width="3"/>
  <circle cx="36" cy="31" r="3.4" fill="${INK}" stroke="none"/>
  <circle cx="50" cy="31" r="3.4" fill="${INK}" stroke="none"/>
  <circle cx="37.2" cy="29.6" r="1.2" fill="#ffffff" stroke="none"/>
  <circle cx="51.2" cy="29.6" r="1.2" fill="#ffffff" stroke="none"/>
  <path d="M37 39 Q42 43 47 39" fill="none" stroke-width="3"/>`;

export const SVGS: Record<string, string> = {
  lofi: wrap("0 0 120 140", 120, 140, LOFI_BODY + LOFI_HEAD),
  lofi_head: wrap("14 0 92 78", 92, 78, LOFI_HEAD),
  cub: wrap("0 0 84 88", 84, 88, CUB_BODY + CUB_HEAD),
  cub_head: wrap("6 0 72 64", 72, 64, CUB_HEAD),

  imp: wrap(
    "0 0 80 76",
    80,
    76,
    `<path d="M40 4 L48 18 L62 10 L60 26 L76 30 L66 42 L74 56 L58 58 L54 72 L40 64 L26 72 L22 58 L6 56 L14 42 L4 30 L20 26 L18 10 L32 18 Z" fill="${CURSE}"/>
     <path d="M40 18 L52 30 L48 46 L40 54 L32 46 L28 30 Z" fill="${CURSE_HI}" stroke-width="3"/>
     <path d="M26 35 L38 40 L27 44 Z" fill="${EMBER}" stroke-width="2.5"/>
     <path d="M54 35 L42 40 L53 44 Z" fill="${EMBER}" stroke-width="2.5"/>
     <path d="M31 53 L35 49 L40 54 L45 49 L49 53" fill="none" stroke="${EMBER}" stroke-width="3"/>`,
  ),

  archer: wrap(
    "0 0 72 104",
    72,
    104,
    `<path d="M22 50 L4 40 L9 60 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M50 50 L68 40 L63 60 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M36 4 L50 26 L46 60 L54 92 L36 100 L18 92 L26 60 L22 26 Z" fill="${CURSE}"/>
     <path d="M36 14 L44 30 L40 56 L36 62 L32 56 L28 30 Z" fill="${CURSE_HI}" stroke-width="3"/>
     <circle cx="36" cy="34" r="7" fill="${EMBER}" stroke-width="3"/>
     <circle cx="36" cy="34" r="2.6" fill="#fff2d0" stroke="none"/>`,
  ),

  brute: wrap(
    "0 0 160 140",
    160,
    140,
    `<path d="M30 60 L6 78 L10 112 L34 116 L42 90 Z" fill="${CURSE}"/>
     <path d="M130 60 L154 78 L150 112 L126 116 L118 90 Z" fill="${CURSE}"/>
     <path d="M62 22 L66 6 L76 18 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M86 18 L98 4 L102 24 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M50 20 L80 10 L112 22 L132 50 L130 92 L112 126 L80 134 L48 126 L30 92 L28 50 Z" fill="${CURSE}"/>
     <path d="M58 72 L70 84 L64 100 M102 66 L92 82 L102 96" fill="none" stroke="${EMBER}" stroke-width="4"/>
     <path d="M54 46 L76 55 M106 46 L84 55" stroke-width="6"/>
     <circle cx="66" cy="60" r="5.5" fill="${EMBER}" stroke-width="3"/>
     <circle cx="94" cy="60" r="5.5" fill="${EMBER}" stroke-width="3"/>
     <path d="M4 104 L18 98 L36 104 L36 124 L16 128 L4 120 Z" fill="${CURSE_HI}"/>
     <path d="M156 104 L142 98 L124 104 L124 124 L144 128 L156 120 Z" fill="${CURSE_HI}"/>`,
  ),

  boss: wrap(
    "0 0 230 210",
    230,
    210,
    `<path d="M48 92 L18 120 L10 168 L30 180 L44 150 L60 128 Z" fill="${CURSE}"/>
     <path d="M182 92 L212 120 L220 168 L200 180 L186 150 L170 128 Z" fill="${CURSE}"/>
     <path d="M12 166 L4 186 L20 180 Z M24 176 L22 198 L36 182 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M218 166 L226 186 L210 180 Z M206 176 L208 198 L194 182 Z" fill="${ICE}" stroke-width="4"/>
     <ellipse cx="82" cy="196" rx="26" ry="11" fill="${CURSE_HI}"/>
     <ellipse cx="148" cy="196" rx="26" ry="11" fill="${CURSE_HI}"/>
     <path d="M78 52 Q46 34 40 6 Q66 20 96 42 Z" fill="${ICE}"/>
     <path d="M152 52 Q184 34 190 6 Q164 20 134 42 Z" fill="${ICE}"/>
     <path d="M70 44 L115 30 L160 44 L194 84 L200 136 L180 180 L115 196 L50 180 L30 136 L36 84 Z" fill="${CURSE}"/>
     <path d="M40 86 L28 60 L54 76 Z M50 78 L46 52 L66 72 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M190 86 L202 60 L176 76 Z M180 78 L184 52 L164 72 Z" fill="${ICE}" stroke-width="4"/>
     <path d="M84 120 L115 112 L146 120 L152 162 L115 182 L78 162 Z" fill="${CURSE_HI}" stroke-width="4"/>
     <path d="M60 128 L74 144 L64 162 M170 124 L156 142 L166 160 M100 140 L110 152 L104 166" fill="none" stroke="${EMBER}" stroke-width="4"/>
     <path d="M82 70 L106 82 M148 70 L124 82" stroke-width="8"/>
     <circle cx="96" cy="88" r="8" fill="${EMBER}" stroke-width="3"/>
     <circle cx="134" cy="88" r="8" fill="${EMBER}" stroke-width="3"/>
     <circle cx="96" cy="88" r="3" fill="#fff2d0" stroke="none"/>
     <circle cx="134" cy="88" r="3" fill="#fff2d0" stroke="none"/>
     <path d="M76 104 Q115 124 154 104 L160 128 Q115 156 70 128 Z" fill="${CURSE_HI}"/>
     <path d="M84 116 L90 98 L98 120 Z M132 120 L140 98 L146 116 Z" fill="${SNOW}" stroke-width="3.5"/>
     <path d="M104 124 L109 112 L114 125 Z M116 125 L121 112 L126 124 Z" fill="${SNOW}" stroke-width="3"/>`,
  ),
  spike: wrap(
    "0 0 90 110",
    90,
    110,
    `<path d="M30 106 L44 6 L58 106 Z" fill="${ICE}"/>
     <path d="M10 106 L22 46 L36 106 Z" fill="${SNOW}"/>
     <path d="M54 106 L70 36 L82 106 Z" fill="${ICE}"/>
     <path d="M44 22 L44 92" stroke="#e8f6ff" stroke-width="4"/>`,
  ),
  shard: wrap(
    "0 0 40 18",
    40,
    18,
    `<path d="M3 9 L25 2 L37 9 L25 16 Z" fill="${EMBER}" stroke-width="3"/>
     <path d="M12 9 L26 6" stroke="#fff2d0" stroke-width="2.5"/>`,
  ),
  shard_ice: wrap(
    "0 0 40 18",
    40,
    18,
    `<path d="M3 9 L25 2 L37 9 L25 16 Z" fill="${SNOW}" stroke-width="3"/>
     <path d="M12 9 L26 6" stroke="${BLUE}" stroke-width="2.5"/>`,
  ),

  slash: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160">
      <path d="M72 12 Q152 28 152 80 Q152 132 72 148 Q128 116 128 80 Q128 44 72 12 Z" fill="${SNOW}" stroke="#bfe6ff" stroke-width="5" stroke-linejoin="round"/>
      <path d="M96 30 Q140 50 140 80 Q140 110 96 130" fill="none" stroke="#ffffff" stroke-width="4" stroke-linecap="round"/>
    </svg>`,

  pillar: wrap(
    "0 0 120 170",
    120,
    170,
    `<path d="M20 150 L16 60 L34 20 L60 6 L88 18 L104 58 L100 150 Q60 166 20 150 Z" fill="${ICE}"/>
     <path d="M36 32 L48 74 L44 148" fill="none" stroke="#e8f6ff" stroke-width="5"/>
     <path d="M86 30 L74 70 L78 150" fill="none" stroke="#5aa9e6" stroke-width="5"/>
     <path d="M26 36 L36 18 L60 6 L86 16 L98 38 Q60 50 26 36 Z" fill="${SNOW}"/>`,
  ),
};

/** Rasterized art, filled by loadArt() before the game boots. */
export const ART: Record<string, HTMLImageElement> = {};

/** Rasterize every SVG at `scale` into an <img> so Phaser can use it as a texture. */
export async function loadArt(scale = 1): Promise<Record<string, HTMLImageElement>> {
  const out: Record<string, HTMLImageElement> = {};
  await Promise.all(
    Object.entries(SVGS).map(
      ([key, svg]) =>
        new Promise<void>((resolve, reject) => {
          const sized = svg.replace(/width="(\d+)" height="(\d+)"/, (_m, w, h) => `width="${+w * scale}" height="${+h * scale}"`);
          const img = new Image();
          img.onload = () => {
            out[key] = img;
            ART[key] = img;
            resolve();
          };
          img.onerror = () => reject(new Error(`art failed: ${key}`));
          img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
        }),
    ),
  );
  return out;
}
