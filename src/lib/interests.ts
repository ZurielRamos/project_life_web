/**
 * Intereses del visitante, guardados SOLO en su dispositivo:
 *  - localStorage: puntuación por colección y producto (vistas y clics),
 *    con olvido gradual (vida media de 30 días).
 *  - cookie `ink_int`: resumen (top 5 colecciones, top 3 productos) para que
 *    el servidor ordene ya la primera página igual que las siguientes.
 * El servidor no los guarda: solo reordenan los resultados de búsqueda.
 */
const STORAGE_KEY = 'ink.interests.v1';
export const INTEREST_COOKIE = 'ink_int';
const HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Preferences {
  collections: string[];
  products: string[];
}

type Scores = Record<string, { s: number; t: number }>;
interface Stored {
  c: Scores;
  p: Scores;
}

/** Puntuación actual con olvido gradual. */
const decayed = (e: { s: number; t: number }, now: number) =>
  e.s * Math.pow(0.5, (now - e.t) / HALF_LIFE_MS);

function load(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Stored>;
    return { c: raw.c ?? {}, p: raw.p ?? {} };
  } catch {
    return { c: {}, p: {} };
  }
}

function bump(scores: Scores, id: string, weight: number, now: number) {
  if (!UUID.test(id)) return;
  const prev = scores[id];
  scores[id] = { s: (prev ? decayed(prev, now) : 0) + weight, t: now };
}

function topIds(scores: Scores, n: number, now: number): string[] {
  return Object.entries(scores)
    .map(([id, e]) => [id, decayed(e, now)] as const)
    .filter(([, s]) => s >= 0.5)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([id]) => id);
}

function prune(scores: Scores, now: number): Scores {
  return Object.fromEntries(
    Object.entries(scores)
      .sort((a, b) => decayed(b[1], now) - decayed(a[1], now))
      .slice(0, MAX_ENTRIES),
  );
}

/**
 * Suma interés: ver un producto vale 1; elegirlo en una búsqueda, 2.
 * Solo en el navegador.
 */
export function recordInterest(
  item: { productId?: string | null; collectionIds?: string[] },
  weight = 1,
): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const data = load();
    if (item.productId) bump(data.p, item.productId, weight, now);
    for (const id of item.collectionIds ?? []) bump(data.c, id, weight, now);
    data.c = prune(data.c, now);
    data.p = prune(data.p, now);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    const prefs: Preferences = {
      collections: topIds(data.c, 5, now),
      products: topIds(data.p, 3, now),
    };
    document.cookie = `${INTEREST_COOKIE}=${encodeURIComponent(
      serializePreferences(prefs),
    )}; path=/; max-age=15552000; samesite=lax`;
  } catch {
    /* sin almacenamiento: simplemente no se personaliza */
  }
}

export function serializePreferences(p: Preferences): string {
  return `c:${p.collections.join(',')};p:${p.products.join(',')}`;
}

/** Lee la cookie de intereses (servidor). Valida cada id. */
export function parsePreferences(value: string | undefined): Preferences {
  const out: Preferences = { collections: [], products: [] };
  if (!value) return out;
  for (const part of decodeURIComponent(value).split(';')) {
    const [key, list = ''] = part.split(':');
    const ids = list.split(',').filter((id) => UUID.test(id));
    if (key === 'c') out.collections = ids.slice(0, 5);
    if (key === 'p') out.products = ids.slice(0, 3);
  }
  return out;
}
