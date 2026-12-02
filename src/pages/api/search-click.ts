import type { APIRoute } from 'astro';

export const prerender = false;

const API_URL = import.meta.env.PUBLIC_API_URL ?? 'http://localhost:3000/api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Clic en un resultado de búsqueda (llega por sendBeacon desde /tienda, mismo
 * origen) y se reenvía a la API. Mide la efectividad del buscador.
 */
export const POST: APIRoute = async ({ request }) => {
  try {
    const body = JSON.parse(await request.text()) as {
      searchId?: string;
      designId?: string;
      position?: number;
    };
    if (UUID.test(body.searchId ?? '') && UUID.test(body.designId ?? '')) {
      await fetch(`${API_URL}/storefront/search/click`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          searchId: body.searchId,
          designId: body.designId,
          position: Math.max(0, Math.min(10000, Math.floor(Number(body.position) || 0))),
        }),
      });
    }
  } catch {
    /* el registro de clics nunca debe fallar de cara al cliente */
  }
  return new Response(null, { status: 204 });
};
