"""Candidate discovery via Serper (Google Search + Google Places)."""
import asyncio
import re
from urllib.parse import parse_qs, urlparse

import httpx

from ..config import settings
from ..schemas import Supplier
from .usage import record_serper

SEARCH_URL = "https://google.serper.dev/search"
PLACES_URL = "https://google.serper.dev/places"

# Pages that never contain useful supplier contact data
BLOCKED_DOMAINS = (
    "facebook.com", "youtube.com", "instagram.com", "twitter.com", "//x.com",
    "wikipedia.org", "linkedin.com", "pinterest.com", "quora.com", "reddit.com",
    "amazon.", "flipkart.com", "naukri.com", "indeed.com", "glassdoor.",
    # documents, market research, finance/news: no reliable supplier contacts
    "scribd.com", "slideshare", "researchandmarkets", "marketresearch", "mordorintelligence",
    "grandviewresearch", "persistencemarketresearch", "zoominfo.com", "crunchbase.com",
    "moneycontrol", "economictimes", "business-standard", "screener.in", "sharescart",
    "revenuebase", ".pdf",
)


_serper_sem = asyncio.Semaphore(4)  # Serper returns 429 when too many calls run at once


def _headers() -> dict:
    return {"X-API-KEY": settings.serper_api_key, "Content-Type": "application/json"}


async def _serper(client: httpx.AsyncClient, url: str, payload: dict) -> dict:
    """POST to Serper with a global concurrency cap and retry/backoff on 429 / 5xx."""
    delay = 1.0
    for attempt in range(5):
        async with _serper_sem:
            r = await client.post(url, headers=_headers(), json=payload)
        if r.status_code == 429 or r.status_code >= 500:
            await asyncio.sleep(delay)
            delay *= 2
            continue
        r.raise_for_status()
        record_serper(url.rstrip("/").rsplit("/", 1)[-1])  # successful (billed) request
        return r.json()
    r.raise_for_status()
    return {}


async def search_web(client: httpx.AsyncClient, query: str) -> list[dict]:
    data = await _serper(client, SEARCH_URL, {"q": query, "gl": "in", "hl": "en", "num": 10})
    out = []
    for item in data.get("organic", []):
        link = item.get("link", "")
        if link and not any(b in link for b in BLOCKED_DOMAINS):
            out.append({"url": link, "title": item.get("title", ""), "snippet": item.get("snippet", "")})
    return out


async def search_places(client: httpx.AsyncClient, query: str) -> list[Supplier]:
    data = await _serper(client, PLACES_URL, {"q": query, "gl": "in", "hl": "en"})
    out = []
    for p in data.get("places", []):
        if not p.get("title"):
            continue
        website = _unwrap_google(p.get("website"))
        if website and any(b in website for b in BLOCKED_DOMAINS):
            website = None  # e.g. a Facebook page listed as the website
        cid = p.get("cid")
        maps_url = f"https://maps.google.com/?cid={cid}" if cid else None
        out.append(
            Supplier(
                name=clean_name(p["title"]),
                phone=p.get("phoneNumber"),
                address=p.get("address"),
                website=website,
                source_url=maps_url or website,
                source="google_places",
                capabilities=p.get("category"),
                rating=p.get("rating"),
                reviews=p.get("ratingCount"),
                sources=[maps_url or website or "google_maps"],
            )
        )
    return out


async def find_official_site(client: httpx.AsyncClient, name: str, city: str | None,
                             hint: str | None) -> str | None:
    """Google the company name; return its official site only if the domain matches the name.
    Used to verify companies suggested from LLM knowledge (a hallucinated company won't resolve)."""
    from . import validator  # local import avoids a cycle at module load

    q = f"{name} {city or ''} India official website".replace("  ", " ")
    try:
        data = await _serper(client, SEARCH_URL, {"q": q, "gl": "in", "hl": "en", "num": 8})
    except Exception:
        return None
    hint_sld = validator._sld(hint) if hint else None
    found = []
    for item in data.get("organic", [])[:8]:
        link = item.get("link", "")
        if not link or any(b in link for b in BLOCKED_DOMAINS) or validator.is_directory(link):
            continue
        if validator.domain_matches_name(name, link):
            found.append(validator.root_url(link))
    if not found:
        return None
    if hint_sld:  # prefer the domain the LLM suggested, but only if Google also returned it
        for f in found:
            if validator._sld(f) == hint_sld:
                return f
    return found[0]


def clean_name(title: str) -> str:
    """'SNEHA INDUSTRIES - VMC & CNC ...' / 'SAHYADRI INDUSTRIES- Sheet ...' -> company name.
    Hyphens inside a word ('A-1 Forge', 'Veer-O-Metals') are kept."""
    head = re.split(r"\s*[|–—:]\s*|\s+-\s*|\s*-\s+", title, maxsplit=1)[0].strip()
    return head if len(head) >= 3 else title.strip()


def _unwrap_google(url: str | None) -> str | None:
    """Maps sometimes returns google.com/goto?url=<opaque token>; real URL is not recoverable."""
    if not url:
        return None
    host = urlparse(url).netloc
    if "google." in host:
        target = parse_qs(urlparse(url).query).get("q", [None])[0]
        return target if target and target.startswith("http") else None
    return url
