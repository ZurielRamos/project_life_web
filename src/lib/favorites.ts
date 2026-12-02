/**
 * Favoritos del visitante (solo navegador).
 *  - Sin sesión: en el dispositivo (localStorage es por dominio, así que
 *    cada tienda tiene los suyos).
 *  - Con sesión: en la cuenta (la API). Al iniciar sesión, los del
 *    dispositivo se suman a la cuenta.
 * Cada cambio emite `favorites:change` (detalle: { ids }).
 */
import { getCustomerToken, isCustomerLoggedIn } from './customer';

const API_URL = import.meta.env.PUBLIC_API_URL ?? 'http://localhost:3000/api';
const GUEST_KEY = 'ink.favorites.v1';
const ACCOUNT_MIRROR_KEY = 'ink.favorites.account.v1';
export const MAX_FAVORITES = 200;

let ids: string[] = [];
let ready: Promise<void> | null = null;

const readList = (key: string): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
};
const writeList = (key: string, list: string[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, MAX_FAVORITES)));
  } catch {
    /* sin almacenamiento */
  }
};

function emit() {
  document.dispatchEvent(new CustomEvent('favorites:change', { detail: { ids: [...ids] } }));
}

async function api(path: string, init: RequestInit = {}): Promise<string[] | null> {
  const token = getCustomerToken();
  if (!token) return null;
  try {
    const res = await fetch(`${API_URL}/customers/me/favorites${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { designIds?: string[] };
    return Array.isArray(data.designIds) ? data.designIds : null;
  } catch {
    return null;
  }
}

/** Carga los favoritos (y fusiona los del dispositivo si hay sesión). */
export function initFavorites(): Promise<void> {
  ready ??= (async () => {
    if (!isCustomerLoggedIn()) {
      ids = readList(GUEST_KEY);
      return;
    }
    // Mientras responde la API, el último estado conocido de la cuenta.
    ids = readList(ACCOUNT_MIRROR_KEY);
    emit();
    const guest = readList(GUEST_KEY);
    const server = guest.length
      ? await api('/merge', { method: 'POST', body: JSON.stringify({ designIds: guest }) })
      : await api('');
    if (server) {
      ids = server;
      writeList(ACCOUNT_MIRROR_KEY, ids);
      if (guest.length) localStorage.removeItem(GUEST_KEY);
    } else if (!isCustomerLoggedIn()) {
      // La sesión caducó: vuelve a los del dispositivo.
      ids = guest;
    }
  })().finally(emit);
  return ready;
}

export const getFavorites = (): string[] => [...ids];
export const isFavorite = (designId: string): boolean => ids.includes(designId);

/** Guarda o quita un favorito. Devuelve el nuevo estado (true = guardado). */
export async function toggleFavorite(designId: string): Promise<boolean> {
  await initFavorites();
  const adding = !ids.includes(designId);
  if (adding && ids.length >= MAX_FAVORITES) return false;
  const before = ids;
  ids = adding ? [designId, ...ids] : ids.filter((id) => id !== designId);
  emit();

  if (isCustomerLoggedIn()) {
    const server = await api(`/${designId}`, { method: adding ? 'PUT' : 'DELETE' });
    if (server) {
      ids = server;
      writeList(ACCOUNT_MIRROR_KEY, ids);
    } else {
      ids = before; // no se pudo guardar: deshace
    }
    emit();
    return ids.includes(designId);
  }

  writeList(GUEST_KEY, ids);
  // Solo para la métrica de la tienda (los favoritos siguen siendo locales).
  navigator.sendBeacon?.(
    '/api/favorite-event',
    new Blob([JSON.stringify({ designId, action: adding ? 'add' : 'remove' })], {
      type: 'text/plain',
    }),
  );
  return adding;
}

// Otra pestaña cambió los favoritos.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== GUEST_KEY && e.key !== ACCOUNT_MIRROR_KEY) return;
    ids = readList(isCustomerLoggedIn() ? ACCOUNT_MIRROR_KEY : GUEST_KEY);
    emit();
  });
}
