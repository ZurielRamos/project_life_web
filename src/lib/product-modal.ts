import '../styles/product-modal.css';

/**
 * Abre la ficha de producto en un modal sobre la página actual.
 *
 * - Intercepta los clics en enlaces `/producto/<slug>` y carga solo el
 *   fragmento (`/producto/<slug>/fragment`), sin recargar la lista, por lo que
 *   el scroll de la página de atrás se conserva.
 * - Cambia la URL con `history.pushState`; cerrar equivale a "atrás".
 * - Entrar directo a `/producto/<slug>` sigue sirviendo la página completa.
 */

const PRODUCT_PATH = /^\/producto\/([^/]+)\/?$/;
const CACHE_TTL_MS = 60_000;

interface Fragment {
  html: string;
  title: string;
  at: number;
}

const fragments = new Map<string, Promise<Fragment>>();
const knownStyles = new Set<string>();

let overlay: HTMLElement | null = null;
let content: HTMLElement | null = null;
let closeBtn: HTMLButtonElement | null = null;
let destroyPdp: (() => void) | null = null;
let isOpen = false;
let openToken = 0;
let trigger: HTMLElement | null = null;
let prevTitle = '';
let prevOverflow = '';
let prevPadding = '';

/** Añade al <head> los estilos del fragmento (una sola vez) y espera a que carguen. */
function adoptStyles(doc: Document): Promise<unknown> {
  const waits: Promise<unknown>[] = [];
  doc.head
    .querySelectorAll<HTMLElement>('link[rel="stylesheet"], style')
    .forEach((el) => {
      const key =
        el instanceof HTMLLinkElement
          ? `link:${el.getAttribute('href')}`
          : `style:${el.textContent}`;
      if (knownStyles.has(key)) return;
      knownStyles.add(key);
      const clone = document.importNode(el, true) as HTMLElement;
      if (clone instanceof HTMLLinkElement) {
        waits.push(
          new Promise((resolve) => {
            clone.addEventListener('load', resolve, { once: true });
            clone.addEventListener('error', resolve, { once: true });
          }),
        );
      }
      document.head.appendChild(clone);
    });
  return Promise.all(waits);
}

/**
 * Parte de la URL del producto que cambia la ficha: ?color=<id> (resultado
 * de una búsqueda por color). Se usa en el fragmento y en la clave de caché.
 */
function colorQuery(url: URL): string {
  const color = url.searchParams.get('color');
  return color ? `?color=${encodeURIComponent(color)}` : '';
}
const fragmentKey = (slug: string, url: URL) => `${slug}${colorQuery(url)}`;

async function fetchFragment(slug: string, query = ''): Promise<Fragment> {
  const res = await fetch(`/producto/${slug}/fragment${query}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) throw new Error(`fragment ${res.status}`);
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  await adoptStyles(doc);
  // Calienta la primera imagen para que aparezca sin esperar al modal.
  const firstImg = doc.body.querySelector<HTMLImageElement>('.stage img');
  if (firstImg?.src) new Image().src = firstImg.src;
  return { html: doc.body.innerHTML, title: doc.title, at: Date.now() };
}

function loadFragment(slug: string, url: URL): Promise<Fragment> {
  const key = fragmentKey(slug, url);
  const cached = fragments.get(key);
  if (cached) {
    // Reutiliza mientras esté vigente; si falló o venció, vuelve a pedirlo.
    const fresh = cached.then((f) => Date.now() - f.at < CACHE_TTL_MS).catch(() => false);
    return fresh.then((ok) => (ok ? cached : startFetch(slug, url)));
  }
  return startFetch(slug, url);
}

function startFetch(slug: string, url: URL): Promise<Fragment> {
  const key = fragmentKey(slug, url);
  const p = fetchFragment(slug, colorQuery(url));
  fragments.set(key, p);
  p.catch(() => fragments.delete(key));
  return p;
}

function prefetch(slug: string, url: URL) {
  if (fragments.has(fragmentKey(slug, url))) return;
  startFetch(slug, url).catch(() => {});
  // Precarga también el código de la ficha.
  void import('./pdp');
}

function ensureOverlay() {
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.className = 'pm-overlay';
  overlay.hidden = true;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Producto');
  overlay.tabIndex = -1;

  closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'pm-close';
  closeBtn.setAttribute('aria-label', 'Cerrar');
  closeBtn.innerHTML =
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6 6 18M6 6l12 12"></path></svg>';
  closeBtn.addEventListener('click', requestClose);

  content = document.createElement('div');
  overlay.append(closeBtn, content);
  document.body.appendChild(overlay);
}

function lockBody() {
  prevOverflow = document.body.style.overflow;
  prevPadding = document.body.style.paddingRight;
  // Compensa el ancho de la barra de scroll para que la página no "salte".
  const sbw = window.innerWidth - document.documentElement.clientWidth;
  if (sbw > 0) document.body.style.paddingRight = `${sbw}px`;
  document.body.style.overflow = 'hidden';
}

function unlockBody() {
  document.body.style.overflow = prevOverflow;
  document.body.style.paddingRight = prevPadding;
}

async function open(url: URL, slug: string, push: boolean) {
  ensureOverlay();
  const token = ++openToken;

  if (!isOpen) {
    isOpen = true;
    prevTitle = document.title;
    lockBody();
  }
  destroyPdp?.();
  destroyPdp = null;
  content!.innerHTML = '<div class="pm-loader" aria-label="Cargando"></div>';
  overlay!.scrollTop = 0;
  overlay!.hidden = false;
  void overlay!.offsetWidth;
  overlay!.classList.add('open');

  if (push) history.pushState({ pdpModal: true }, '', url.pathname + colorQuery(url));

  try {
    const [fragment, pdp] = await Promise.all([
      loadFragment(slug, url),
      import('./pdp'),
    ]);
    if (token !== openToken || !isOpen) return;
    content!.innerHTML = fragment.html;
    document.title = fragment.title;
    const root = content!.querySelector<HTMLElement>('[data-pdp]');
    if (root) destroyPdp = pdp.initPdp(root, { onBack: requestClose });
    overlay!.focus({ preventScroll: true });
  } catch {
    if (token !== openToken) return;
    // Sin fragmento (404/red): navegación normal. Se deshace el pushState
    // para no dejar una entrada duplicada en el historial.
    if (push) history.replaceState(null, '', location.pathname);
    hide();
    window.location.href = url.pathname + colorQuery(url);
  }
}

/** Oculta el modal y restaura la página (sin tocar el historial). */
function hide() {
  if (!isOpen || !overlay) return;
  isOpen = false;
  openToken++;
  destroyPdp?.();
  destroyPdp = null;
  overlay.classList.remove('open');
  document.title = prevTitle;
  unlockBody();
  const el = overlay;
  window.setTimeout(() => {
    if (!isOpen) {
      el.hidden = true;
      content!.innerHTML = '';
    }
  }, 220);
  trigger?.focus({ preventScroll: true });
  trigger = null;
}

/** Cierra desde la UI: retrocede en el historial y `popstate` oculta el modal. */
function requestClose() {
  if (!isOpen) return;
  if (history.state?.pdpModal) history.back();
  else hide();
}

function slugOf(a: HTMLAnchorElement): { url: URL; slug: string } | null {
  if (a.target && a.target !== '_self') return null;
  if (a.hasAttribute('download')) return null;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return null;
  const m = PRODUCT_PATH.exec(url.pathname);
  if (!m) return null;
  return { url, slug: m[1] };
}

function productLink(e: Event): HTMLAnchorElement | null {
  const a = (e.target as Element | null)?.closest?.('a[href]');
  return a instanceof HTMLAnchorElement ? a : null;
}

// Ya estamos en la ficha completa: los enlaces navegan normalmente.
const onProductPage = () => PRODUCT_PATH.test(location.pathname);

document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (onProductPage()) return;
  const a = productLink(e);
  const hit = a && slugOf(a);
  if (!a || !hit) return;
  e.preventDefault();
  trigger = a;
  void open(hit.url, hit.slug, true);
});

// Precarga al apuntar (ratón) o tocar (móvil), antes del clic.
const warm = (e: Event) => {
  if (onProductPage()) return;
  const a = productLink(e);
  const hit = a && slugOf(a);
  if (hit) prefetch(hit.slug, hit.url);
};
document.addEventListener('pointerover', (e) => {
  if ((e as PointerEvent).pointerType === 'mouse') warm(e);
}, { passive: true });
document.addEventListener('touchstart', warm, { passive: true });

window.addEventListener('popstate', () => {
  if (history.state?.pdpModal) {
    // Adelante hacia una entrada de modal: reabrir.
    const m = PRODUCT_PATH.exec(location.pathname);
    if (m && !isOpen) void open(new URL(location.href), m[1], false);
  } else if (isOpen) {
    hide();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !isOpen) return;
  // Si hay un diálogo encima (guía de tallas, diseñador, login), le toca a él.
  if (
    document.querySelector('.cd-overlay, .ca-overlay') ||
    overlay?.querySelector('[data-size-guide]:not([hidden])')
  )
    return;
  requestClose();
});
