#!/usr/bin/env python3
"""SustainArc BioLab - research feed builder.

Fetches new items from Norwegian news feeds (forskning.no, TU/SINTEF,
sciencenorway partner feed), the Norwegian research archive (NVA) and
international literature (Europe PMC, OpenAlex), scores them against the
BioLab research tracks and writes data/feed.json for the website.

Publishing rule (decided by Jarle 2026-12-09): items are approved
automatically when they reach the relevance threshold. Every item is shown
on the site as "Funnet automatisk", never as a validated result.

Standard library only. Run nightly, for example:
  15 3 * * * /usr/bin/python3 /var/www/biolab/tools/update_feed.py /var/www/biolab/data/feed.json
Optional: OPENALEX_API_KEY and CONTACT_EMAIL environment variables.
"""
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

UA = "SustainArcBioLab/2.0 (+https://biolab.jarlhalla.com; feed builder)"
CONTACT = os.environ.get("CONTACT_EMAIL", "")
OPENALEX_KEY = os.environ.get("OPENALEX_API_KEY", "")
MAX_AGE_DAYS = 120          # news older than this is dropped
LIT_YEARS = 3               # literature window
THRESHOLD = 3               # auto-approval score
PER_TRACK = 12              # items kept per track and kind

TRACKS = {
    "biomasse": {
        "label": "Biomasse",
        "literature": '(laccase OR "lignin-modifying enzyme" OR "lytic polysaccharide monooxygenase") AND (wood OR fibre OR fiber OR adhesive OR lignocellulose)',
        "nva": ["lignin", "trefiber enzym", "biobasert lim"],
        "keywords": {
            3: ["laccase", "lakkase", "lignin", "lpmo", "lignocellulos"],
            2: ["trefiber", "wood fibre", "wood fiber", "cellulose", "cellulos", "biobasert", "bio-based", "biobased", "enzym", "enzyme", "tre ", "timber", "fiberplat", "lim "],
            1: ["skog", "forest", "biomass", "biomasse", "materiale", "material"],
        },
    },
    "sirkularitet": {
        "label": "Sirkularitet",
        "literature": '("PET hydrolase" OR PETase OR cutinase OR "plastic-degrading enzyme" OR "enzymatic recycling") AND (polymer OR plastic OR depolymerization)',
        "nva": ["plastnedbrytning enzym", "enzymatisk resirkulering", "biologisk nedbrytning plast"],
        "keywords": {
            3: ["petase", "pet hydrolase", "plastic-degrading", "plastspisende", "enzymatisk resirkul", "enzymatic recycl", "depolymeri"],
            2: ["resirkul", "recycl", "nedbryt", "degrad", "enzym", "enzyme", "biologisk nedbrytbar", "biodegrad"],
            1: ["plast", "plastic", "avfall", "waste", "gjenbruk", "reuse", "sirkul", "circular"],
        },
    },
    "mineralisering": {
        "label": "Mineralisering",
        "literature": '("microbially induced carbonate precipitation" OR "microbially induced calcite precipitation" OR biocement OR "bio-cement" OR "self-healing concrete" OR biomineralization) AND (construction OR concrete OR mortar OR soil OR building)',
        "nva": ["biosement", "BioZEment", "mikrobiell kalkutfelling", "selvreparerende betong"],
        "keywords": {
            3: ["biosement", "biocement", "bio-cement", "biozement", "micp", "carbonate precipitation", "kalkutfelling", "selvreparerende betong", "self-healing concrete", "biomineral"],
            2: ["urease", "karbonanhydrase", "carbonic anhydrase", "bakterie", "bacteri", "betong", "concrete", "sement", "cement", "kalkstein", "limestone"],
            1: ["co2", "karbonlagring", "carbon storage", "byggemateriale", "construction material"],
        },
    },
}

NEWS_FEEDS = [
    ("forskning.no", "https://www.forskning.no/?lab_viewport=rss"),
    ("forskning.no · teknologi", "https://www.forskning.no/teknologi?lab_viewport=rss"),
    ("forskning.no · miljø", "https://www.forskning.no/miljo?lab_viewport=rss"),
    ("TU · SINTEF", "https://www.tu.no/emne/sintef?lab_viewport=rss"),
    ("sciencenorway.no partner", "https://partner.sciencenorway.no/?lab_viewport=rss"),
]


def get(url, timeout=25, tries=3):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, application/xml, text/xml;q=0.9, */*;q=0.5"})
    for n in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code < 500 or n == tries - 1:
                raise
            time.sleep(2 * (n + 1))


def clean(text, limit=300):
    text = html.unescape(html.unescape(text or ""))
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text[:limit]


def hits(text, track):
    t = " " + (text or "").lower() + " "
    found = []
    for weight, words in TRACKS[track]["keywords"].items():
        for w in words:
            if w in t and not any(w in f for _, f in found):
                found.append((weight, w))
    return found


def score(text, track):
    return sum(w for w, _ in hits(text, track))


def strong(text, track):
    h = hits(text, track)
    return any(w == 3 for w, _ in h) or sum(1 for w, _ in h if w == 2) >= 2


def best_track(text):
    scored = sorted(((score(text, k), k) for k in TRACKS), reverse=True)
    return scored[0][1], scored[0][0]


def news_items(log):
    out = []
    cutoff = datetime.now(timezone.utc) - timedelta(days=MAX_AGE_DAYS)
    for source, url in NEWS_FEEDS:
        try:
            root = ET.fromstring(get(url))
        except Exception as e:  # keep going if one feed fails
            log.append(f"{source}: {e}")
            continue
        for it in root.iter("item"):
            title = clean(it.findtext("title"), 220)
            link = (it.findtext("link") or "").strip()
            desc = clean(it.findtext("description"), 600)
            try:
                date = parsedate_to_datetime(it.findtext("pubDate"))
            except Exception:
                date = None
            if not title or not link.startswith("https://"):
                continue
            if date and date < cutoff:
                continue
            track, s = best_track(title + " " + desc)
            # news needs a strong (3) hit or two different medium hits
            if s < THRESHOLD or not strong(title + " " + desc, track):
                continue
            out.append({"track": track, "kind": "nyhet", "title": title, "url": link,
                        "source": source, "date": date.date().isoformat() if date else None,
                        "score": s, "lang": "no" if "sciencenorway" not in source else "en"})
    return out


def europepmc(track, log):
    q = TRACKS[track]["literature"] + f" AND PUB_YEAR:[{datetime.now().year - LIT_YEARS} TO {datetime.now().year}]"
    params = {"query": q, "format": "json", "pageSize": "25", "resultType": "lite", "sort": "P_PDATE_D desc"}
    if CONTACT:
        params["email"] = CONTACT
    try:
        data = json.loads(get("https://www.ebi.ac.uk/europepmc/webservices/rest/search?" + urllib.parse.urlencode(params)))
    except Exception as e:
        log.append(f"Europe PMC {track}: {e}")
        return []
    out = []
    for r in data.get("resultList", {}).get("result", []):
        title = clean(r.get("title"), 260)
        doi = r.get("doi")
        url = f"https://doi.org/{doi}" if doi else f"https://europepmc.org/article/{r.get('source')}/{r.get('id')}"
        s = score(title, track) + 2  # matched a curated query
        if s < THRESHOLD or not strong(title, track):
            continue
        out.append({"track": track, "kind": "artikkel", "title": title, "url": url,
                    "source": clean(r.get("journalTitle") or r.get("bookOrReportDetails", {}).get("publisher") or "Europe PMC", 120),
                    "date": r.get("firstPublicationDate") or r.get("pubYear"), "score": s,
                    "open_access": r.get("isOpenAccess") == "Y", "doi": doi, "via": "Europe PMC"})
    return out


def openalex(track, log):
    words = re.findall(r'"([^"]+)"|\b([A-Za-z][\w-]{3,})\b', TRACKS[track]["literature"])
    terms = [a or b for a, b in words if (a or b) not in ("AND", "OR")][:6]
    params = {"search": " ".join(terms[:3]), "filter": f"from_publication_date:{datetime.now().year - LIT_YEARS}-01-01,type:article",
              "sort": "cited_by_count:desc", "per_page": "15"}
    if OPENALEX_KEY:
        params["api_key"] = OPENALEX_KEY
    if CONTACT:
        params["mailto"] = CONTACT
    try:
        data = json.loads(get("https://api.openalex.org/works?" + urllib.parse.urlencode(params)))
    except Exception as e:
        log.append(f"OpenAlex {track}: {e}")
        return []
    out = []
    for w in data.get("results", []):
        title = clean(w.get("display_name"), 260)
        doi = (w.get("doi") or "").replace("https://doi.org/", "")
        url = w.get("doi") or w.get("id")
        s = score(title, track) + 1
        if s < THRESHOLD or not url or not strong(title, track):
            continue
        src = ((w.get("primary_location") or {}).get("source") or {}).get("display_name") or "OpenAlex"
        out.append({"track": track, "kind": "mest sitert", "title": title, "url": url, "source": clean(src, 120),
                    "date": w.get("publication_date"), "score": s, "cited_by": w.get("cited_by_count"),
                    "open_access": bool((w.get("open_access") or {}).get("is_oa")), "doi": doi or None, "via": "OpenAlex"})
    return out


def nva(track, log):
    out = []
    for q in TRACKS[track]["nva"]:
        url = "https://api.nva.unit.no/search/resources?" + urllib.parse.urlencode({"query": q, "results": "10"})
        try:
            data = json.loads(get(url))
        except Exception as e:
            log.append(f"NVA {track}/{q}: {e}")
            continue
        for h in data.get("hits", []):
            ed = h.get("entityDescription") or {}
            title = clean(ed.get("mainTitle"), 260)
            if not title:
                continue
            ident = h.get("identifier")
            link = f"https://nva.sikt.no/registration/{ident}" if ident else None
            ref = (ed.get("reference") or {})
            kind_raw = ((ref.get("publicationInstance") or {}).get("type") or "")
            names = [((c.get("identity") or {}).get("name")) for c in (ed.get("contributors") or [])[:3]]
            s = score(title, track) + 2
            if s < THRESHOLD or not link or not strong(title, track):
                continue
            date = (ed.get("publicationDate") or {}).get("year") or (h.get("publishedDate") or "")[:10] or None
            out.append({"track": track, "kind": "norsk forskning", "title": title, "url": link,
                        "source": "Nasjonalt vitenarkiv (NVA)" + (f" · {kind_raw}" if kind_raw else ""),
                        "people": [n for n in names if n], "date": date, "score": s, "via": "NVA"})
    return out


def build():
    """Collect, score and de-duplicate items. Returns the feed dict."""
    from concurrent.futures import ThreadPoolExecutor
    log, items = [], []
    jobs = [lambda: news_items(log)]
    for t in TRACKS:
        jobs += [lambda t=t: nva(t, log), lambda t=t: europepmc(t, log), lambda t=t: openalex(t, log)]
    with ThreadPoolExecutor(max_workers=6) as pool:
        for result in pool.map(lambda f: f(), jobs):
            items += result
    # de-duplicate on DOI, then URL, then normalised title
    seen, unique = set(), []
    for it in sorted(items, key=lambda x: (-x["score"], str(x.get("date") or ""))):
        key = (it.get("doi") or "").lower() or it["url"].lower()
        tkey = re.sub(r"\W+", "", it["title"].lower())[:80]
        if key in seen or tkey in seen:
            continue
        seen.update({key, tkey})
        unique.append(it)
    # keep the newest PER_TRACK per track and kind
    final = []
    for t in TRACKS:
        for kind in ("nyhet", "norsk forskning", "artikkel", "mest sitert"):
            group = [i for i in unique if i["track"] == t and i["kind"] == kind]
            group.sort(key=lambda x: str(x.get("date") or ""), reverse=True)
            final += group[:PER_TRACK]
    return {
        "generated": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "approval": "Automatisk godkjent ved relevanspoeng >= %d og sterkt spor-ord (beslutning 2026-12-09). Ikke faglig vurdert." % THRESHOLD,
        "tracks": {k: v["label"] for k, v in TRACKS.items()},
        "sources": ["forskning.no (RSS)", "TU emne SINTEF (RSS)", "sciencenorway.no partner (RSS)",
                    "Nasjonalt vitenarkiv NVA (API)", "Europe PMC (API)", "OpenAlex (API)"],
        "errors": log,
        "items": final,
    }


def main():
    target = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "..", "data", "feed.json")
    out = build()
    os.makedirs(os.path.dirname(os.path.abspath(target)), exist_ok=True)
    tmp = target + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    os.replace(tmp, target)
    print(f"{len(out['items'])} items written to {target}; {len(out['errors'])} source errors")


if __name__ == "__main__":
    main()
