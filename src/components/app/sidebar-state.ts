'use client';
import { useSyncExternalStore } from 'react';

const KEY = 'menu-samping-lipat';
const EVENT = 'menu-samping-berubah';

const read = () => {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
};
const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  window.addEventListener('storage', cb);
  return () => { window.removeEventListener(EVENT, cb); window.removeEventListener('storage', cb); };
};

/** Menu samping terlipat atau tidak. Pilihan diingat per peramban; tanpa penyimpanan, menu tetap terbuka. */
export function useSidebarCollapsed() {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const set = (v: boolean) => {
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* penyimpanan tidak tersedia */ }
    window.dispatchEvent(new Event(EVENT));
  };
  return [collapsed, set] as const;
}
