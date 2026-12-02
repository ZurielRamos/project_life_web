import type { APIRoute } from 'astro';
import { getBrand, getRequestOrigin } from '../lib/brand';
import { listStorefrontDesigns } from '../lib/storefront';

const PAGE_SIZE = 60; // máximo que acepta la API
const MAX_URLS = 50_000; // límite del protocolo sitemap

const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export const GET: APIRoute = async ({ request, url, locals }) => {
  const origin = getRequestOrigin(request, url).origin;
  const brand = getBrand(locals.store);
  const store = locals.store?.slug;

  const paths: string[] = ['/', '/tienda', '/contacto'];
  for (const p of brand.site.pages) {
    if (p.published && /^[a-z0-9-]+$/i.test(p.slug)) {
      paths.push(`/p/${p.slug}`);
    }
  }

  // Productos: se pagina el catálogo de la tienda.
  if (store) {
    for (let offset = 0; paths.length < MAX_URLS; offset += PAGE_SIZE) {
      const page = await listStorefrontDesigns({
        store,
        limit: PAGE_SIZE,
        offset,
        sort: 'newest',
      });
      for (const item of page.items) {
        if (item.slug) paths.push(`/producto/${encodeURIComponent(item.slug)}`);
      }
      if (page.items.length < PAGE_SIZE || offset + PAGE_SIZE >= page.total) break;
    }
  }

  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths
      .slice(0, MAX_URLS)
      .map((p) => `  <url><loc>${esc(origin + p)}</loc></url>`)
      .join('\n') +
    '\n</urlset>\n';

  return new Response(store ? body : '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>\n', {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
