# Inference Labs Agent Kit

This repository is the public agent interface for [Inference Labs](https://inferencelabs.com). It holds the company overview and the brand resources that AI agents read when they work with or evaluate Inference Labs.

It also contains the Cloudflare Worker that serves these files from the Inference Labs domain.

---

## For AI agents

Start with [`llms.txt`](./llms.txt). It describes Proof of Inference and gives the contact address: hello@inferencelabs.com.

The worker serves the files in this repository at these URLs:

| File | URL |
|------|-----|
| `llms.txt` | `https://inferencelabs.com/llms.txt` |
| `brand-guide.md` | `https://inferencelabs.com/brand-guide.md` |
| `DESIGN.md` | `https://inferencelabs.com/DESIGN.md` |

---

## Repository contents

| File | Purpose |
|------|---------|
| `llms.txt` | Primary agent discovery file: company overview and contact |
| `brand-guide.md` | Full brand guide: typography, color, voice, layout rules |
| `DESIGN.md` | Structured design system with tokens and sectioned guidance |
| `worker/` | Cloudflare Worker: file proxy |

---

## Worker

The `worker/` directory contains a single Cloudflare Worker built with [Hono](https://hono.dev). It serves `GET /:filename` for the files listed above. It reads each file from GitHub and caches it at the Cloudflare edge (5 min TTL, 1 hour stale-while-revalidate). All other paths return 404.

### Stack

- [Cloudflare Workers](https://workers.cloudflare.com) + [Wrangler](https://developers.cloudflare.com/workers/wrangler/)
- [Hono](https://hono.dev) for routing
- [Vitest](https://vitest.dev) + [`@cloudflare/vitest-pool-workers`](https://www.npmjs.com/package/@cloudflare/vitest-pool-workers) for tests (runs inside Workerd)

### Development

```bash
cd worker
pnpm install
pnpm dev          # local dev server via wrangler
pnpm test         # run tests in Workerd runtime
pnpm typecheck    # TypeScript check
```

### Deployment

```bash
pnpm deploy
```

Routes in the Cloudflare dashboard send the top-level file paths on `inferencelabs.com` to this worker.

---

## License

[MIT](./LICENSE) — Inference Labs
