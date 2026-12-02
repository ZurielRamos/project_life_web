import { renderCustomSession } from './storefront';
import {
  getCustomerToken,
  isCustomerLoggedIn,
  clearCustomerSession,
} from './customer';
import type { StorefrontCustomization } from './types';

export interface PdpOptions {
  /** Acción del botón volver. Por defecto: history.back() o /tienda. */
  onBack?: () => void;
}

/**
 * Inicializa la interactividad de la ficha de producto sobre `root`
 * (`[data-pdp]`). Sirve tanto para la página completa como para el modal.
 * Devuelve una función que libera los listeners globales (document).
 */
export function initPdp(root: HTMLElement, options: PdpOptions = {}): () => void {
  const ac = new AbortController();
  const { signal } = ac;
  const marquee = root.querySelector<HTMLElement>('[data-marquee]');
  const carousel = root.querySelector<HTMLElement>('[data-carousel]');
  const dotsWrap = root.querySelector<HTMLElement>('[data-dots]');
  const swatches = root.querySelectorAll<HTMLButtonElement>('[data-swatches] .swatch');
  const label = root.querySelector<HTMLElement>('[data-color-label]');
  const productName = root.dataset.productName ?? '';

  // Estado del "diseño propio" activo (null = producto normal). Guarda lo
  // necesario para re-renderizar la sesión al cambiar de color.
  interface CustomState {
    customization: StorefrontCustomization;
    imageUrl: string;
    placement: {
      xPx: number;
      yPx: number;
      widthPx: number;
      heightPx: number;
      rotation?: number;
    };
    productName: string;
    /** Nº total de mockups de la sesión (para el gate de registro). */
    totalMockups: number;
    /** Imágenes ya renderizadas por color (colorId o "__nocolor__"). */
    cache: Record<string, string[]>;
    /** Color activo cuando se hizo el preview gratis. */
    previewColorId: string;
    /** Hex del color del preview (para tintar). */
    previewColorHex: string;
    /** Primera imagen (preview gratis), para el gate. */
    previewImage: string;
  }
  let customState: CustomState | null = null;

  // Alterna el modo "diseño propio": cambia el texto del botón de compra.
  const buyBtnEl = root.querySelector<HTMLButtonElement>('[data-buy] span');
  const setCustomMode = (on: boolean) => {
    if (buyBtnEl) buyBtnEl.textContent = on ? 'Comprar mi diseño' : 'Comprar';
  };

  // --- Carrusel mobile (swipe) ---
  // Reconstruye las slides y los puntos para un color dado.
  const buildCarousel = (images: string[], name: string) => {
    if (!carousel) return;
    carousel.innerHTML = images
      .map(
        (url, i) =>
          `<div class="carousel-slide"><img src="${url}" alt="${name} ${i + 1}" loading="lazy" /></div>`,
      )
      .join('');
    if (dotsWrap) {
      dotsWrap.innerHTML = images
        .map((_, i) => `<span class="dot${i === 0 ? ' active' : ''}"></span>`)
        .join('');
    }
    carousel.scrollTo({ left: 0 });
  };

  // Actualiza el punto activo según la posición de scroll del carrusel.
  const updateDots = () => {
    if (!carousel || !dotsWrap) return;
    const w = carousel.clientWidth || 1;
    const index = Math.round(carousel.scrollLeft / w);
    dotsWrap
      .querySelectorAll('.dot')
      .forEach((d, i) => d.classList.toggle('active', i === index));
  };

  if (carousel) {
    let raf = 0;
    carousel.addEventListener(
      'scroll',
      () => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          updateDots();
        });
      },
      { passive: true },
    );
  }

  // Construye el track completo y reinicia la animación (cambio de layout).
  const buildMarquee = (images: string[], name: string) => {
    if (!marquee || images.length === 0) return;
    const doubled = [...images, ...images];
    marquee.innerHTML = doubled
      .map(
        (url, i) =>
          `<div class="slide"><img src="${url}" alt="${name} ${(i % images.length) + 1}" loading="lazy" /></div>`,
      )
      .join('');
    marquee.style.animation = 'none';
    void marquee.offsetWidth;
    marquee.style.setProperty('--count', String(images.length));
    marquee.style.animation = '';
  };

  // --- Gate de registro (crea tu propia camiseta) ---
  // El gate NO es un overlay global: vive dentro de cada slide bloqueado
  // del marquee. El marquee sigue animándose con normalidad.

  /**
   * Imágenes ORIGINALES del color activo (las del producto antes de
   * personalizar). Se usan de fondo borroso en los slides bloqueados del
   * gate, para insinuar que hay más vistas sin revelar el render propio.
   */
  const activeColorImages = (): string[] => {
    const active = root.querySelector<HTMLElement>(
      '[data-swatches] .swatch.active',
    );
    try {
      const arr = JSON.parse(active?.dataset.images ?? '[]');
      return Array.isArray(arr) ? (arr as string[]) : [];
    } catch {
      return [];
    }
  };

  /**
   * Construye el marquee en modo GATE: la primera imagen (preview gratis,
   * el render del diseño propio) se ve nítida; las demás posiciones usan las
   * imágenes ORIGINALES del color (borrosas), cada una con su botón de
   * registro centrado.
   */
  const buildGatedMarquee = (
    firstImage: string,
    total: number,
    name: string,
  ) => {
    if (!marquee) return;
    const originals = activeColorImages();
    const count = Math.max(total, originals.length, 1);
    const slides: string[] = [];
    for (let i = 0; i < count; i++) {
      if (i === 0) {
        slides.push(
          `<div class="slide"><img src="${firstImage}" alt="${name} ${i + 1}" loading="lazy" /></div>`,
        );
      } else {
        // Slide bloqueado: imagen ORIGINAL del color (borrosa) + CTA.
        const bg = originals[i] ?? originals[originals.length - 1] ?? firstImage;
        slides.push(
          `<div class="slide locked">` +
            `<img src="${bg}" alt="${name} ${i + 1}" loading="lazy" />` +
            `<button type="button" class="slide-gate-btn" data-gate-register>` +
            `Regístrate para ver` +
            `</button>` +
            `</div>`,
        );
      }
    }
    // Duplicado para el bucle del marquee.
    marquee.innerHTML = [...slides, ...slides].join('');
    marquee.style.animation = 'none';
    void marquee.offsetWidth;
    marquee.style.setProperty('--count', String(count));
    marquee.style.animation = '';
    // El marquee sigue animándose normalmente (sin pausar).
  };

  /**
   * Versión gate del carrusel mobile: primera imagen nítida (render propio),
   * el resto son las originales del color borrosas con su botón de registro.
   */
  const buildGatedCarousel = (
    firstImage: string,
    total: number,
    name: string,
  ) => {
    if (!carousel) return;
    const originals = activeColorImages();
    const count = Math.max(total, originals.length, 1);
    const slides: string[] = [];
    for (let i = 0; i < count; i++) {
      if (i === 0) {
        slides.push(
          `<div class="carousel-slide"><img src="${firstImage}" alt="${name} ${i + 1}" loading="lazy" /></div>`,
        );
      } else {
        const bg = originals[i] ?? originals[originals.length - 1] ?? firstImage;
        slides.push(
          `<div class="carousel-slide locked">` +
            `<img src="${bg}" alt="${name} ${i + 1}" loading="lazy" />` +
            `<button type="button" class="slide-gate-btn" data-gate-register>Regístrate para ver</button>` +
            `</div>`,
        );
      }
    }
    carousel.innerHTML = slides.join('');
    if (dotsWrap) {
      dotsWrap.innerHTML = slides
        .map((_, i) => `<span class="dot${i === 0 ? ' active' : ''}"></span>`)
        .join('');
    }
    carousel.scrollTo({ left: 0 });
  };

  const clearGate = () => {
    // Al desbloquear se reconstruye el marquee/carrusel con las imágenes
    // reales, lo que elimina los slides bloqueados y sus botones.
  };

  /**
   * Cambia las imágenes sin reiniciar la posición del slide: si el nuevo
   * color tiene el mismo número de imágenes, solo reemplaza los `src`
   * de los <img> existentes (la animación no se interrumpe). Como las
   * poses son iguales para todos los colores, el conteo siempre coincide.
   */
  const swapMarquee = (images: string[], name: string) => {
    if (!marquee || images.length === 0) return;
    const imgs = marquee.querySelectorAll('img');
    // El track está duplicado: 2 × images.length.
    if (imgs.length !== images.length * 2) {
      buildMarquee(images, name);
      return;
    }
    imgs.forEach((img, i) => {
      const url = images[i % images.length];
      if (img.getAttribute('src') !== url) img.setAttribute('src', url);
      img.setAttribute('alt', `${name} ${(i % images.length) + 1}`);
    });
  };

  // Overlay de carga sobre el escenario (para regenerar diseño propio).
  const stageEl = root.querySelector<HTMLElement>('.stage');
  const showStageLoader = (on: boolean) => {
    if (!stageEl) return;
    stageEl.classList.toggle('loading', on);
  };

  // Abre el modal de registro/login y, al autenticarse, ejecuta onDone.
  const openAuth = async (onDone: () => void) => {
    const { openCustomerAuthModal } = await import(
      './customer-auth-modal'
    );
    openCustomerAuthModal({
      signupOrigin: window.location.pathname,
      onSuccess: () => onDone(),
    });
  };

  /**
   * Renderiza la sesión COMPLETA de un color con sesión de cliente. Maneja
   * la expiración (401 → reabrir login) y el tope por hora (403 → avisar).
   * Devuelve las imágenes o null si no se pudo.
   */
  const renderFullColor = async (
    colorId: string | undefined,
    colorHex: string | undefined,
  ): Promise<string[] | null> => {
    if (!customState) return null;
    const token = getCustomerToken();
    if (!token) return null;
    try {
      const { images } = await renderCustomSession(
        {
          productId: customState.customization.productId,
          sessionId: customState.customization.sessionId,
          imageUrl: customState.imageUrl,
          designSmartObjectUuid:
            customState.customization.designSmartObjectUuid,
          placement: customState.placement,
          colorId,
          colorHex,
        },
        token,
      );
      return images.length ? images : null;
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status === 401) {
        // Sesión expirada: limpiar y pedir login de nuevo.
        clearCustomerSession();
        throw err;
      }
      if (status === 403) {
        window.alert(
          err instanceof Error
            ? err.message
            : 'Alcanzaste el máximo de generaciones por hora.',
        );
        return null;
      }
      return null;
    }
  };

  /**
   * Genera (o reusa de caché) la sesión completa de un color en modo diseño
   * propio y la pinta. Si la sesión expiró (401) reabre el login y reintenta.
   */
  const generateColor = async (
    btn: HTMLButtonElement,
    colorId: string,
  ): Promise<void> => {
    if (!customState) return;
    const cached = customState.cache[colorId];
    if (cached) {
      buildMarquee(cached, customState.productName);
      buildCarousel(cached, customState.productName);
      return;
    }
    showStageLoader(true);
    try {
      const images = await renderFullColor(
        btn.dataset.colorId || undefined,
        btn.dataset.colorHex || undefined,
      );
      if (images && images.length > 0) {
        customState.cache[colorId] = images;
        buildMarquee(images, customState.productName);
        buildCarousel(images, customState.productName);
      }
    } catch (err) {
      // 401: sesión expirada → reabrir login y reintentar este color.
      if ((err as { status?: number }).status === 401) {
        showStageLoader(false);
        await openAuth(() => void generateColor(btn, colorId));
        return;
      }
    } finally {
      showStageLoader(false);
    }
  };

  /**
   * Desbloquea la sesión completa del color del preview: renderiza todas las
   * imágenes (requiere sesión), quita el gate y las pinta. Asume que ya hay
   * sesión de cliente (la verifica el llamador o reabre login si 401).
   */
  const unlockFullImages = async (): Promise<void> => {
    if (!customState) return;
    showStageLoader(true);
    try {
      const colorId =
        customState.previewColorId === '__nocolor__'
          ? undefined
          : customState.previewColorId;
      const images = await renderFullColor(
        colorId,
        customState.previewColorHex || undefined,
      );
      if (images && images.length > 0) {
        customState.cache[customState.previewColorId] = images;
        clearGate();
        buildMarquee(images, customState.productName);
        buildCarousel(images, customState.productName);
      }
    } catch (err) {
      if ((err as { status?: number }).status === 401) {
        showStageLoader(false);
        await openAuth(() => void unlockFullImages());
        return;
      }
    } finally {
      showStageLoader(false);
    }
  };

  // Gate: los botones viven dentro de los slides bloqueados del marquee
  // (se reconstruyen dinámicamente), así que se delega el click en el
  // marquee. Al autenticarse, desbloquea todas las imágenes.
  const onGateClick = async () => {
    if (isCustomerLoggedIn()) {
      await unlockFullImages();
      return;
    }
    await openAuth(() => void unlockFullImages());
  };
  const delegateGate = (el: HTMLElement | null) => {
    if (!el) return;
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-gate-register]')) {
        e.preventDefault();
        void onGateClick();
      }
    });
  };
  delegateGate(marquee);
  delegateGate(carousel);

  swatches.forEach((btn) => {
    btn.addEventListener('click', async () => {
      swatches.forEach((b) => b.classList.toggle('active', b === btn));
      const colorName = btn.dataset.colorName ?? '';
      const altName = colorName ? `${productName} ${colorName}` : productName;
      if (label) label.textContent = colorName;

      // Modo "diseño propio": muestra el color desde caché o lo genera.
      if (customState) {
        const colorId = btn.dataset.colorId || '__nocolor__';
        // Caché: ese color ya se generó en esta sesión → reusar (0 renders).
        const cached = customState.cache[colorId];
        if (cached) {
          buildMarquee(cached, customState.productName);
          buildCarousel(cached, customState.productName);
          return;
        }
        // Requiere sesión de cliente para renderizar la sesión completa.
        if (!isCustomerLoggedIn()) {
          await openAuth(() => void generateColor(btn, colorId));
          return;
        }
        await generateColor(btn, colorId);
        return;
      }

      // Producto normal: cambia a las imágenes pre-generadas del color.
      let images: string[] = [];
      try {
        images = JSON.parse(btn.dataset.images ?? '[]');
      } catch {
        images = [];
      }
      swapMarquee(images, altName);
      buildCarousel(images, altName);
    });
  });

  const priceDisplay = root.querySelector<HTMLElement>('[data-price-display]');
  root.querySelectorAll<HTMLButtonElement>('[data-sizes] .size').forEach((btn) => {
    btn.addEventListener('click', () => {
      root
        .querySelectorAll('[data-sizes] .size')
        .forEach((b) => b.classList.toggle('active', b === btn));
      // Actualiza el precio mostrado según la talla (fallback ya aplicado
      // en el data-price del botón).
      if (priceDisplay && btn.dataset.price) {
        priceDisplay.textContent = btn.dataset.price;
      }
    });
  });

  // --- Modal Guía de tallas ---
  const sizeGuide = document.querySelector<HTMLElement>('[data-size-guide]');
  if (sizeGuide) {
    let prevOverflow = '';
    const openSizeGuide = () => {
      prevOverflow = document.body.style.overflow;
      sizeGuide.hidden = false;
      // Fuerza reflow para que la transición de entrada se aplique.
      void sizeGuide.offsetWidth;
      sizeGuide.classList.add('open');
      document.body.style.overflow = 'hidden';
    };
    const closeSizeGuide = () => {
      sizeGuide.classList.remove('open');
      document.body.style.overflow = prevOverflow;
      // Oculta tras la transición de salida.
      window.setTimeout(() => {
        sizeGuide.hidden = true;
      }, 260);
    };

    root
      .querySelectorAll<HTMLButtonElement>('[data-size-guide-open]')
      .forEach((btn) => btn.addEventListener('click', openSizeGuide));
    sizeGuide
      .querySelectorAll<HTMLElement>('[data-size-guide-close]')
      .forEach((el) => el.addEventListener('click', closeSizeGuide));
    document.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape' && !sizeGuide.hidden) closeSizeGuide();
      },
      { signal },
    );
  }

  // --- Crea tu propia camiseta (modal cargado dinámicamente) ---
  const customBtn = root.querySelector<HTMLButtonElement>('[data-custom-open]');
  if (customBtn) {
    customBtn.addEventListener('click', async () => {
      const payloadEl = root.querySelector<HTMLElement>('[data-custom-payload]');
      if (!payloadEl?.textContent) return;
      let payload: {
        customization:
          | import('./types').StorefrontCustomization
          | null;
        colors: import('./types').StorefrontColor[];
        productName: string;
      };
      try {
        payload = JSON.parse(payloadEl.textContent);
      } catch {
        return;
      }
      // Sin datos de personalización no hay sobre qué renderizar.
      if (!payload.customization) {
        window.alert(
          'Este producto no admite personalización por ahora.',
        );
        return;
      }
      customBtn.disabled = true;
      try {
        // Carga el modal + Konva solo ahora (no en el bundle inicial).
        const { openCustomDesigner } = await import('./custom-designer');
        openCustomDesigner({
          customization: payload.customization,
          productName: payload.productName,
          // El color se toma del swatch activo en el detalle, leído al
          // momento de generar (no hay selector dentro del modal).
          getActiveColorId: () =>
            root.querySelector<HTMLElement>('[data-swatches] .swatch.active')
              ?.dataset.colorId || null,
          getActiveColorHex: () =>
            root.querySelector<HTMLElement>('[data-swatches] .swatch.active')
              ?.dataset.colorHex || null,
          onRendered: async ({
            images,
            totalMockups,
            imageUrl,
            placement,
          }) => {
            if (images.length === 0) return;
            // Color con el que se generó (el activo al momento de generar).
            const activeSwatch = root.querySelector<HTMLElement>(
              '[data-swatches] .swatch.active',
            );
            const colorId = activeSwatch?.dataset.colorId || '__nocolor__';
            const colorHex = activeSwatch?.dataset.colorHex || '';

            // Guarda el estado del diseño propio (aún sin desbloquear).
            customState = {
              customization: payload.customization!,
              imageUrl,
              placement,
              productName: payload.productName,
              totalMockups: Math.max(totalMockups, images.length),
              cache: {},
              previewColorId: colorId,
              previewColorHex: colorHex,
              previewImage: images[0],
            };
            setCustomMode(true);

            if (isCustomerLoggedIn()) {
              // Ya tiene sesión: desbloquea directamente la sesión completa.
              await unlockFullImages();
            } else {
              // Preview gratis: primera imagen nítida, resto borroso con un
              // CTA de registro centrado en cada slide bloqueado.
              buildGatedMarquee(
                images[0],
                customState.totalMockups,
                payload.productName,
              );
              buildGatedCarousel(
                images[0],
                customState.totalMockups,
                payload.productName,
              );
            }
          },
        });
      } finally {
        customBtn.disabled = false;
      }
    });
  }

  // Botón volver: regresa en el historial o cae a /tienda si no hay.
  const backBtn = root.querySelector<HTMLButtonElement>('[data-back]');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      if (options.onBack) {
        options.onBack();
      } else if (window.history.length > 1) {
        window.history.back();
      } else {
        window.location.href = '/tienda';
      }
    });
  }

  // Botón "Comprar": abre WhatsApp con una ficha del producto.
  const buyBtn = root.querySelector<HTMLButtonElement>('[data-buy]');
  if (buyBtn) {
    buyBtn.addEventListener('click', () => {
      const phone = (buyBtn.dataset.phone ?? '').replace(/\D/g, '');
      const name = buyBtn.dataset.name ?? '';
      const code = buyBtn.dataset.code ?? '';
      const url = buyBtn.dataset.url ?? window.location.href;

      // Talla y color seleccionados (si existen en la página).
      const activeSize =
        root.querySelector<HTMLElement>('[data-sizes] .size.active');
      const size =
        activeSize?.dataset.size ??
        activeSize?.textContent?.trim() ??
        '';
      const color = root.querySelector<HTMLElement>('[data-color-label]')?.textContent?.trim() ?? '';
      // Precio: el de la talla activa (ya con fallback) o el mostrado.
      const priceText =
        activeSize?.dataset.price ??
        root.querySelector<HTMLElement>('[data-price-display]')?.textContent?.trim() ??
        '';

      // Ficha del producto para el mensaje.
      const lines = [
        '¡Hola! Quiero comprar este producto:',
        '',
        `*${name}*`,
        code ? `Código: ${code}` : '',
        color ? `Color: ${color}` : '',
        size ? `Talla: ${size}` : '',
        priceText ? `Precio: ${priceText}` : '',
        '',
        url,
      ].filter(Boolean);

      const text = encodeURIComponent(lines.join('\n'));
      const waUrl = phone
        ? `https://wa.me/${phone}?text=${text}`
        : `https://wa.me/?text=${text}`;
      window.open(waUrl, '_blank', 'noopener');
    });
  }

  return () => ac.abort();
}
