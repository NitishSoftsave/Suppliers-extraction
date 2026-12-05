"""AI Summary of one supplier.

The model never sees the open web: it gets the supplier's already-verified fields plus the buyer's
search criteria, and writes a short briefing. Three safeguards keep it honest:
  1. Only fields we hold are sent (phone/email values are NOT sent, only whether they exist).
  2. Every number in the model's text must also appear in those facts (`ungrounded_numbers`),
     otherwise that text is replaced by a deterministic one built from the same facts.
  3. "What we don't know" is computed in code, never by the model.
Results are cached by a hash of (facts + criteria), so an unchanged company is summarised once.
"""
import asyncio
import hashlib
import json
import logging
import re

from ..config import settings
from ..schemas import ProductResult, SearchRequest, Supplier, SupplierSummary
from . import extractor
from .usage import new_usage, track

log = logging.getLogger(__name__)

PROMPT_VERSION = "1"  # bump when SUMMARY_SYSTEM changes so old cache entries are not reused
MAX_CACHE = 2000
_cache: dict[str, SupplierSummary] = {}
_inflight: dict[str, asyncio.Task] = {}

_NUM = re.compile(r"\d[\d,]*(?:\.\d+)?")
_BUSINESS = {"manufacturer": "manufacturer", "job_work": "job-work / service provider",
             "trader": "trader / dealer", "unknown": "company"}


def build_facts(sup: Supplier, res: ProductResult, req: SearchRequest) -> dict:
    """Only what we actually hold. Empty values are dropped so the model cannot 'fill them in'."""
    company = {
        "name": sup.name,
        "business_type": sup.business_type if sup.business_type != "unknown" else None,
        "city": sup.city, "state": sup.state, "address": sup.address,
        "website": sup.website,
        "can_make_requested_product": sup.capability,  # confirmed | likely | unverified | no
        "capability_evidence_quote": sup.capability_evidence,
        "what_they_make": sup.capabilities,
        "products_made": sup.products_made,
        "capacity": sup.capacity,
        "in_house_processes": sup.processes,
        "materials": sup.materials,
        "industries_served": sup.industries,
        "delivery_coverage": sup.delivery,
        "makes_to_customer_drawing": sup.custom_orders,
        "certifications": sup.certifications,
        "established_year": sup.established_year,
        "gstin_valid": True if sup.gst_valid else None,
        "google_rating": sup.rating, "google_reviews": sup.reviews,
        "has_phone": bool(sup.phone), "has_email": bool(sup.email),
        "contact_source": sup.contact_source,
        "signals": sup.flags,
    }
    search = {
        "product_searched": res.product,
        "location_requested": res.location,
        "search_terms": res.search_terms,
        "traders_included": req.include_traders,
    }
    return {"search": search,
            "company": {k: v for k, v in company.items() if v not in (None, "", [], False)}}


def unavailable_fields(sup: Supplier) -> list[str]:
    """What the buyer would want to know but we do not have (employee count / revenue are never collected)."""
    out = []
    if not sup.phone:
        out.append("Phone number")
    if not sup.email:
        out.append("Email address")
    if not sup.website:
        out.append("Website")
    if not (sup.city or sup.state or sup.address):
        out.append("Location")
    if not sup.capacity:
        out.append("Production capacity")
    if not sup.delivery:
        out.append("Delivery coverage")
    if not sup.certifications:
        out.append("Certifications")
    if not sup.established_year:
        out.append("Year established")
    if not sup.gstin:
        out.append("GSTIN")
    return out + ["Employee count", "Annual revenue"]


def _norm_num(n: str) -> str:
    return n.replace(",", "").rstrip(".")


def ungrounded_numbers(text: str, facts: dict) -> list[str]:
    """Numbers in `text` that appear nowhere in the facts (a sign the model made something up)."""
    blob = json.dumps(facts, ensure_ascii=False).replace(",", "")
    return [n for n in _NUM.findall(text) if _norm_num(n) not in blob]


def fallback_summary(sup: Supplier, res: ProductResult) -> tuple[str, str, list[str]]:
    """Deterministic text from the same verified fields (used when the model is unavailable or fails a check)."""
    place = ", ".join(x for x in (sup.city, sup.state) if x)
    kind = _BUSINESS.get(sup.business_type, "company")
    head = f"{sup.name} is a {kind}" + (f" based in {place}" if place else "") + "."
    what = sup.capabilities or (", ".join(sup.products_made[:4]) if sup.products_made else "")
    overview = head + (f" Listed products: {what}." if what else "")
    verdict = {"confirmed": "Its own website shows it makes this product.",
               "likely": "It makes closely related products, but this exact product is not stated on its website.",
               "unverified": "We could not confirm on its own website that it makes this product.",
               "no": "Its website indicates it does not make this product."}[sup.capability]
    why = f"Matched for “{res.product}”. {verdict}"
    if sup.capability_evidence:
        why += f" Evidence: “{sup.capability_evidence}”"
    hl = []
    if sup.capacity:
        hl.append(f"Capacity: {sup.capacity}")
    if sup.processes:
        hl.append("In-house: " + ", ".join(sup.processes[:4]))
    if sup.certifications:
        hl.append("Certified: " + ", ".join(sup.certifications[:3]))
    if sup.delivery:
        hl.append(f"Delivery: {sup.delivery}")
    return overview, why, hl[:4]


def _key(facts: dict) -> str:
    raw = PROMPT_VERSION + settings.openai_model + json.dumps(facts, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(raw.encode()).hexdigest()


def _fallback(sup: Supplier, res: ProductResult) -> SupplierSummary:
    overview, why, hl = fallback_summary(sup, res)
    return SupplierSummary(overview=overview, why_matched=why, highlights=hl,
                           unavailable=unavailable_fields(sup), generated=False)


async def _generate(key: str, facts: dict, sup: Supplier, res: ProductResult) -> SupplierSummary:
    if not settings.openai_configured:
        return _fallback(sup, res)  # not cached: becomes AI-written once a key is configured
    try:
        with track(new_usage()) as used:
            out = await extractor.summarize_supplier(json.dumps(facts, ensure_ascii=False, indent=1))
    except Exception as e:
        log.warning("summary failed for %s: %s", sup.name, e)
        return _fallback(sup, res)
    if out is None:
        return _fallback(sup, res)

    fb_overview, fb_why, fb_hl = fallback_summary(sup, res)
    overview, why = out.overview.strip(), out.why_matched.strip()
    if not overview or (bad := ungrounded_numbers(overview, facts)):
        log.warning("summary overview dropped for %s (%s)", sup.name, bad if overview else "empty")
        overview = fb_overview
    if not why or (bad := ungrounded_numbers(why, facts)):
        log.warning("summary why_matched dropped for %s (%s)", sup.name, bad if why else "empty")
        why = fb_why
    highlights = [h.strip() for h in out.highlights if h.strip() and not ungrounded_numbers(h, facts)][:4]
    result = SupplierSummary(overview=overview, why_matched=why, highlights=highlights or fb_hl,
                             unavailable=unavailable_fields(sup), generated=True, usage=used)
    if len(_cache) >= MAX_CACHE:
        _cache.pop(next(iter(_cache)))  # oldest first
    _cache[key] = result
    return result


async def get_summary(sup: Supplier, res: ProductResult, req: SearchRequest) -> SupplierSummary:
    facts = build_facts(sup, res, req)
    key = _key(facts)
    if hit := _cache.get(key):
        return hit.model_copy(update={"cached": True, "usage": {}})
    task = _inflight.get(key)
    if task is None:  # concurrent requests for the same company share one LLM call
        task = asyncio.create_task(_generate(key, facts, sup, res))
        _inflight[key] = task
        task.add_done_callback(lambda _t, k=key: _inflight.pop(k, None))
    return await asyncio.shield(task)
