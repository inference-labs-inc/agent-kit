import { describe, it, expect, afterEach, vi } from 'vitest';
import { SELF } from 'cloudflare:test';

const BASE_URL = 'http://example.com';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('retired agent enquiry API', () => {
  it('no longer accepts enquiries', async () => {
    const upstreamFetch = vi.spyOn(globalThis, 'fetch');
    const res = await SELF.fetch(`${BASE_URL}/api/agent-enquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(res.status).toBe(404);
    expect(upstreamFetch).not.toHaveBeenCalled();
  });

  it('no longer serves the enquiry spec', async () => {
    const upstreamFetch = vi.spyOn(globalThis, 'fetch');
    const res = await SELF.fetch(`${BASE_URL}/agent-enquiry-api.yaml`);
    expect(res.status).toBe(404);
    expect(upstreamFetch).not.toHaveBeenCalled();
  });
});

describe('GET /:filename', () => {
  it('proxies DESIGN.md when requested', async () => {
    const upstreamFetch = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response('# DESIGN.md\n', {
          status: 200,
          headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
        })
    );

    const res = await SELF.fetch(`${BASE_URL}/DESIGN.md`);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('# DESIGN.md\n');
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(upstreamFetch).toHaveBeenCalledWith(
      'https://raw.githubusercontent.com/inference-labs-inc/agent-kit/main/DESIGN.md'
    );
  });

  it('returns 404 for files outside the allowlist', async () => {
    const res = await SELF.fetch(`${BASE_URL}/not-allowed.md`);

    expect(res.status).toBe(404);
    expect(await res.json<{ error: string }>()).toMatchObject({ error: 'not_found' });
  });

  it('serves one cached copy for every query string', async () => {
    const upstreamFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response('# brand\n', { status: 200 }));
    expect((await SELF.fetch(`${BASE_URL}/brand-guide.md?a=1`)).status).toBe(200);
    await new Promise((r) => setTimeout(r, 50));
    const second = await SELF.fetch(`${BASE_URL}/brand-guide.md?b=2`);
    expect(second.headers.get('X-Cache')).toBe('HIT');
    expect(upstreamFetch).toHaveBeenCalledTimes(1);
  });

  it('does not cache an upstream 429', async () => {
    const upstreamFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementationOnce(async () => new Response('slow down', { status: 429 }))
      .mockImplementation(async () => new Response('ok', { status: 200 }));
    expect((await SELF.fetch(`${BASE_URL}/llms.txt`)).status).toBe(429);
    await new Promise((r) => setTimeout(r, 50));
    expect((await SELF.fetch(`${BASE_URL}/llms.txt`)).status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledTimes(2);
  });
});
