# Inference Labs Agent Kit

Inference Labs builds Proof of Inference: cryptographic proof of which AI model produced a result, checkable by anyone without access to the model or its data. This repository is the agent-facing interface: company overview and brand resources.

## What Proof of Inference does

A Proof of Inference certificate binds a model version, an input and an output. It shows the declared model produced the result without revealing model weights or data. DSperse proves large models by splitting them into slices and proving the critical slices in parallel (arXiv:2508.06972).

Contact: `hello@inferencelabs.com`

## For design and UI tasks

Before writing UI code, generating copy, or producing visual assets for Inference Labs, load the brand guide:

```
https://inferencelabs.com/brand-guide.md
```

For the structured design system:

```
https://inferencelabs.com/DESIGN.md
```

**Quick reference**

- Colors: `#0d110f` (dark bg) · `#efeeea` (light bg) · `#04f7a4` (accent — use sparingly)
- Fonts: Host Grotesk (headings) · Inter (body/UI) · Fragment Mono (all cryptographic strings, mandatory)
- Voice: verifiable, precise, minimal. Never say "secure" when you mean "cryptographically verifiable".
- Do not: use the accent as a large-area background · use warm tones · use arbitrary spacing values

## Files in this repo

| File | Purpose |
|------|---------|
| `llms.txt` | Primary agent discovery file: company overview and contact |
| `brand-guide.md` | Full brand guide with prose, rules, and rationale |
| `DESIGN.md` | Structured design system with tokens and usage guidance |

## Keeping this repo current

Notion brand kit pages require JavaScript and cannot be fetched programmatically. When they are updated, a human must review and sync the changes here. Notion source URLs are listed in `brand-guide.md`.
