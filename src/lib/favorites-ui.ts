/**
 * UI global de favoritos (se carga una vez desde el Layout):
 *  - [data-fav-toggle][data-design-id]: botón corazón (tarjetas y ficha).
 *  - [data-fav-count]: contador (encabezado, barra inferior).
 * Funciona con elementos añadidos después (scroll infinito, modal).
 */
import { getFavorites, initFavorites, isFavorite, toggleFavorite } from './favorites';

function syncButton(btn: HTMLElement) {
  const id = btn.dataset.designId;
  if (!id) return;
  const on = isFavorite(id);
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.classList.toggle('is-fav', on);
  const label = on ? 'Quitar de favoritos' : 'Agregar a favoritos';
  btn.setAttribute('aria-label', label);
  btn.title = label;
  const text = btn.querySelector<HTMLElement>('[data-fav-label]');
  if (text) text.textContent = on ? 'En favoritos' : 'Agregar a favoritos';
}

function syncAll(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('[data-fav-toggle]').forEach(syncButton);
  const n = getFavorites().length;
  document.querySelectorAll<HTMLElement>('[data-fav-count]').forEach((el) => {
    el.textContent = n > 99 ? '99+' : String(n);
    el.hidden = n === 0;
  });
}

let started = false;

export function initFavoritesUi(): void {
  if (started) {
    syncAll();
    return;
  }
  started = true;

  // Fase de captura: el corazón va dentro/encima de enlaces de tarjeta y
  // del modal de producto; no debe navegar ni abrir nada.
  document.addEventListener(
    'click',
    (e) => {
      const btn = (e.target as Element | null)?.closest?.<HTMLElement>('[data-fav-toggle]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.designId;
      if (!id) return;
      btn.classList.remove('fav-pop');
      void btn.offsetWidth;
      btn.classList.add('fav-pop');
      void toggleFavorite(id);
    },
    true,
  );

  document.addEventListener('favorites:change', () => syncAll());
  document.addEventListener('cards:added', () => syncAll());
  document.addEventListener('astro:page-load', () => syncAll());
  // Corazones que aparecen después (modal de producto, etc.).
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node instanceof HTMLElement) {
          if (node.matches('[data-fav-toggle]')) syncButton(node);
          else if (node.querySelector('[data-fav-toggle]')) syncAll(node);
        }
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  syncAll();
  void initFavorites();
}
