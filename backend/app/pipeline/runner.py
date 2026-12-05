"""Orchestrates one search job.

Per product:
 1. expand    LLM turns the typed product into industry search terms + a relevance description
 2. discover  Serper Google Search + Google Maps + B2B directories; plus LLM-recalled manufacturers,
              kept only if Google resolves them to an official website (never trusted directly)
 3. filter    LLM drops irrelevant Maps businesses (by name + category)
 4. read      fetch pages (httpx -> Playwright) and LLM-extract suppliers with type, GSTIN, certs
 5. validate  contacts/GSTIN/certs must appear in source text; GSTIN checksum; state filter; dedupe
 6. enrich    visit the top candidates' own websites: fill contacts, GSTIN, certs, business type
 7. score     reliability score 0-100 + flags; rank; return top N
"""
import asyncio
import logging
import time

import httpx
from openai import AuthenticationError

from ..config import settings
from ..schemas import Job, ProductProfile, ProductResult, Supplier
from . import discovery, extractor, fetcher, planner, usage, validator

log = logging.getLogger(__name__)


class Pool:
    """Deduplicating supplier collection (by website/name key, and by phone number)."""

    def __init__(self, loc: validator.LocationFilter, include_traders: bool, verified_only: bool = True):
        self.items: dict[str, Supplier] = {}
        self.loc, self.include_traders, self.verified_only = loc, include_traders, verified_only

    def add(self, s: Supplier) -> None:
        if not self.include_traders and s.business_type == "trader":
            return
        if not self.loc.check(s):
            return
        s.city = validator.normalize_city(s.city) or validator.normalize_city(validator.detect_city(s))
        s.state = validator.detect_state(s)  # normalised Indian state or None
        if not self.loc.check(s):  # re-check with inferred state
            return
        key = validator.dedupe_key(s)
        target = self.items.get(key)
        if target is None and (pk := validator.phone_key(s)):
            target = next((x for x in self.items.values() if validator.phone_key(x) == pk), None)
        if target is None:
            target = next((x for x in self.items.values() if validator.same_name(x.name, s.name)), None)
        if target:
            validator.merge(target, s)
        else:
            self.items[key] = s

    def remove(self, s: Supplier) -> None:
        self.items = {k: v for k, v in self.items.items() if v is not s}

    def ranked(self, n: int, final: bool = False) -> list[Supplier]:
        sups = [s for s in self.items.values()
                if (self.include_traders or s.business_type != "trader")
                and s.capability != "no"  # their own website shows they can't make it
                and self.loc.check(s, final=final)]  # final: location must be confirmed
        if final and self.verified_only:
            # only companies whose OWN website shows they make it, with at least one contact
            sups = [s for s in sups if s.capability in ("confirmed", "likely") and (s.phone or s.email)]
        for s in sups:
            validator.score(s)
            if self.loc.active:
                if c := self.loc.city_hit(s):
                    s.flags.insert(0, f"In {c}")
                elif not self.loc.known(s):
                    s.flags.insert(0, "Location unverified")
        cap_rank = {"confirmed": 2, "likely": 1, "unverified": 0}
        # confirmed location (if one was asked) > proven capability > reliability score
        return sorted(sups, key=lambda s: (not self.loc.active or self.loc.known(s),
                                           cap_rank[s.capability], s.score), reverse=True)[:n]

    def complete_count(self) -> int:
        return sum(1 for s in self.items.values()
                   if s.phone and s.email and s.business_type != "trader"
                   and (not self.loc.active or self.loc.known(s)))


async def _read_page(client, sem, profile: ProductProfile, cand: dict, pool: Pool) -> None:
    async with sem:
        text, _ = await fetcher.fetch_page(client, cand["url"])
        if len(text) < 200:
            return
        try:
            result = await extractor.extract_suppliers(profile, cand["url"], text)
        except Exception as e:
            log.warning("extract failed %s: %s", cand["url"], e)
            return
    own_site = not validator.is_directory(cand["url"])
    for s in result.suppliers:
        if not s.is_relevant:
            continue
        sup = validator.to_supplier(s, cand["url"], text)
        if not sup.website and own_site and validator.domain_matches_name(sup.name, cand["url"]):
            sup.website = validator.root_url(cand["url"])  # page is the supplier's own site
        pool.add(sup)


async def _enrich(client, sem, profile: ProductProfile, sup: Supplier,
                  loc: validator.LocationFilter | None = None) -> None:
    """Visit the supplier's own website (home + products/infrastructure + contact pages):
    fill contact gaps, then assess whether they can manufacture and deliver the product."""
    if not sup.website:
        return
    async with sem:
        home, links = await fetcher.fetch_page(client, sup.website)
        extra = links["capability"][:2] + links["contact"][:1]
        pages = await asyncio.gather(*(fetcher.fetch_page(client, u, browser=False) for u in extra))
    texts = [home] + [t for t, _ in pages]
    blob = "\n".join(texts)
    if len(blob) < 200:
        return  # website unreachable -> capability stays "unverified"
    # Contacts: prefer what the company publishes on its OWN website over directory/Maps data
    # (directory numbers are often relay numbers).
    site_emails = [e for e in validator.find_emails(blob) if validator.email_belongs(e, sup.name, sup.website)]
    site_phones = validator.site_phones(blob)
    blob_digits = validator._digits(blob)
    from_site = []
    if sup.email and sup.email in blob.lower():
        from_site.append("email")
    elif site_emails:
        sup.email = site_emails[0]
        from_site.append("email")
    if sup.phone and validator._digits(sup.phone)[-10:] in blob_digits:
        from_site.append("phone")
    elif site_phones:
        sup.phone = site_phones[0]
        from_site.append("phone")
    origin = {"google_places": "Google Maps", "web": "directory/web page"}.get(sup.source or "", "web")
    if len(from_site) == 2 or (from_site and not (sup.phone and sup.email)):
        sup.contact_source = "own website"
    elif from_site:
        sup.contact_source = f"{from_site[0]} from own website, rest from {origin}"
    else:
        sup.contact_source = origin
    if not sup.gstin and (gstins := validator.find_gstins(blob)):
        sup.gstin = gstins[0]
    if loc and loc.cities and not loc.city_hit(sup) and not validator.normalize_city(sup.city):
        # city unknown so far: take a wanted city if the company's own site names it
        if c := loc.city_hit(Supplier(name=sup.name), extra_text=blob[-6000:] + " " + home[:3000]):
            sup.city = c
            sup.state = validator.detect_state(sup)
    if not sup.state:
        sup.state = validator.infer_state_from_text(blob) or validator.gstin_state(sup.gstin)
    sup.certifications = list(dict.fromkeys(sup.certifications + validator.find_certifications(blob)))

    # Can they manufacture AND deliver this product? Judged from their own website.
    try:
        async with sem:
            a = await extractor.assess_capability(profile, sup.name, sup.website, blob[:20000])
    except Exception as e:
        log.warning("capability check failed %s: %s", sup.website, e)
        return
    sup.capability = a.can_make
    sup.capability_evidence = a.evidence
    sup.products_made = a.products_made[:6]
    sup.capacity = a.capacity
    sup.processes = a.processes[:8]
    sup.materials = a.materials[:6]
    sup.industries = a.industries[:6]
    sup.delivery = a.delivery
    sup.custom_orders = a.custom_orders
    if a.business_type != "unknown":
        sup.business_type = a.business_type
    if a.products_made:
        sup.capabilities = ", ".join(a.products_made[:4])
    low = blob.lower()
    sup.certifications = list(dict.fromkeys(
        sup.certifications + [c for c in a.certifications if c and c.lower() in low]))
    sup.established_year = sup.established_year or a.established_year


async def _ai_candidates(client, profile: ProductProfile, state: str | None) -> tuple[list[Supplier], int]:
    """Manufacturers from LLM knowledge -> keep only those Google resolves to an official website.
    Nothing from the LLM is trusted: capability and contacts are verified later on that website."""
    known = await extractor.recall_manufacturers(profile, state)
    sites = await asyncio.gather(*(discovery.find_official_site(client, k.name, k.city, k.website)
                                   for k in known))
    out = []
    for k, site in zip(known, sites):
        if site:
            # city from the LLM is not stored: location comes from their website later
            out.append(Supplier(name=k.name.strip(), website=site, source="ai_knowledge",
                                source_url=site, sources=[site]))
    return out, len(known)


async def _run_product(client, sem, job: Job, idx: int) -> None:
    req = job.request
    typed, limit = req.products[idx], req.limit
    res: ProductResult = job.results[idx]
    # "Steel sheets in Karnataka or Maharashtra": a location typed with the product applies to that
    # product and takes precedence over the form's state/city filters.
    product, typed_states, typed_cities = validator.parse_location(typed)
    if typed_states or typed_cities:
        loc = validator.LocationFilter(typed_states, typed_cities)
    else:
        loc = validator.LocationFilter(req.states + ([req.state] if req.state else []), req.cities)
    res.location = loc.label
    pool = Pool(loc, req.include_traders, req.verified_only)
    t0 = time.monotonic()

    profile = await extractor.expand_product(product)
    res.search_terms = profile.search_terms
    job.log.append(f"[{typed}] product: {product} | location: {loc.label or 'All India'} | "
                   f"search terms: {', '.join(profile.search_terms)}")
    product = typed  # log prefix stays what the user typed

    plan = planner.plan_queries(profile, loc.places)
    searches = [discovery.search_places(client, q) for q in plan["places"]]
    searches += [discovery.search_web(client, q) for q in plan["web"]]
    ai_task = asyncio.create_task(_ai_candidates(client, profile, loc.label)) if req.use_ai_knowledge else None
    outcomes = await asyncio.gather(*searches, return_exceptions=True)
    ai_sups: list[Supplier] = []
    if ai_task:
        ai_sups, n_recalled = await ai_task
        job.log.append(f"[{product}] AI knowledge: {n_recalled} companies suggested, "
                       f"{len(ai_sups)} found with an official website on Google (rest discarded)")
        for s in ai_sups:
            pool.add(s)

    places: list[Supplier] = []
    candidates: list[dict] = []
    seen: set[str] = set()
    for o in outcomes:
        if isinstance(o, Exception):
            job.log.append(f"[{product}] a search call failed: {o}")
            continue
        for item in o:
            if isinstance(item, Supplier):
                places.append(item)
            elif item["url"] not in seen:
                seen.add(item["url"])
                candidates.append(item)

    relevant = await extractor.filter_places(profile, places)
    for p in relevant:
        pool.add(p)
    res.suppliers = pool.ranked(limit)
    job.log.append(f"[{product}] Maps: {len(relevant)}/{len(places)} relevant; "
                   f"{len(candidates)} web pages to read")

    step = settings.max_concurrency
    read = 0
    for i in range(0, min(len(candidates), settings.max_pages_per_product), step):
        if pool.complete_count() >= limit:
            break
        batch = candidates[i : i + step]
        await asyncio.gather(*(_read_page(client, sem, profile, c, pool) for c in batch))
        read += len(batch)
        res.suppliers = pool.ranked(limit)

    shortlist = pool.ranked(limit + max(4, limit // 2))
    # AI-suggested companies must always be verified on their own website (they start with no data)
    chosen = {id(s) for s in shortlist}
    shortlist += [s for s in pool.items.values()
                  if s.source == "ai_knowledge" and id(s) not in chosen][:15]
    job.log.append(f"[{product}] read {read} pages ({time.monotonic() - t0:.0f}s); checking manufacturing "
                   f"capability of top {len(shortlist)} of {len(pool.items)} suppliers on their own websites...")
    t1 = time.monotonic()
    await asyncio.gather(*(_enrich(client, sem, profile, s, loc) for s in shortlist))
    job.log.append(f"[{product}] capability checks took {time.monotonic() - t1:.0f}s")

    # final relevance audit on everything that could make the list
    finalists = pool.ranked(limit * 2, final=True)
    dropped = [finalists[i] for i in await extractor.audit_relevance(profile, finalists)]
    for s in dropped:
        pool.remove(s)
    if dropped:
        job.log.append(f"[{product}] relevance audit removed: {', '.join(s.name for s in dropped)}")
    res.suppliers = pool.ranked(limit, final=True)
    n_conf = sum(1 for s in res.suppliers if s.capability == "confirmed")
    n_no = sum(1 for s in pool.items.values() if s.capability == "no")
    job.log.append(f"[{product}] capability: {n_conf} confirmed in final list; "
                   f"{n_no} rejected (website shows they don't make it)")
    res.done = True
    job.log.append(f"[{product}] done: {len(res.suppliers)} suppliers")


async def _check_openai_key() -> None:
    """Fail fast when OpenAI rejects the key. Every AI step swallows its own errors, so without this a
    bad key just ends as "0 suppliers found" with nothing telling the user why."""
    try:
        await extractor._get_client().models.list()
    except AuthenticationError as e:  # 401 only: other errors (network, restricted key) are not fatal here
        raise RuntimeError("OpenAI rejected the API key (401 Incorrect API key). Fix OPENAI_API_KEY in "
                           "backend/.env, then restart the backend.") from e
    except Exception as e:
        log.warning("OpenAI key pre-check skipped: %s", e)


async def run_job(job: Job) -> None:
    with usage.track(job.usage or usage.new_usage()) as u:
        job.usage = u
        await _run_job(job)


async def _run_job(job: Job) -> None:
    job.status = "running"
    job.results = [ProductResult(product=p) for p in job.request.products]
    try:
        if not settings.serper_configured or not settings.openai_configured:
            raise RuntimeError("SERPER_API_KEY / OPENAI_API_KEY not set in backend/.env")
        await _check_openai_key()
        sem = asyncio.Semaphore(settings.max_concurrency)  # shared across products
        async with httpx.AsyncClient(timeout=30) as client:
            outcomes = await asyncio.gather(
                *(_run_product(client, sem, job, i) for i in range(len(job.request.products))),
                return_exceptions=True,
            )
        for i, o in enumerate(outcomes):
            if isinstance(o, Exception):
                log.error("product failed", exc_info=o)
                job.results[i].done = True
                job.log.append(f"[{job.request.products[i]}] failed: {o}")
        job.status = "completed"
    except Exception as e:
        log.exception("job failed")
        job.status, job.error = "failed", str(e)
    finally:
        await fetcher.close_browser()
