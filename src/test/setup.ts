import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { resetSourceCache } from "../bi/lib/sourceCache";

afterEach(() => {
  resetSourceCache();
});

// Polyfill localStorage for jsdom in Node.js 22+
if (typeof window !== "undefined" && !window.localStorage) {
  const storage = new Map();
  window.localStorage = {
    getItem: (key: string) => storage.get(key) || null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    get length() {
      return storage.size;
    },
    key: (index: number) => Array.from(storage.keys())[index] || null,
  };
}

// Also ensure globalThis.localStorage points to window.localStorage
if (typeof globalThis !== "undefined" && window?.localStorage) {
  globalThis.localStorage = window.localStorage;
}

Object.defineProperty(window, "scrollTo", {
  writable: true,
  value: () => {},
});

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});
