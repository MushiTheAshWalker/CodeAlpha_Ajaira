export const state = { me: null, counts: { notifications: 0, messages: 0 } };
export const bus = new EventTarget();
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));
// Listen and get back an unsubscribe function, so pages can clean up after themselves.
export const listen = (name, fn) => { const h = e => fn(e.detail); bus.addEventListener(name, h); return () => bus.removeEventListener(name, h); };
export const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { value ? localStorage.setItem(key, value) : localStorage.removeItem(key); } catch { /* storage blocked */ } }
};
