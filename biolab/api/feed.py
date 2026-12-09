"""Vercel serverless endpoint: GET /api/feed returns the BioLab research feed.

The CDN caches the response (s-maxage 12 h, stale-while-revalidate 7 days),
so the sources are queried at most a few times a day. A daily Vercel cron
request keeps the cache warm. No keys or secrets are needed.
"""
import json
import os
import sys
from http.server import BaseHTTPRequestHandler

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))
import update_feed  # noqa: E402

ALLOWED = {"https://biolab.jarlhalla.com", "https://sustainarc-biolab.vercel.app"}


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        try:
            feed = update_feed.build()
            body = json.dumps(feed, ensure_ascii=False).encode("utf-8")
            status = 200
            # a partial feed (a source failed) is cached for 30 minutes only
            cache = ("public, max-age=600, s-maxage=1800, stale-while-revalidate=86400" if feed.get("errors")
                     else "public, max-age=600, s-maxage=43200, stale-while-revalidate=604800")
        except Exception as e:  # never cache a failure for long
            body = json.dumps({"error": "feed_failed", "detail": str(e)[:200]}).encode("utf-8")
            status = 502
            cache = "no-store"
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", cache)
        origin = self.headers.get("Origin")
        self.send_header("Access-Control-Allow-Origin", origin if origin in ALLOWED else "https://biolab.jarlhalla.com")
        self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)
