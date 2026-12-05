from typing import Literal, Optional

from pydantic import BaseModel, Field

BusinessType = Literal["manufacturer", "job_work", "trader", "unknown"]
Capability = Literal["confirmed", "likely", "unverified", "no"]


class SearchRequest(BaseModel):
    products: list[str] = Field(min_length=1, max_length=10)
    state: Optional[str] = None  # single Indian state (kept for compatibility; merged into states)
    states: list[str] = Field(default=[], max_length=10)  # any of these states (OR); empty = all India
    cities: list[str] = Field(default=[], max_length=10)  # any of these cities; a city narrows its state
    limit: int = Field(default=10, ge=1, le=50)  # suppliers per product
    include_traders: bool = False  # traders/dealers/distributors are excluded by default
    use_ai_knowledge: bool = True  # also ask the LLM for known manufacturers (then verify each)
    verified_only: bool = True  # only return suppliers whose OWN website shows they make it


class Supplier(BaseModel):
    name: str
    email: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    address: Optional[str] = None
    website: Optional[str] = None
    source_url: Optional[str] = None
    source: Optional[str] = None  # google_places | web | ai_knowledge
    contact_source: Optional[str] = None  # where phone/email were confirmed
    # reliability / compliance signals
    business_type: BusinessType = "unknown"
    capabilities: Optional[str] = None  # what they make (evidence) or Maps category
    gstin: Optional[str] = None
    gst_valid: bool = False  # format + checksum OK and state code consistent
    certifications: list[str] = []
    established_year: Optional[int] = None
    rating: Optional[float] = None
    reviews: Optional[int] = None
    # capability to manufacture + deliver the requested product (from their own website)
    capability: Capability = "unverified"
    capability_evidence: Optional[str] = None  # quote from their site
    products_made: list[str] = []
    capacity: Optional[str] = None  # size / weight / tonnage / machines / volume
    processes: list[str] = []  # in-house processes
    materials: list[str] = []
    industries: list[str] = []
    delivery: Optional[str] = None  # PAN India / export countries / lead time
    custom_orders: Optional[bool] = None  # makes to customer drawing/spec
    sources: list[str] = []
    score: int = 0
    flags: list[str] = []


class LLMSupplier(BaseModel):
    """Shape the LLM must return (strict structured output)."""

    name: str
    is_relevant: bool  # actually makes / does the requested product or process
    business_type: BusinessType
    capabilities: Optional[str]  # short phrase of what they make, from the text
    email: Optional[str]
    phone: Optional[str]
    city: Optional[str]
    state: Optional[str]
    address: Optional[str]
    website: Optional[str]
    gstin: Optional[str]
    certifications: list[str]
    established_year: Optional[int]


class LLMExtraction(BaseModel):
    suppliers: list[LLMSupplier]


class ProductProfile(BaseModel):
    """LLM-expanded understanding of a product, used for queries and relevance checks."""

    search_terms: list[str]  # 2-4 terms Indian suppliers use, first = best
    description: str  # one line: what a relevant supplier does
    requirements: str = ""  # what a supplier needs (processes/equipment/capacity) to make it


class KnownCompany(BaseModel):
    """A manufacturer the LLM recalls from its own knowledge. UNVERIFIED until checked online."""

    name: str
    city: Optional[str]
    website: Optional[str]


class KnownCompanies(BaseModel):
    companies: list[KnownCompany]


class CapabilityAssessment(BaseModel):
    """LLM verdict on one supplier, from their own website text."""

    can_make: Literal["confirmed", "likely", "no"]
    evidence: Optional[str]  # short quote from the text supporting the verdict
    business_type: BusinessType
    products_made: list[str]
    capacity: Optional[str]
    processes: list[str]
    materials: list[str]
    industries: list[str]
    delivery: Optional[str]
    custom_orders: Optional[bool]
    certifications: list[str]
    established_year: Optional[int]


class LLMSupplierSummary(BaseModel):
    """Shape the LLM must return for the AI Summary (strict structured output)."""

    overview: str  # what the company does, from the supplied facts only
    why_matched: str  # how it meets THIS search (product, location, capability evidence)
    highlights: list[str]  # up to 4 short, fact-only bullets


class RelevantIndices(BaseModel):
    relevant: list[int]


class AuditVerdict(BaseModel):
    index: int
    name: str  # echoed back so a mis-indexed answer can be detected
    relevant: bool
    reason: str


class AuditResult(BaseModel):
    verdicts: list[AuditVerdict]


class ProductResult(BaseModel):
    product: str
    location: Optional[str] = None  # e.g. "Pune or Karnataka" (from filters and/or the typed text)
    search_terms: list[str] = []
    suppliers: list[Supplier] = []
    done: bool = False


class Job(BaseModel):
    id: str
    status: Literal["queued", "running", "completed", "failed"] = "queued"
    request: SearchRequest
    results: list[ProductResult] = []
    log: list[str] = []
    error: Optional[str] = None
    usage: dict = {}  # OpenAI tokens (total + per step) and Serper calls for this search


# ---------- AI Summary of one supplier ----------
class SummaryRequest(BaseModel):
    product: str  # ProductResult.product the supplier is listed under (exactly as in the job)
    supplier: str  # Supplier.name


class SupplierSummary(BaseModel):
    overview: str
    why_matched: str
    highlights: list[str] = []
    unavailable: list[str] = []  # facts we do not have for this company (computed in code, not by the LLM)
    generated: bool = True  # False = built from the verified fields only (AI unavailable / failed a check)
    cached: bool = False
    usage: dict = {}


# ---------- image identification + human verification ----------
ImageKind = Literal["product", "machinery", "not_manufacturing"]


class ImageAnalysis(BaseModel):
    """What the vision model sees in the photo (LLM structured output)."""
    kind: ImageKind  # manufactured part/product, manufacturing machine, or neither
    item_name: str  # what the object is, e.g. "Forged steel weld-neck flange"
    search_product: str  # what to search suppliers for, e.g. "Forged flanges"
    manufacturing_process: Optional[str] = None  # likely process, e.g. "hot forging + CNC machining"
    material: Optional[str] = None  # visible/likely material
    description: str  # what is visible in the photo, one or two sentences
    alternatives: list[str] = []  # other plausible identifications / search terms
    confidence: Literal["high", "medium", "low"]
    reason: str  # why it is (or is not) a manufacturing item


class IdentifyRequest(BaseModel):
    image: str  # data URL (data:image/jpeg;base64,...) or bare base64


class Identification(BaseModel):
    id: str
    status: Literal["pending_review", "confirmed", "rejected"] = "pending_review"
    analysis: ImageAnalysis
    created_at: str
    reviewed_at: Optional[str] = None
    confirmed_product: Optional[str] = None  # the product name the human approved (may be edited)
    reviewer_note: Optional[str] = None
    job_id: Optional[str] = None  # supplier search started after confirmation
    usage: dict = {}  # OpenAI tokens used by the identification


class ConfirmRequest(BaseModel):
    product: str = Field(min_length=2, max_length=120)  # human-approved (possibly edited) product
    reviewer_note: Optional[str] = None
    override: bool = False  # human insists on searching although AI said "not manufacturing"
    state: Optional[str] = None
    states: list[str] = []
    cities: list[str] = []
    limit: int = Field(default=10, ge=1, le=50)
    include_traders: bool = False
    use_ai_knowledge: bool = True
    verified_only: bool = True


class RejectRequest(BaseModel):
    reviewer_note: Optional[str] = None
