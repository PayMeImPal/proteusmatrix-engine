import { defineMiddleware } from 'astro:middleware';
import {
  attachSecurityHeaders,
  buildCacheKeyRequest,
  getEdgeCache,
  MATRIX_CACHE_VERSION,
} from './lib/edge-cache';

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;

  if (url.hostname === 'www.proteusmatrix.com') {
    return Response.redirect(
      `https://proteusmatrix.com${url.pathname}${url.search}`,
      301
    );
  }

  if (
    request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/_astro/')
  ) {
    const res = await next();
    attachSecurityHeaders(res.headers);
    return res;
  }

  const edgeCache = getEdgeCache();
  const cacheKey = buildCacheKeyRequest(url);

  if (edgeCache) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) {
      const hit = new Response(cached.body, cached);
      hit.headers.set('X-Matrix-Edge-Cache', 'HIT');
      attachSecurityHeaders(hit.headers);
      return hit;
    }
  }

  const response = await next();
  if (response.status === 200) {
    const headers = new Headers(response.headers);
    const isXml = url.pathname.endsWith('.xml') || url.pathname === '/robots.txt';
    headers.set(
      'Cache-Control',
      isXml
        ? 'public, max-age=3600, s-maxage=86400'
        : 'public, max-age=0, must-revalidate, s-maxage=86400, stale-while-revalidate=604800'
    );
    headers.set('ETag', `"${MATRIX_CACHE_VERSION}-${url.pathname}"`);
    headers.set('X-Matrix-Edge-Cache', 'MISS');
    attachSecurityHeaders(headers);

    const cacheable = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });

    if (edgeCache) {
      const waitUntil = context.locals.runtime?.ctx?.waitUntil;
      const putPromise = edgeCache.put(cacheKey, cacheable.clone());
      if (typeof waitUntil === 'function') {
        waitUntil(putPromise);
      }
    }
    return cacheable;
  }

  attachSecurityHeaders(response.headers);
  return response;
});
