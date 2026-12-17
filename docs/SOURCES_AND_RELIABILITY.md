# Sources and reliability

## Classification

| Class | Meaning | Verification note |
|-------|---------|-------------------|
| `official_primary` | Vendor/company blogs | Primary for their own announcements; **not** independent verification |
| `official_advisory` | Government advisories (e.g. CISA) | Authoritative for listed advisories |
| `independent_press` | Established journalism | Useful reporting; may still relay press releases |
| `technical_publication` | IEEE Spectrum, regional tech press | Technical depth varies |
| `academic` | Research orgs / arXiv | Preprints ≠ peer review |
| `community` | Ecosystem blogs (e.g. Hugging Face) | Discovery signal; not proof |

## Configured sources

Seeded sources include OpenAI, DeepMind, Google AI/Research, Hugging Face, Mistral, NVIDIA, AWS ML, GitHub, Meta Engineering, Microsoft Research, Cloudflare, Ollama, Apple ML Research, PyTorch, CISA, Ars Technica AI, TechCrunch AI, Gadgets 360 (EN/HI), 91mobiles Hindi, arXiv (cs.AI/CL/LG/CR), plus:

- MIT Technology Review (`https://www.technologyreview.com/feed/`)
- The Register (`https://www.theregister.com/headlines.atom`)
- IEEE Spectrum (`https://spectrum.ieee.org/feeds/feed.rss`)

**Reuters Technology** was not added with an invented URL — add via `/addsource` only after confirming an official feed.

## Health

Use `/sources` for failure counts and last errors. One failing feed (e.g. empty Mistral body) does not stop other collection jobs.

## Independence caveat

Multiple outlets covering the same announcement do **not** automatically mean independent corroboration of vendor claims.
