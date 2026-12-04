import { Hono } from 'hono';
import { cors } from 'hono/cors';

const CONTENT_TYPES: Record<string, string> = {
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  json: 'application/json',
};

const GITHUB_RAW_BASE = 'https://raw.githubusercontent.com/inference-labs-inc/agent-kit/main';

const CACHEABLE_STATUSES = new Set([200, 404]);

const PROXIED_FILES = new Set([
  'llms.txt',
  'llms-full.txt',
  'brand-guide.md',
  'DESIGN.md',
]);

const app = new Hono();

app.use('*', cors({ origin: '*' }));

app.get('/:filename', async (c) => {
  const filename = c.req.param('filename');

  if (!PROXIED_FILES.has(filename)) {
    return c.json({ error: 'not_found', message: 'File not available at this endpoint.' }, 404);
  }

  const cache = caches.default;
  const cacheUrl = new URL(c.req.url);
  cacheUrl.search = '';
  const cacheKey = new Request(cacheUrl.toString());

  const cached = await cache.match(cacheKey);
  if (cached) {
    const dateHeader = cached.headers.get('Date');
    const age = dateHeader
      ? Math.max(0, Math.floor((Date.now() - new Date(dateHeader).getTime()) / 1000))
      : 0;
    const headers = new Headers(cached.headers);
    headers.set('Age', String(age));
    headers.set('X-Cache', 'HIT');
    return new Response(cached.body, { status: cached.status, headers });
  }

  const ext = filename.split('.').pop() ?? '';
  const contentType = CONTENT_TYPES[ext] ?? 'application/octet-stream';
  const githubUrl = `${GITHUB_RAW_BASE}/${filename}`;

  const upstream = await fetch(githubUrl);
  const body = await upstream.arrayBuffer();

  const responseHeaders = new Headers({
    'Content-Type': contentType,
    'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
    'X-Cache': 'MISS',
  });

  if (CACHEABLE_STATUSES.has(upstream.status)) {
    c.executionCtx.waitUntil(
      cache.put(cacheKey, new Response(body.slice(0), { status: upstream.status, headers: responseHeaders }))
    );
  }

  return new Response(body, { status: upstream.status, headers: responseHeaders });
});

export default app;
