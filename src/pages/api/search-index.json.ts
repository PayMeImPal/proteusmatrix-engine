import type { APIRoute } from 'astro';
import { buildSearchIndex } from '../../data/matrix-registry';

export const prerender = true;

export const GET: APIRoute = async () => {
  const index = buildSearchIndex();
  return new Response(JSON.stringify(index), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
};
