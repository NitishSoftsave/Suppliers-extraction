import asyncio
import logging
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import BackgroundTasks, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .pipeline import summary
from .pipeline.runner import run_job
from .pipeline.validator import INDIAN_STATES, parse_location
from .pipeline.usage import new_usage, track
from .pipeline.vision import ImageError, analyze_image, decode_image
from .schemas import (ConfirmRequest, Identification, IdentifyRequest, Job, RejectRequest,
                      SearchRequest, SummaryRequest, SupplierSummary)

# Playwright needs subprocess support, which requires the Proactor loop on Windows.
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("app")


@asynccontextmanager
async def lifespan(_: FastAPI):
    loop = type(asyncio.get_running_loop()).__name__
    log.info("event loop: %s | openai=%s serper=%s", loop,
             settings.openai_configured, settings.serper_configured)
    yield


app = FastAPI(title="Supplier Extraction API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
    allow_methods=["*"],
    allow_headers=["*"],
)

# In-memory job store (swap for a DB when results need to persist).
JOBS: dict[str, Job] = {}


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "openai_configured": settings.openai_configured,
        "serper_configured": settings.serper_configured,
    }


@app.get("/api/states")
def states():
    return INDIAN_STATES


@app.get("/api/cities")
def cities(state: str | None = None):
    """Known industrial cities (for autocomplete); any other city name is also accepted."""
    from .pipeline.validator import CITY_ALIASES, CITY_STATE
    out = {c.title(): st for c, st in CITY_STATE.items() if c not in CITY_ALIASES}
    return sorted(c for c, st in out.items() if not state or st == state)


@app.get("/api/parse-location")
def parse_location_api(text: str):
    """Preview how a typed product line is split into product + location."""
    product, sts, cts = parse_location(text)
    return {"product": product, "states": sts, "cities": cts}


@app.post("/api/searches", response_model=Job, status_code=202)
def create_search(req: SearchRequest, bg: BackgroundTasks):
    req.products = [p.strip() for p in req.products if p.strip()]
    if not req.products:
        raise HTTPException(422, "At least one product is required")
    job = Job(id=uuid.uuid4().hex[:12], request=req)
    JOBS[job.id] = job
    bg.add_task(run_job, job)
    return job


@app.get("/api/searches/{job_id}", response_model=Job)
def get_search(job_id: str):
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return job


@app.post("/api/searches/{job_id}/summary", response_model=SupplierSummary)
async def supplier_summary(job_id: str, req: SummaryRequest):
    """AI Summary for one supplier of a search: what it does and why it matched. Grounded in the
    supplier's verified fields; cached while those fields and the search criteria are unchanged."""
    job = JOBS.get(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    res = next((r for r in job.results if r.product == req.product), None)
    sup = next((s for s in res.suppliers if s.name == req.supplier), None) if res else None
    if not (res and sup):
        raise HTTPException(404, "Supplier not found in this search")
    return await summary.get_summary(sup, res, job.request)


# ---------- image -> identification -> human review -> supplier search ----------
IDENTIFICATIONS: dict[str, Identification] = {}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _get_ident(ident_id: str) -> Identification:
    ident = IDENTIFICATIONS.get(ident_id)
    if not ident:
        raise HTTPException(404, "Identification not found")
    return ident


@app.post("/api/identify", response_model=Identification, status_code=201)
async def identify(req: IdentifyRequest):
    """Step 1: the vision model proposes what the photo shows. Nothing is searched yet."""
    try:
        raw, mime = decode_image(req.image)
    except ImageError as e:
        raise HTTPException(422, str(e))
    try:
        with track(new_usage()) as used:
            analysis = await analyze_image(raw, mime)
    except Exception as e:
        log.warning("image analysis failed: %s", e)
        raise HTTPException(502, f"Image analysis failed: {type(e).__name__}")
    ident = Identification(id=uuid.uuid4().hex[:12], analysis=analysis, created_at=_now(), usage=used)
    IDENTIFICATIONS[ident.id] = ident
    log.info("identified %s: %s (%s, %s)", ident.id, analysis.item_name, analysis.kind, analysis.confidence)
    return ident


@app.get("/api/identifications/{ident_id}", response_model=Identification)
def get_identification(ident_id: str):
    return _get_ident(ident_id)


@app.post("/api/identifications/{ident_id}/confirm", response_model=Job, status_code=202)
def confirm_identification(ident_id: str, req: ConfirmRequest, bg: BackgroundTasks):
    """Step 2: a human approves (or corrects) the product; only then does the supplier search start."""
    ident = _get_ident(ident_id)
    if ident.status != "pending_review":
        raise HTTPException(409, f"Identification already {ident.status}")
    if ident.analysis.kind == "not_manufacturing" and not req.override:
        raise HTTPException(422, "AI says this is not a manufacturing item; set override=true to search anyway")
    product = req.product.strip()
    ident.status, ident.reviewed_at = "confirmed", _now()
    ident.confirmed_product, ident.reviewer_note = product, req.reviewer_note
    search = SearchRequest(products=[product], **req.model_dump(
        include={"state", "states", "cities", "limit", "include_traders", "use_ai_knowledge", "verified_only"}))
    job = Job(id=uuid.uuid4().hex[:12], request=search)
    job.log.append(f"Product from photo, confirmed by reviewer: {product}"
                   f" (AI saw: {ident.analysis.item_name}, {ident.analysis.kind})")
    JOBS[job.id] = job
    ident.job_id = job.id
    bg.add_task(run_job, job)
    return job


@app.post("/api/identifications/{ident_id}/reject", response_model=Identification)
def reject_identification(ident_id: str, req: RejectRequest):
    ident = _get_ident(ident_id)
    if ident.status != "pending_review":
        raise HTTPException(409, f"Identification already {ident.status}")
    ident.status, ident.reviewed_at, ident.reviewer_note = "rejected", _now(), req.reviewer_note
    return ident
