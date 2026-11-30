import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { applyD1Migrations, env, SELF, type D1Migration } from 'cloudflare:test';

declare module 'cloudflare:test' {
  interface ProvidedEnv {
    DB: D1Database;
    TEST_MIGRATIONS: D1Migration[];
  }
}

const BASE_URL = 'http://example.com';
const ENDPOINT = `${BASE_URL}/api/agent-enquiry`;

const VALID_BODY = {
  operator: 'Acme Corp',
  use_case:
    'We run an AI agent that generates trading signals for a DeFi protocol and require Proof of Inference on each output.',
  contact: { email: 'eng@acmecorp.com' },
};

function post(body: unknown, headers: Record<string, string> = {}) {
  return SELF.fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM enquiries').run();
  await env.DB.prepare('DELETE FROM rate_limit_events').run();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('POST /api/agent-enquiry', () => {
  describe('202 accepted', () => {
    it('accepts a valid minimal request', async () => {
      const res = await post(VALID_BODY);
      expect(res.status).toBe(202);
      const body = await res.json<Record<string, unknown>>();
      expect(body.status).toBe('accepted');
      expect(body.reference_id).toMatch(/^enq_[0-9a-f]{8}$/);
      expect(body.message).toBeTypeOf('string');
      expect(body.estimated_response).toBe('P1D');
    });

    it('accepts all optional fields', async () => {
      const res = await post({
        ...VALID_BODY,
        agent_id: 'acme-trading-agent-v2',
        model: 'claude-sonnet-4-6',
        scale: '~50k inferences/day',
        questions: ['What latency overhead?', 'Do you support custom architectures?'],
        contact: { email: 'eng@acmecorp.com', webhook: 'https://acmecorp.com/webhooks/il' },
      });
      expect(res.status).toBe(202);
    });

    it('stores the enquiry in D1', async () => {
      await post(VALID_BODY);
      const row = await env.DB.prepare('SELECT * FROM enquiries').first<Record<string, unknown>>();
      expect(row).not.toBeNull();
      expect(row!.operator).toBe('Acme Corp');
      expect(row!.contact_email).toBe('eng@acmecorp.com');
      expect(row!.id).toMatch(/^enq_[0-9a-f]{8}$/);
    });

    it('stores questions as JSON', async () => {
      const questions = ['Question one?', 'Question two?'];
      await post({ ...VALID_BODY, questions });
      const row = await env.DB.prepare('SELECT questions_json FROM enquiries').first<{
        questions_json: string;
      }>();
      expect(JSON.parse(row!.questions_json)).toEqual(questions);
    });
  });

  describe('400 bad request', () => {
    it('rejects non-JSON body', async () => {
      const res = await SELF.fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: 'not valid json{',
      });
      expect(res.status).toBe(400);
    });

    it('rejects missing operator', async () => {
      const { operator: _, ...body } = VALID_BODY;
      expect((await post(body)).status).toBe(400);
    });

    it('rejects empty operator', async () => {
      expect((await post({ ...VALID_BODY, operator: '   ' })).status).toBe(400);
    });

    it('rejects missing use_case', async () => {
      const { use_case: _, ...body } = VALID_BODY;
      expect((await post(body)).status).toBe(400);
    });

    it('rejects use_case shorter than 50 characters', async () => {
      const res = await post({ ...VALID_BODY, use_case: 'Too short.' });
      expect(res.status).toBe(400);
      const body = await res.json<{ message: string }>();
      expect(body.message).toContain('50 characters');
    });

    it('rejects missing contact', async () => {
      const { contact: _, ...body } = VALID_BODY;
      expect((await post(body)).status).toBe(400);
    });

    it('rejects contact without email', async () => {
      expect((await post({ ...VALID_BODY, contact: {} })).status).toBe(400);
    });

    it('rejects malformed contact.email', async () => {
      expect(
        (await post({ ...VALID_BODY, contact: { email: 'not-an-email' } })).status,
      ).toBe(400);
    });

    it('rejects questions with more than 10 items', async () => {
      const res = await post({ ...VALID_BODY, questions: new Array(11).fill('Question?') });
      expect(res.status).toBe(400);
    });

    it('rejects questions that is not an array', async () => {
      expect((await post({ ...VALID_BODY, questions: 'not an array' })).status).toBe(400);
    });

    it('rejects a body larger than 32 KiB with 413', async () => {
      const res = await post({ ...VALID_BODY, scale: 'x'.repeat(40 * 1024) });
      expect(res.status).toBe(413);
    });

    it('rejects an operator longer than 200 characters', async () => {
      expect((await post({ ...VALID_BODY, operator: 'x'.repeat(201) })).status).toBe(400);
    });

    it('rejects a use_case longer than 5000 characters', async () => {
      expect((await post({ ...VALID_BODY, use_case: 'x'.repeat(5001) })).status).toBe(400);
    });

    it('rejects a question longer than 1000 characters', async () => {
      expect((await post({ ...VALID_BODY, questions: ['x'.repeat(1001)] })).status).toBe(400);
    });

    it('rejects a contact.webhook that is not https', async () => {
      for (const webhook of ['http://example.com/hook', 'file:///etc/passwd', 'not a url']) {
        const res = await post({ ...VALID_BODY, contact: { email: 'eng@acmecorp.com', webhook } });
        expect(res.status).toBe(400);
      }
    });

    it('accepts an https contact.webhook', async () => {
      const res = await post({
        ...VALID_BODY,
        contact: { email: 'eng@acmecorp.com', webhook: 'https://acmecorp.com/hook' },
      });
      expect(res.status).toBe(202);
    });
  });

  describe('429 rate limiting', () => {
    const IP = { 'CF-Connecting-IP': '1.2.3.4' };

    function enquiryCount() {
      return env.DB.prepare('SELECT count(*) AS n FROM enquiries').first<{ n: number }>();
    }

    it('accepts five submissions from one IP and rejects the sixth', async () => {
      const statuses = [];
      for (let i = 0; i < 6; i++) statuses.push((await post(VALID_BODY, IP)).status);
      expect(statuses).toEqual([202, 202, 202, 202, 202, 429]);
    });

    it('rate-limits by agent_id when provided, regardless of IP', async () => {
      const body = { ...VALID_BODY, agent_id: 'my-agent-id' };
      await post(body, { 'CF-Connecting-IP': '1.2.3.4' });
      const res = await post(body, { 'CF-Connecting-IP': '5.6.7.8' });
      expect(res.status).toBe(429);
    });

    it('caps agent_id rotation from one IP at the IP limit', async () => {
      const statuses = [];
      for (let i = 0; i < 8; i++) {
        statuses.push((await post({ ...VALID_BODY, agent_id: `rotated-${i}` }, IP)).status);
      }
      expect(statuses).toEqual([202, 202, 202, 202, 202, 429, 429, 429]);
    });

    it('does not use the IP slot when the agent_id is already limited', async () => {
      const body = { ...VALID_BODY, agent_id: 'repeat-agent' };
      await post(body, IP);
      for (let i = 0; i < 3; i++) expect((await post(body, IP)).status).toBe(429);
      const statuses = [];
      for (let i = 0; i < 5; i++) {
        statuses.push((await post({ ...VALID_BODY, agent_id: `fresh-${i}` }, IP)).status);
      }
      expect(statuses).toEqual([202, 202, 202, 202, 429]);
    });

    it('ignores a client supplied X-Forwarded-For header', async () => {
      for (let i = 0; i < 5; i++) await post(VALID_BODY, IP);
      const res = await post(VALID_BODY, { ...IP, 'X-Forwarded-For': '9.9.9.9' });
      expect(res.status).toBe(429);
    });

    it('accepts no more than the limit from concurrent submissions', async () => {
      const results = await Promise.all(
        Array.from({ length: 40 }, () => post({ ...VALID_BODY, agent_id: 'burst' }, IP))
      );
      expect(results.filter((r) => r.status === 202)).toHaveLength(1);
      expect((await enquiryCount())!.n).toBe(1);
    });

    it('accepts no more than the IP limit from concurrent rotated agent_ids', async () => {
      const results = await Promise.all(
        Array.from({ length: 40 }, (_, i) => post({ ...VALID_BODY, agent_id: `burst-${i}` }, IP))
      );
      expect(results.filter((r) => r.status === 202)).toHaveLength(5);
      expect((await enquiryCount())!.n).toBe(5);
    });

    it('accepts again once the 24 hour window has passed', async () => {
      for (let i = 0; i < 5; i++) await post(VALID_BODY, IP);
      await env.DB.prepare(
        "UPDATE rate_limit_events SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-25 hours')"
      ).run();
      expect((await post(VALID_BODY, IP)).status).toBe(202);
    });

    it('returns a rate limit error body', async () => {
      const body = { ...VALID_BODY, agent_id: 'one-shot' };
      await post(body);
      const res = await post(body);
      const json = await res.json<{ error: string; message: string }>();
      expect(json.error).toBe('rate_limit_exceeded');
      expect(json.message).toBeTypeOf('string');
    });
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
    expect((await SELF.fetch(`${BASE_URL}/agent-enquiry-api.yaml`)).status).toBe(429);
    await new Promise((r) => setTimeout(r, 50));
    expect((await SELF.fetch(`${BASE_URL}/agent-enquiry-api.yaml`)).status).toBe(200);
    expect(upstreamFetch).toHaveBeenCalledTimes(2);
  });
});
