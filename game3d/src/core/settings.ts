import type { Settings } from "../ui/contract";

const KEY = "whiteout3d.settings";

export const DEFAULT_SETTINGS: Settings = { sens: 1, invertY: false, camMode: "third", music: 0.6 };

/** Saved settings, or the defaults. Storage can be blocked (private mode, embeds): never throw. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const s = JSON.parse(raw) as Partial<Settings>;
    return {
      sens: typeof s.sens === "number" && s.sens >= 0.2 && s.sens <= 3 ? s.sens : DEFAULT_SETTINGS.sens,
      invertY: s.invertY === true,
      camMode: s.camMode === "first" ? "first" : "third",
      music: typeof s.music === "number" && s.music >= 0 && s.music <= 1 ? s.music : DEFAULT_SETTINGS.music,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}
