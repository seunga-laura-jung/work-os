// Polyfills the `window.storage` API that Claude's artifact viewer provides,
// backed by the browser's real localStorage. This lets the exact same App.jsx
// code run standalone with no changes.

function keyFor(key, shared) {
  return `${shared ? "shared" : "personal"}:${key}`;
}

const storagePolyfill = {
  async get(key, shared = false) {
    const raw = window.localStorage.getItem(keyFor(key, shared));
    if (raw === null) return null;
    return { key, value: raw, shared };
  },
  async set(key, value, shared = false) {
    try {
      window.localStorage.setItem(keyFor(key, shared), value);
      return { key, value, shared };
    } catch (e) {
      console.error("storage.set failed", e);
      return null;
    }
  },
  async delete(key, shared = false) {
    window.localStorage.removeItem(keyFor(key, shared));
    return { key, deleted: true, shared };
  },
  async list(prefix = "", shared = false) {
    const fullPrefix = `${shared ? "shared" : "personal"}:${prefix}`;
    const keys = Object.keys(window.localStorage)
      .filter((k) => k.startsWith(fullPrefix))
      .map((k) => k.slice(`${shared ? "shared" : "personal"}:`.length));
    return { keys, prefix, shared };
  },
};

if (typeof window !== "undefined" && !window.storage) {
  window.storage = storagePolyfill;
}
