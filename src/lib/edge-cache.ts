export const MATRIX_CACHE_VERSION =
  typeof __MATRIX_BUILD_ID__ !== 'undefined' ? __MATRIX_BUILD_ID__ : 'dev-local';

export function buildCacheKeyRequest(url: URL): Request {
  const normalized = new URL(url.origin + url.pathname);
  normalized.searchParams.set('_v', MATRIX_CACHE_VERSION);
  return new Request(normalized.toString(), { method: 'GET' });
}

export function getEdgeCache(): Cache | null {
  try {
    const cs = (globalThis as unknown as { caches?: { default?: Cache } }).caches;
    return cs?.default ?? null;
  } catch {
    return null;
  }
}

export function attachSecurityHeaders(headers: Headers): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
}
