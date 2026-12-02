import type { Brand } from './brand';
import { structuredDataVariants } from './image-variants';
import { getDefaultSize } from './storefront';
import type { StorefrontProduct } from './types';

/** Serializa JSON-LD seguro para incrustar en <script> (escapa `<`). */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

const toAmount = (cents: number): string => (cents / 100).toFixed(2);

export interface ProductSeo {
  jsonLd: Record<string, unknown>[];
  /** Pares property/content de las metas `product:*` (Meta, Pinterest). */
  productMeta: { property: string; content: string }[];
  /** Imagen principal, para precargar. */
  preloadImage: string | null;
}

/**
 * Datos estructurados (schema.org Product + BreadcrumbList) y metas de
 * producto. Solo incluye lo que la API realmente conoce: sin precio o moneda
 * no se emite `offers` (Google lo rechazaría).
 */
export function buildProductSeo(opts: {
  product: StorefrontProduct;
  brand: Brand;
  productUrl: string;
  origin: string;
}): ProductSeo {
  const { product, brand, productUrl, origin } = opts;
  const currency = brand.currency ?? product.currency;

  // Imágenes únicas (portada primero), máx. 10.
  const images = Array.from(
    new Set(
      [product.cover, ...product.colors.flatMap((c) => c.images)].filter(
        (u): u is string => !!u,
      ),
    ),
  ).slice(0, 10);
  // Primero la portada en 1:1, 4:3 y 16:9 (recomendado por Google), luego
  // las imágenes originales de cada vista.
  const variants = structuredDataVariants(images[0]).map((v) => v.url);
  const imageList = [...variants, ...images].slice(0, 13);

  // Precio de la oferta: el de la talla predefinida o, si no tiene, el general.
  const size = getDefaultSize(product);
  const priceCents = size?.priceCents ?? product.priceCents;
  const leadMin = product.leadTimeMinDays ?? null;
  const leadMax = product.leadTimeMaxDays ?? null;
  const hasPrice = typeof priceCents === 'number' && priceCents > 0;

  // Todo se fabrica sobre pedido: siempre se puede pedir, así que Google
  // recibe InStock (PreOrder/BackOrder implican una fecha de salida o
  // reposición que no aplica).
  const offers: Record<string, unknown> | undefined =
    currency && hasPrice
      ? {
          '@type': 'Offer',
          price: toAmount(priceCents as number),
          priceCurrency: currency,
          availability: 'https://schema.org/InStock',
          itemCondition: 'https://schema.org/NewCondition',
          url: productUrl,
          seller: { '@type': 'Organization', name: brand.name },
          // Tiempo de fabricación sobre pedido (días).
          ...(leadMin != null && leadMax != null
            ? {
                shippingDetails: {
                  '@type': 'OfferShippingDetails',
                  deliveryTime: {
                    '@type': 'ShippingDeliveryTime',
                    handlingTime: {
                      '@type': 'QuantitativeValue',
                      minValue: leadMin,
                      maxValue: leadMax,
                      unitCode: 'DAY',
                    },
                  },
                },
              }
            : {}),
        }
      : undefined;

  const colorNames = product.colors.map((c) => c.name).filter(Boolean);
  const description =
    product.description ?? product.productDescription ?? undefined;

  const productLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    '@id': `${productUrl}#product`,
    name: product.name,
    url: productUrl,
    ...(description ? { description } : {}),
    ...(imageList.length ? { image: imageList } : {}),
    ...(product.code ? { sku: product.code } : {}),
    brand: { '@type': 'Brand', name: product.brand ?? brand.name },
    ...(product.category ? { category: product.category } : {}),
    ...(product.composition ? { material: product.composition } : {}),
    ...(colorNames.length ? { color: colorNames.join(', ') } : {}),
    ...(offers ? { offers } : {}),
  };

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Inicio', item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: 'Tienda', item: `${origin}/tienda` },
      { '@type': 'ListItem', position: 3, name: product.name, item: productUrl },
    ],
  };

  const productMeta: { property: string; content: string }[] = [
    { property: 'product:brand', content: product.brand ?? brand.name },
    // Valor de Meta para productos que se fabrican al recibir el pedido.
    { property: 'product:availability', content: 'available for order' },
    { property: 'product:condition', content: 'new' },
  ];
  if (product.code) {
    productMeta.push({ property: 'product:retailer_item_id', content: product.code });
  }
  if (currency && hasPrice) {
    productMeta.push(
      { property: 'product:price:amount', content: toAmount(priceCents as number) },
      { property: 'product:price:currency', content: currency },
    );
  }

  return {
    jsonLd: [productLd, breadcrumb],
    productMeta,
    preloadImage: images[0] ?? null,
  };
}
