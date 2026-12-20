// Small localStorage wrapper. Storage can be missing (private mode) or full;
// the app works without it.

const KEY = 'wxa.v1';

export function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}

export function save(state) {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
}
