import type { APIRoute } from 'astro';
import { MATRIX_TOOLS } from '../data/matrix-registry';

export const prerender = false;
export const SITEMAP_CHUNK_SIZE = 250;

export const GET: APIRoute = async ({ url }) => {
  const origin = (import.meta.env.SITE_ORIGIN || url.origin).replace(/\/$/, '');
  const totalChunks = Math.ceil(MATRIX_TOOLS.length / SITEMAP_CHUNK_SIZE);

  const entries: string[] = [`  <sitemap><loc>${origin}/sitemaps/core.xml</loc></sitemap>`];
  for (let i = 1; i <= totalChunks; i++) {
    entries.push(`  <sitemap><loc>${origin}/sitemaps/tools-${i}.xml</loc></sitemap>`);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</sitemapindex>\n`;
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
};
