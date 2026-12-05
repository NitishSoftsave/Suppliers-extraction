"""All LLM calls: product expansion, Maps relevance filter, structured extraction from pages."""
import logging

from openai import AsyncOpenAI
from pydantic import BaseModel

from ..config import settings
from .usage import record_llm
from ..schemas import (AuditResult, CapabilityAssessment, KnownCompanies, LLMExtraction,
                       LLMSupplierSummary, ProductProfile, RelevantIndices, Supplier)

log = logging.getLogger(__name__)
_client: AsyncOpenAI | None = None


def _get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        # default SDK timeout is 10 min; a network blip must not stall a whole search
        _client = AsyncOpenAI(api_key=settings.openai_api_key, timeout=60, max_retries=2)
    return _client


async def _parse(system: str, user: str, fmt):
    resp = await _get_client().chat.completions.parse(
        model=settings.openai_model,
        messages=[{"role": "system", "content": system}, {"role": "user", "content": user}],
        response_format=fmt,
    )
    record_llm(STEP_NAMES.get(fmt.__name__, fmt.__name__), resp.usage)
    return resp.choices[0].message.parsed


STEP_NAMES = {"_ExpandOut": "expand_product", "KnownCompanies": "ai_recall",
              "CapabilityAssessment": "capability_check", "RelevantIndices": "maps_filter",
              "AuditResult": "relevance_audit", "LLMExtraction": "page_extraction",
              "LLMSupplierSummary": "ai_summary"}


# ---------- 1. product expansion ----------
EXPAND_SYSTEM = """You are an Indian industrial sourcing expert.
Given a product or manufacturing process a buyer typed (it may be informal or misspelled),
return:
- search_terms: 2-4 short search terms Indian manufacturers actually use on their websites and
  on IndiaMART for this capability. First term = most common. Interpret informal names
  (e.g. "hard forging" -> "hot forging"). No location words, no "manufacturer" word.
- description: one sentence describing what a relevant supplier makes or does.
- requirements: one or two sentences on what a supplier must have IN-HOUSE to manufacture and
  deliver this product (key processes, equipment, typical capacity), e.g. for heavy forging:
  "open-die forging presses/hammers (typically 1000T+), heavy weight range (hundreds of kg to
  tonnes), heat treatment and machining"."""


class _ExpandOut(BaseModel):
    search_terms: list[str]
    description: str
    requirements: str


async def expand_product(product: str) -> ProductProfile:
    try:
        p = await _parse(EXPAND_SYSTEM, product, _ExpandOut)
        terms = [t.strip() for t in p.search_terms if t.strip()][:4]
        if product.lower() not in (t.lower() for t in terms):
            terms.append(product)  # always keep what the user typed
        return ProductProfile(search_terms=terms, description=p.description, requirements=p.requirements)
    except Exception as e:
        log.warning("expand failed for %s: %s", product, e)
        return ProductProfile(search_terms=[product], description=f"Manufacturer of {product}")


# ---------- LLM knowledge: candidate manufacturers (verified later, never trusted directly) ----------
RECALL_SYSTEM = """You are an Indian industrial sourcing expert. From your own knowledge, list real
companies in India that manufacture the requested product/process in-house.
- Only companies you are confident exist and actually do this work. Fewer is better than wrong.
- Prefer established manufacturers (not traders, not machine sellers).
- name: the company's real name. city: plant city if known, else null.
- website: official website domain only if you are sure of it, else null.
- Do NOT provide phone numbers or emails.
Return up to 15 companies."""


async def recall_manufacturers(profile: ProductProfile, state: str | None) -> list:
    where = f"located in {state}, India" if state else "located in India"
    user = (f"Product/process: {profile.search_terms[0]} (also: {', '.join(profile.search_terms[1:]) or '-'})\n"
            f"Needs in-house: {profile.requirements or profile.description}\nCompanies {where}.")
    try:
        r = await _parse(RECALL_SYSTEM, user, KnownCompanies)
        return [c for c in r.companies if c.name.strip()][:15]
    except Exception as e:
        log.warning("recall failed: %s", e)
        return []


# ---------- capability assessment (supplier's own website) ----------
CAPABILITY_SYSTEM = """You assess whether an Indian company can MANUFACTURE and DELIVER a product
for a buyer, using only the text of the company's own website (home, products, infrastructure,
contact pages).
- can_make:
  "confirmed" = the text explicitly shows they make this product/process (or a direct equivalent)
               in-house, ideally with equipment or capacity details;
  "likely"    = they make closely related products and appear to have the needed processes, but
               this exact product is not stated;
  "no"        = they do not make it (different industry, only trading/dealing, only machines
               for it, only services unrelated to it).
- evidence: one short quote or close paraphrase from the text that supports the verdict.
- products_made: up to 6 relevant products they list.
- capacity: size / weight / tonnage / press or machine sizes / monthly volume, as stated.
- processes: in-house processes stated (e.g. forging, machining, heat treatment, testing, painting).
- materials: materials they work with, as stated.
- industries: industries served, as stated.
- delivery: CONCRETE supply coverage only, in a few words: e.g. "PAN India", "Exports to USA,
  Germany, UAE", "Lead time 4-6 weeks". Generic claims ("timely delivery", "serves global
  customers") -> null.
- custom_orders: true if they make to customer drawings/specifications; null if not stated.
- business_type, certifications, established_year: as stated in the text.
Use ONLY the text. Never guess numbers. Use null / [] when absent."""


async def assess_capability(profile: ProductProfile, name: str, url: str, text: str) -> CapabilityAssessment:
    user = (
        f"Product the buyer needs: {profile.search_terms[0]} "
        f"(also: {', '.join(profile.search_terms[1:]) or '-'})\n"
        f"What a capable supplier needs: {profile.requirements or profile.description}\n"
        f"Company: {name}\nWebsite: {url}\n\nWebsite text:\n{text}"
    )
    return await _parse(CAPABILITY_SYSTEM, user, CapabilityAssessment)


# ---------- 2. Maps relevance filter ----------
FILTER_SYSTEM = """You filter Google Maps business results for an industrial buyer.
These results came from a Google Maps search for the requested product, so most are relevant.
Return the indices of businesses to KEEP. Keep a business unless its name or category shows it is
clearly unrelated: retail shops, hardware/tool stores, steel stockists or traders, training
institutes, consultants, logistics, machine-tool sellers, or a clearly different industry.
Generic names ("XYZ Industries", "ABC Engineering") with a manufacturing category must be KEPT;
their own website is checked later."""


async def filter_places(profile: ProductProfile, places: list[Supplier]) -> list[Supplier]:
    if not places:
        return []
    lines = "\n".join(f"{i}. {p.name} | category: {p.capabilities or '-'}" for i, p in enumerate(places))
    user = f"Requested: {profile.search_terms[0]} — {profile.description}\n\nBusinesses:\n{lines}"
    try:
        r = await _parse(FILTER_SYSTEM, user, RelevantIndices)
        keep = set(r.relevant)
        return [p for i, p in enumerate(places) if i in keep]
    except Exception as e:
        log.warning("places filter failed: %s", e)
        return places


AUDIT_SYSTEM = """You are a strict industrial sourcing auditor.
For each supplier (name + what they make), decide whether they actually perform the requested
manufacturing product/process (or a direct equivalent). Sharing a word is NOT enough:
"ring gaskets" is not "ring rolling"; "machine tool dealer" is not "heavy machining";
"steel stockist" is not "sheet metal parts". Forging companies may do several forging processes.
If evidence is missing but the name clearly fits (e.g. "XYZ Ring Forge" for ring rolling), it is
relevant. When unsure, mark relevant=true (only reject clear mismatches).
Return one verdict for EVERY supplier, with its index and name copied exactly."""


async def audit_relevance(profile: ProductProfile, sups: list[Supplier]) -> list[int]:
    """Indices of suppliers to REMOVE. Empty list if the audit fails or looks inconsistent."""
    if not sups:
        return []
    lines = "\n".join(
        f"{i}. {s.name} | makes: {', '.join(s.products_made[:4]) or s.capabilities or '-'}"
        f" | evidence: {s.capability_evidence or '-'}" for i, s in enumerate(sups))
    user = (f"Requested: {profile.search_terms[0]} (also: {', '.join(profile.search_terms[1:]) or '-'})"
            f" — {profile.description}\n\nSuppliers:\n{lines}")
    try:
        r = await _parse(AUDIT_SYSTEM, user, AuditResult)
    except Exception as e:
        log.warning("relevance audit failed: %s", e)
        return []
    norm = lambda s: "".join(ch for ch in s.lower() if ch.isalnum())  # noqa: E731
    remove = []
    for v in r.verdicts:
        if v.relevant or not (0 <= v.index < len(sups)):
            continue
        if norm(v.name)[:12] != norm(sups[v.index].name)[:12]:
            log.warning("audit index/name mismatch, ignoring: %s vs %s", v.name, sups[v.index].name)
            continue
        remove.append(v.index)
    if len(remove) > len(sups) * 0.6:  # implausible mass rejection -> don't trust it
        log.warning("audit wanted to drop %d/%d, ignoring", len(remove), len(sups))
        return []
    return remove


# ---------- AI Summary: a buyer-facing briefing on one already-verified supplier ----------
SUMMARY_SYSTEM = """You write a short briefing for an industrial buyer about ONE Indian company that
a search returned. You get a JSON object with the buyer's search ("search") and the facts we hold
about the company ("company"). Use ONLY those facts.
- overview: 1-2 sentences, max 45 words. What the company is and does: business type, what it makes,
  main processes, where it is based. Skip anything not in the facts.
- why_matched: 1-2 sentences, max 50 words. Explain how this company meets THIS search: name the
  product searched; cite the capability evidence (the quote or the processes/capacity); if a location
  was requested say whether it is in that location; mention contacts only if "contact_source" says they
  come from the company's own website. Be honest about the strength of the match: "confirmed" means its
  own website shows it makes the product; "likely" means it makes closely related products; "unverified"
  means we could not confirm it - say that plainly and never claim more.
- highlights: up to 4 bullets, each max 12 words, each a concrete fact from the data (capacity,
  certifications, year established, delivery coverage, valid GSTIN, Google rating, custom-drawing work).
  Fewer is better than padding.
Hard rules: never invent or estimate anything. No employee counts, revenue, customers, awards, or
numbers that are not in the facts. Do not mention what is missing. No marketing language, no
superlatives ("leading", "best"). Plain English."""


async def summarize_supplier(payload: str) -> LLMSupplierSummary:
    return await _parse(SUMMARY_SYSTEM, payload, LLMSupplierSummary)


# ---------- 3. page extraction ----------
EXTRACT_SYSTEM = """You extract manufacturer/supplier data from Indian web page text.
Rules:
- Return every company LOCATED IN INDIA on the page that offers the requested product or
  process (a listing page may contain several). Skip companies located outside India.
- name: the company's actual name. Skip entries whose name is just a product description
  (e.g. "Ring Rolling Manufacturer"). Do not return the publisher of an article or report.
- website/email: only those belonging to that company, not the page publisher or another company.
- is_relevant: true only if the text shows they make/perform the requested product or process
  (or a direct equivalent). Generic "engineering works" with no evidence -> false.
  Sharing a word is NOT enough: e.g. "ring gaskets" is not "ring rolling", "machine tool dealer"
  is not "heavy machining", "sheet metal stockist" is not "sheet metal parts" manufacturing.
- business_type: "manufacturer" (makes products in own facility), "job_work" (provides the
  process as a service on customer material/drawings), "trader" (dealer, distributor,
  stockist, supplier/exporter without manufacturing), "unknown" if not clear.
- capabilities: short phrase quoting what they make, from the text.
- Use ONLY information explicitly present in the text. Never guess. Use null / [] when absent.
- phone, email, gstin: copy exactly as written. gstin is the 15-character Indian GST number.
- certifications: only formal ones stated (e.g. "ISO 9001:2015", "IATF 16949", "AS9100").
- If the page is not about suppliers of the product, return an empty list."""


async def extract_suppliers(profile: ProductProfile, url: str, text: str) -> LLMExtraction:
    user = (
        f"Requested product/process: {profile.search_terms[0]}\n"
        f"Also known as: {', '.join(profile.search_terms[1:]) or '-'}\n"
        f"Relevant supplier: {profile.description}\n"
        f"Needs in-house: {profile.requirements or '-'}\n"
        f"Page URL: {url}\n\nPage text:\n{text}"
    )
    return await _parse(EXTRACT_SYSTEM, user, LLMExtraction) or LLMExtraction(suppliers=[])
