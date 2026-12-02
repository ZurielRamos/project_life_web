import type { APIRoute } from 'astro';

export const prerender = false;

const API_URL = import.meta.env.PUBLIC_API_URL ?? 'http://localhost:3000/api';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Un visitante sin cuenta guarda o quita un favorito (llega por sendBeacon,
 * mismo origen). Se reenvía a la API con la tienda de este dominio, solo
 * para la métrica de "más guardados".
 */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    const body = JSON.parse(await request.text()) as { designId?: string; action?: string };
    const store = locals.store?.slug;
    if (store && UUID.test(body.designId ?? '') && (body.action === 'add' || body.action === 'remove')) {
      await fetch(`${API_URL}/storefront/favorites/event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ designId: body.designId, action: body.action, store }),
      });
    }
  } catch {
    /* la métrica nunca debe fallar de cara al cliente */
  }
  return new Response(null, { status: 204 });
};
