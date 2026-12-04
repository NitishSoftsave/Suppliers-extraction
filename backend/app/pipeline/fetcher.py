"""Page fetching: httpx first, Playwright fallback for JS-rendered pages."""
import asyncio
import logging
from urllib.parse import unquote, urljoin, urlparse

import httpx
from bs4 import BeautifulSoup

from ..config import settings

log = logging.getLogger(__name__)

UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
MAX_CHARS = 14000
MIN_USEFUL_CHARS = 600

_playwright = None
_browser = None
_launch_lock = asyncio.Lock()


CAPABILITY_WORDS = ("infrastructure", "facilit", "capabilit", "plant", "machiner", "equipment",
                    "product", "manufactur", "services", "about")


def _to_text(html: str, base_url: str) -> tuple[str, dict[str, list[str]]]:
    """Return (visible text + explicit mailto/tel links, {"contact": [...], "capability": [...]})."""
    soup = BeautifulSoup(html, "html.parser")
    extras: list[str] = []
    links: dict[str, list[str]] = {"contact": [], "capability": []}
    host = urlparse(base_url).netloc
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.startswith("mailto:"):
            extras.append("Email: " + unquote(href[7:].split("?")[0]))
            continue
        if href.startswith("tel:"):
            extras.append("Phone: " + unquote(href[4:]))
            continue
        full = urljoin(base_url, href).split("#")[0]
        if urlparse(full).netloc != host or full.rstrip("/") == base_url.rstrip("/"):
            continue
        label = (href + " " + a.get_text(" ")).lower()
        if "contact" in label:
            links["contact"].append(full)
        elif any(w in label for w in CAPABILITY_WORDS):
            links["capability"].append(full)
    for t in soup(["script", "style", "noscript", "svg", "nav"]):
        t.decompose()
    text = soup.get_text(" ", strip=True)
    links = {k: list(dict.fromkeys(v)) for k, v in links.items()}
    # most specific capability pages first (infrastructure/facility before generic "about")
    links["capability"].sort(key=lambda u: next((i for i, w in enumerate(CAPABILITY_WORDS) if w in u.lower()), 99))
    return (text + "\n" + "\n".join(dict.fromkeys(extras)))[:MAX_CHARS], links


async def _fetch_httpx(client: httpx.AsyncClient, url: str) -> str | None:
    try:
        r = await client.get(url, headers={"User-Agent": UA}, follow_redirects=True, timeout=10)
        if r.status_code == 200 and "text/html" in r.headers.get("content-type", ""):
            return r.text
    except Exception as e:  # network errors are expected; skip the page
        log.debug("httpx failed %s: %s", url, e)
    return None


async def _fetch_playwright(url: str) -> str | None:
    global _playwright, _browser
    if not settings.use_playwright:
        return None
    try:
        async with _launch_lock:
            if _browser is None:
                from playwright.async_api import async_playwright

                _playwright = await async_playwright().start()
                _browser = await _playwright.chromium.launch(headless=True)
        ctx = await _browser.new_context(user_agent=UA)
        page = await ctx.new_page()
        try:
            await page.goto(url, wait_until="domcontentloaded", timeout=15000)
            await page.wait_for_timeout(1500)
            return await page.content()
        finally:
            await ctx.close()
    except Exception as e:
        log.warning("playwright failed %s: %s", url, e)
        return None


async def fetch_page(client: httpx.AsyncClient, url: str, browser: bool = True) -> tuple[str, dict]:
    """Return (text, links). Empty text if the page could not be read (or took > 45 s)."""
    try:
        return await asyncio.wait_for(_fetch_page(client, url, browser), timeout=45)
    except Exception as e:
        log.warning("fetch gave up %s: %s", url, type(e).__name__)
        return "", {"contact": [], "capability": []}


async def _fetch_page(client: httpx.AsyncClient, url: str, browser: bool) -> tuple[str, dict]:
    """browser=False skips the slow Playwright fallback (used for a site's secondary pages)."""
    html = await _fetch_httpx(client, url)
    text, links = _to_text(html, url) if html else ("", {"contact": [], "capability": []})
    if len(text) < MIN_USEFUL_CHARS and browser:
        html2 = await _fetch_playwright(url)
        if html2:
            text, links = _to_text(html2, url)
    return text, links


async def close_browser() -> None:
    global _playwright, _browser
    if _browser:
        await _browser.close()
    if _playwright:
        await _playwright.stop()
    _browser = _playwright = None
