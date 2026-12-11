// No-op overlay used by headless logic tests (?stub) so they do not depend on the HUD.
// It records banners and toasts so tests can assert on them.

import type { UI } from "./contract";

export interface StubUI extends UI {
  banners: string[];
  toasts: string[];
}

export function createStubUI(): StubUI {
  const banners: string[] = [];
  const toasts: string[] = [];
  return {
    banners,
    toasts,
    update() {},
    banner(title, sub) {
      banners.push(sub ? `${title} / ${sub}` : title);
    },
    toast(text) {
      toasts.push(text);
    },
    labels: { number() {}, say: () => ({ remove() {} }), clear() {} },
    setPerf() {},
    nav() {},
    back() {
      return false;
    },
    reset() {},
  };
}
