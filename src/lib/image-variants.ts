/**
 * Variantes de imagen para metadatos (Open Graph, JSON-LD, Merchant).
 *
 * Los renders viven en Cloudinary, así que se derivan con transformaciones de
 * URL sin renderizar de nuevo. `c_lpad` ajusta la imagen al lienzo sin
 * recortar la prenda y sin ampliarla (solo reduce): el lienzo siempre mide
 * exactamente `w`×`h`, por lo que las dimensiones declaradas son reales.
 * Las URLs son estables (sin parámetros variables), como pide Merchant.
 */
const CLOUDINARY =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

export interface ImageVariant {
  url: string;
  width: number;
  height: number;
  /** MIME de la variante (siempre JPEG: máxima compatibilidad). */
  type: 'image/jpeg';
}

/**
 * JPG de `w`×`h` con la imagen centrada sobre fondo blanco. Devuelve null si
 * la URL no es de Cloudinary (no se puede transformar).
 */
export function imageVariant(
  url: string | null | undefined,
  w: number,
  h: number,
): ImageVariant | null {
  if (!url) return null;
  const m = CLOUDINARY.exec(url);
  if (!m) return null;
  // La extensión decide el formato de entrega: se fuerza a .jpg.
  const path = m[2].replace(/\.(webp|png|jpe?g|avif)$/i, '.jpg');
  return {
    url: `${m[1]}c_lpad,w_${w},h_${h},b_white,q_auto:good/${path}`,
    width: w,
    height: h,
    type: 'image/jpeg',
  };
}

/** Open Graph / Twitter: 1200×630 (1,91:1). */
export const ogVariant = (url: string | null | undefined) =>
  imageVariant(url, 1200, 630);

/** Proporciones que Google recomienda en datos estructurados: 1:1, 4:3, 16:9. */
export function structuredDataVariants(
  url: string | null | undefined,
): ImageVariant[] {
  return [
    imageVariant(url, 1500, 1500),
    imageVariant(url, 1200, 900),
    imageVariant(url, 1280, 720),
  ].filter((v): v is ImageVariant => v !== null);
}
