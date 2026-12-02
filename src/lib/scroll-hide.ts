/**
 * Esconder al bajar / mostrar al subir. Los elementos marcados con
 * `data-scroll-hide` (encabezado y barra inferior, si la tienda lo activó)
 * comparten un único listener, así se esconden y vuelven a la vez.
 *
 * Nunca se esconden:
 *  - cerca de la parte alta de la página;
 *  - con un diálogo abierto (menú lateral, inicio de sesión) o el menú de
 *    cuenta desplegado;
 *  - mientras tienen el foco del teclado.
 */
const HIDDEN_CLASS = 'is-scroll-hidden';
/** Hasta aquí (px) siempre visibles: p. ej. el encabezado sobre la portada. */
const TOP_ZONE = 80;
/** Movimiento mínimo (px) para cambiar de estado (evita parpadeos). */
const MIN_DELTA = 8;

let started = false;

function targets(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-scroll-hide]')];
}

function blocked(): boolean {
  return (
    !!document.querySelector('dialog[open]') ||
    !!document.querySelector('[data-user-dropdown]:not([hidden])') ||
    targets().some((el) => el.contains(document.activeElement))
  );
}

function setHidden(hidden: boolean) {
  for (const el of targets()) el.classList.toggle(HIDDEN_CLASS, hidden);
}

export function initScrollHide(): void {
  // Al navegar (astro:page-load) los elementos se vuelven a consultar en
  // cada evento; basta con un listener global.
  if (started) return;
  started = true;

  let lastY = Math.max(0, window.scrollY);
  let ticking = false;

  const apply = () => {
    ticking = false;
    const y = Math.max(0, window.scrollY);
    if (y <= TOP_ZONE || blocked()) {
      setHidden(false);
      lastY = y;
      return;
    }
    const delta = y - lastY;
    if (Math.abs(delta) < MIN_DELTA) return;
    setHidden(delta > 0);
    lastY = y;
  };

  window.addEventListener(
    'scroll',
    () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(apply);
    },
    { passive: true },
  );
  // Navegar con el teclado dentro de un elemento escondido lo muestra.
  document.addEventListener('focusin', (e) => {
    if (targets().some((el) => el.contains(e.target as Node))) setHidden(false);
  });
}
