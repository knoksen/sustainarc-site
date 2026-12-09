"""GET /api/rss[?spor=biomasse|sirkularitet|mineralisering] - RSS 2.0 of the BioLab feed.

Reads the cached /api/feed from the same deployment, so it adds no load on the
research sources. Subscribe in any feed reader, or forward to e-mail with a
service such as Feedrabbit or Blogtrottr.
"""
import json
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.utils import format_datetime
from http.server import BaseHTTPRequestHandler
from xml.sax.saxutils import escape

SITE = "https://biolab.jarlhalla.com"
LABELS = {"biomasse": "Biomasse", "sirkularitet": "Sirkularitet", "mineralisering": "Mineralisering"}


def _date(value):
    try:
        s = str(value)
        if len(s) == 4:
            s += "-01-01"
        d = datetime.fromisoformat(s[:10]).replace(tzinfo=timezone.utc)
        return format_datetime(d)
    except Exception:
        return None


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        track = (q.get("spor") or [""])[0]
        if track and track not in LABELS:
            track = ""
        host = self.headers.get("x-forwarded-host") or self.headers.get("host") or "biolab.jarlhalla.com"
        try:
            with urllib.request.urlopen(f"https://{host}/api/feed", timeout=90) as r:
                feed = json.loads(r.read())
            items = [i for i in feed.get("items", []) if not track or i.get("track") == track]
            items = [i for i in items if (i.get("ai") or {}).get("relevans", 3) >= 2]
            items.sort(key=lambda i: str(i.get("date") or ""), reverse=True)
            title = "SustainArc BioLab · Nytt i feltet" + (f" · {LABELS[track]}" if track else "")
            out = ['<?xml version="1.0" encoding="UTF-8"?>',
                   '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>',
                   f"<title>{escape(title)}</title><link>{SITE}/#feed</link>",
                   "<description>Automatisk innhentede forskningsfunn om biologi og byggematerialer. Ikke faglig vurdert.</description>",
                   "<language>nb</language>",
                   f'<atom:link href="{SITE}/api/rss{"?spor=" + track if track else ""}" rel="self" type="application/rss+xml"/>']
            for i in items[:40]:
                ai = i.get("ai") or {}
                desc = f"{LABELS.get(i.get('track'), '')} · {i.get('kind', '')} · {i.get('source', '')}"
                if ai.get("hvorfor"):
                    desc += f" — AI-vurdering ({ai.get('relevans')}/5): {ai['hvorfor']}"
                out.append("<item>")
                out.append(f"<title>{escape(i['title'])}</title><link>{escape(i['url'])}</link>")
                out.append(f'<guid isPermaLink="false">{escape(i.get("doi") or i["url"])}</guid>')
                out.append(f"<category>{escape(LABELS.get(i.get('track'), ''))}</category>")
                out.append(f"<description>{escape(desc)}</description>")
                d = _date(i.get("date"))
                if d:
                    out.append(f"<pubDate>{d}</pubDate>")
                out.append("</item>")
            out.append("</channel></rss>")
            body, status, cache = "\n".join(out).encode("utf-8"), 200, "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400"
        except Exception as e:
            body, status, cache = f"feed unavailable: {str(e)[:120]}".encode(), 502, "no-store"
        self.send_response(status)
        self.send_header("Content-Type", "application/rss+xml; charset=utf-8" if status == 200 else "text/plain; charset=utf-8")
        self.send_header("Cache-Control", cache)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)
