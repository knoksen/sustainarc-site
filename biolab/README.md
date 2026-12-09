# SustainArc BioLab v2

Static site for https://biolab.jarlhalla.com. No build step.

## What changed from v1

- Three verified one-click examples (UniProt checked 2026-12-09): Q12718 laccase-2 (Trametes versicolor), A0A0K8P6T7 PETase (Ideonella sakaiensis), P41020 urease alpha (Sporosarcina pasteurii).
- In-page 3D structure coloured by pLDDT (3Dmol.js 2.4.2 from jsDelivr, with SRI), PAE image and length.
- UniProt name search shows results on the page (option: reviewed only).
- Literature panel per protein: most cited and newest from Europe PMC, with OpenAlex as fallback.
- "Nytt i feltet": research feed from `data/feed.json` with track and type filters.
- BioZEment case card (SINTEF / NTNU / OsloMet).
- Candidate library: seven evidence levels and "Del i forumet" (pre-filled topic in the BioLab forum category).
- Deep link: `?id=<UniProt accession>`.
- Forum category: https://forum.jarlhalla.com/c/forskning-og-teknologi/biolab/8

## Deploy (VPS, nginx)

Current v1 is served from the VPS (nginx/1.24.0). Back up first, then copy:

```bash
WEBROOT=/var/www/biolab   # check the real root in the nginx site config
sudo cp -a "$WEBROOT" "$WEBROOT.bak-$(date +%F)"
sudo rsync -a --exclude README.md ./ "$WEBROOT/"
curl -sI https://biolab.jarlhalla.com/ | head -1
curl -s https://biolab.jarlhalla.com/data/feed.json | head -c 200
```

Rollback: `sudo rsync -a --delete "$WEBROOT.bak-<date>/" "$WEBROOT/"`.

`tools/` does not need to be public. If it is copied into the web root, block it in nginx:
`location ^~ /tools/ { deny all; }`

## Vercel (live since 2026-12-09)

- Test site: https://sustainarc-biolab.vercel.app (project `sustainarc-biolab`, built from GitHub `knoksen/sustainarc-site`, branch `biolab-v2`, root `biolab/`).
- Feed endpoint: https://sustainarc-biolab.vercel.app/api/feed (CDN cache 12 h, 30 min when a source failed; daily Vercel cron 02:15 UTC). CORS allows biolab.jarlhalla.com.
- `app.js` reads the Vercel feed first and falls back to `data/feed.json`, so the VPS needs no cron.
- To serve biolab.jarlhalla.com from Vercel instead: add the domain to the Vercel project and change the DNS record (needs Jarle's approval).

## Nightly research feed (optional on the VPS)

`tools/update_feed.py` (Python 3, standard library only) reads forskning.no, TU (SINTEF) and sciencenorway.no RSS, Nasjonalt vitenarkiv (NVA), Europe PMC and OpenAlex, scores items against the three tracks and writes `data/feed.json` atomically.

Publishing rule (Jarle, 2026-12-09): items are approved automatically when the relevance score is at least 3 and the title has a strong track keyword. The site labels them as found automatically and not reviewed.

```cron
15 3 * * * cd /opt/biolab && /usr/bin/python3 tools/update_feed.py /var/www/biolab/data/feed.json >> /var/log/biolab-feed.log 2>&1
```

Optional environment: `CONTACT_EMAIL` (polite pool for Europe PMC and OpenAlex) and `OPENALEX_API_KEY` (free key; without it the daily anonymous quota applies). Never commit keys.

## Data and licences

AlphaFold DB CC BY 4.0; OpenAlex CC0; Europe PMC and NVA metadata linked to the source. The feed stores titles, sources, dates and links only.
