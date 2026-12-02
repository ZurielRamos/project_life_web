import type { APIRoute } from 'astro';
import { getRequestOrigin } from '../lib/brand';

export const GET: APIRoute = ({ request, url, locals }) => {
  const origin = getRequestOrigin(request, url).origin;
  // Sin tienda (desarrollo / previews de Vercel): no indexar.
  const lines = locals.store
    ? [
        'User-agent: *',
        'Allow: /',
        'Disallow: /perfil',
        'Disallow: /configuracion',
        'Disallow: /api/',
        'Disallow: /producto/*/fragment',
        '',
        `Sitemap: ${origin}/sitemap.xml`,
      ]
    : ['User-agent: *', 'Disallow: /'];
  return new Response(lines.join('\n') + '\n', {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
};
