"""AI relevance review of BioLab feed items through Vercel AI Gateway.

Each item gets a relevance score 0-5 for its research track and one short
Norwegian sentence on why it matters. Only titles, sources and the track
question are sent. Everything is labelled as AI-generated on the site.

Authentication: the Vercel OIDC token (header x-vercel-oidc-token or the
VERCEL_OIDC_TOKEN variable) or AI_GATEWAY_API_KEY. Without either, the feed
is returned unchanged.
"""
import json
import os
import re
import urllib.request

ENDPOINT = "https://ai-gateway.vercel.sh/v1/chat/completions"
MODEL = os.environ.get("BIOLAB_AI_MODEL", "google/gemini-2.5-flash-lite")
QUESTIONS = {
    "biomasse": "Kan enzymatiske prosesser gi bedre kontroll over bearbeiding og gjenbruk av biobaserte råstoffer (tre, fiber, lignin) i byggematerialer?",
    "sirkularitet": "Hvilke enzymer kan brukes til selektiv nedbrytning og resirkulering av polymerer og plast fra bygg?",
    "mineralisering": "Hvilke biologiske prosesser (MICP, urease, karbonanhydrase) kan gi bindemidler, biosement eller CO2-binding i byggematerialer?",
}
SYSTEM = (
    "Du vurderer forskningsfunn for SustainArc BioLab, som undersøker biologi for byggematerialer. "
    "For hvert funn: gi relevans 0-5 for sporets spørsmål (5 = direkte relevant for byggematerialer, "
    "3 = relevant grunnforskning, 1 = perifert, 0 = irrelevant) og én nøktern setning på norsk bokmål, "
    "maks 22 ord, om hva funnet kan bety for sporet. Bruk bare tittel og kilde. Ikke finn på resultater, "
    "tall eller påstander som ikke står i tittelen. Svar bare med JSON: "
    '{"vurderinger":[{"id":<id>,"relevans":<0-5>,"hvorfor":"<setning>"}]}'
)


def _token(headers=None):
    if headers is not None:
        t = headers.get("x-vercel-oidc-token")
        if t:
            return t
    return os.environ.get("VERCEL_OIDC_TOKEN") or os.environ.get("AI_GATEWAY_API_KEY")


def review(feed, headers=None, timeout=60):
    """Adds item["ai"] = {"relevans", "hvorfor", "modell"} where possible. Never raises."""
    token = _token(headers)
    if not token or not feed.get("items"):
        feed["ai"] = {"status": "av", "grunn": "ingen tilgang til AI Gateway"}
        return feed
    lines = []
    for n, it in enumerate(feed["items"]):
        lines.append(f'{n}\t{it["track"]}\t{it.get("kind","")}\t{it.get("source","")[:60]}\t{it["title"][:220]}')
    user = "Spørsmål per spor:\n" + "\n".join(f"- {k}: {v}" for k, v in QUESTIONS.items()) + \
           "\n\nFunn (id, spor, type, kilde, tittel):\n" + "\n".join(lines)
    body = json.dumps({
        "model": MODEL,
        "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}],
        "temperature": 0.1,
        "response_format": {"type": "json_object"},
    }).encode("utf-8")
    req = urllib.request.Request(ENDPOINT, data=body, method="POST", headers={
        "Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.loads(r.read())
        text = data["choices"][0]["message"]["content"]
        text = re.sub(r"^```(?:json)?|```$", "", text.strip()).strip()
        rows = json.loads(text).get("vurderinger", [])
    except Exception as e:
        feed["ai"] = {"status": "feil", "grunn": str(e)[:160]}
        return feed
    done = 0
    for row in rows:
        try:
            n = int(row["id"])
            score = max(0, min(5, int(row["relevans"])))
            why = re.sub(r"\s+", " ", str(row.get("hvorfor", ""))).strip()[:200]
        except Exception:
            continue
        if 0 <= n < len(feed["items"]):
            feed["items"][n]["ai"] = {"relevans": score, "hvorfor": why, "modell": MODEL}
            done += 1
    feed["ai"] = {"status": "ok", "modell": MODEL, "vurdert": done,
                  "merknad": "AI-generert ut fra tittel og kilde. Ikke faglig vurdert."}
    return feed
