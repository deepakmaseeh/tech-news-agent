# Initial source registry

The seed registry contains official technology company/developer feeds, independent technology reporting, academic preprints and Hindi technology reporting. The app validates each feed on its first fetch. Disable sources that fail, are irrelevant, or have terms incompatible with your intended use.

## Official and developer sources

- OpenAI News
- Google DeepMind
- Google AI
- Google Research
- Hugging Face
- Mistral AI
- NVIDIA
- AWS Machine Learning
- GitHub Blog
- Meta Engineering
- Microsoft Research
- Cloudflare
- Ollama
- Apple Machine Learning Research
- PyTorch
- CISA Cybersecurity Advisories

## Independent reporting

- Ars Technica AI
- TechCrunch AI

## India and Hindi technology reporting

- Gadgets 360 English
- Gadgets 360 Hindi
- 91mobiles Hindi

Gadgets 360's Hindi RSS directory states that its feeds are for personal, non-commercial use and require attribution. The application uses the publisher name in source displays. Review the publisher's current terms before changing the use or distribution model.

## Research

- arXiv cs.AI
- arXiv cs.CL
- arXiv cs.LG
- arXiv cs.CR

arXiv entries are preprints and should not automatically be described as peer-reviewed research.

## Adding sources

Use `/discover https://publisher.example` to inspect the public homepage for RSS/Atom alternate links. Candidates are not enabled automatically. Add a verified feed using `/addsource name | https://feed-url | en/hi | category`.

## Coverage caveat

This is a curated starter catalogue, not exhaustive coverage. Some organizations do not publish RSS feeds; some websites change URLs or block automated access. Add source-specific API connectors only after reviewing authentication, quotas, terms and maintenance requirements.
