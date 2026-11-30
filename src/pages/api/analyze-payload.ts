import type { APIRoute } from 'astro';
import { handleAnalyzeRequest } from '../../lib/server-analyzer';

export const prerender = false;

export const OPTIONS: APIRoute = async () => {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: 'POST, OPTIONS',
      'Cache-Control': 'no-store',
    },
  });
};

export const POST: APIRoute = async ({ request }) => {
  return handleAnalyzeRequest(request);
};
