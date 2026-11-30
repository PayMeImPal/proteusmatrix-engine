import type { APIRoute } from 'astro';
import { MATRIX_CATEGORIES, MATRIX_TOOLS } from '../../data/matrix-registry';
import { SITEMAP_CHUNK_SIZE } from '../sitemap-index.xml';

export const prerender = false;

export const GET: APIRoute = async ({ params, url }) => {
  const chunkParam = (params.chunk ?? '').replace(/\.xml$/, '');
  const origin = (import.meta.env.SITE_ORIGIN || url.origin).replace(/\/$/, '');

  let urls: string[] = [];
  if (chunkParam === 'core') {
    urls = [
      `${origin}/`,
      `${origin}/matrix`,
      `${origin}/privacy`,
      `${origin}/terms`,
      ...Object.keys(MATRIX_CATEGORIES).map((c) => `${origin}/category/${c}`),
    ];
  } else {
    const m = /^tools-(\d+)$/.exec(chunkParam);
    if (!m) {
      return new Response('Not Found', { status: 404 });
    }
    const page = Number(m[1]);
    const start = (page - 1) * SITEMAP_CHUNK_SIZE;
    const slice = MATRIX_TOOLS.slice(start, start + SITEMAP_CHUNK_SIZE);
    if (slice.length === 0) {
      return new Response('Not Found', { status: 404 });
    }
    urls = slice.map((t) => `${origin}/${t.slug}`);
  }

  const body = urls
    .map((loc) => `  <url><loc>${loc}</loc><changefreq>weekly</changefreq></url>`)
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=86400',
    },
  });
};
