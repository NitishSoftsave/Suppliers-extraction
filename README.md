# Supplier Finder

Enter manufacturing products/processes (e.g. "Sheet metal parts", "Ring rolling") + optional Indian
state → get **Indian** suppliers with name, phone, email, location, website, GSTIN, certifications and a
**reliability score**.

## Pipeline (per product, products run in parallel)
1. **Expand** – LLM turns the typed product into industry search terms ("Hard forging" → hot forging,
   closed die forging, drop forging), a one-line description of a relevant supplier, and the
   **requirements** to make it (in-house processes, equipment, typical capacity).
2. **Discover** – Serper: Google Maps (2 queries) + Google Search (~10 queries incl. IndiaMART,
   TradeIndia, ExportersIndia, Justdial, "ISO certified …"). Social, job, market-research and
   document sites are skipped. Serper calls are rate-limited with retry on 429.
3. **Filter Maps** – LLM drops clearly unrelated Maps businesses (by name + category).
4. **Read pages** – httpx → Playwright fallback; LLM extracts each supplier with business type
   (manufacturer / job-work / trader), capabilities, contacts, GSTIN, certifications, year established.
5. **Validate** – phone/email/GSTIN/certifications must literally appear on the page; GSTIN checksum;
   website and email must belong to the named company; foreign suppliers dropped; traders excluded
   (optional); duplicates merged by website, phone and normalised name; state filter.
6. **Capability check on own website** – for the top N + N/2 candidates, read home + products/
   infrastructure + contact pages and ask: *can they manufacture and deliver this product?*
   Verdict `confirmed` / `likely` / `no` with a quoted evidence line, plus capacity (size, weight,
   press tonnage, machines), in-house processes, materials, industries, concrete delivery coverage
   (PAN India / export countries / lead time) and whether they make to customer drawings.
   `no` is removed. Also fills missing email/phone/GSTIN/certs and infers state.
7. **Relevance audit** – one strict LLM pass with a per-supplier verdict; removes clear mismatches.
8. **Score & rank** – ranked by capability (confirmed > likely > unverified), then score 0–100:
   capability (confirmed 25 / likely 12), valid GSTIN matching state (12), certifications (10),
   type (10), phone (8), email (8), concrete delivery (5), own website (5), address (4),
   makes to drawing (3), Google rating ≥4 with ≥10 reviews (5), ≥2 sources (5), ≥5 years (5).
   Flags explain the score. With a state filter, only suppliers whose location is confirmed in
   that state are returned.

## Run (Windows)
```powershell
# one-time setup
cd backend
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe -r requirements.txt
.venv\Scripts\python.exe -m playwright install chromium
copy .env.example .env      # put real OPENAI_API_KEY and SERPER_API_KEY

# start API (uses base uv Python + venv packages; Application Control blocks .venv\Scripts\python.exe)
powershell -ExecutionPolicy Bypass -File backend\start.ps1

# frontend (new terminal)
cd frontend
npm install
npm run dev                 # http://localhost:5173 (or next free port)
```
Do not use `uvicorn --reload` on Windows: it switches to a SelectorEventLoop and Playwright can't
start Chromium. `run.py` keeps the Proactor loop.

## API
- `POST /api/searches` `{ "products": ["Ring rolling"], "state": "Tamil Nadu", "limit": 10, "include_traders": false }` → job (202)
- `GET /api/searches/{id}` → status, search terms used, partial/final results, activity log (poll every 2s)
- `GET /api/states`, `GET /api/health`

## Tests
- `tests/smoke_offline.py` – validator rules (incl. real failure cases) + httpx/Playwright fetch. No keys needed.
- `tests/audit_check.py` – live LLM check that the relevance audit keeps real suppliers.
- `tests/run_products.py <out.json> <state|-> <limit> [products…]` – live end-to-end run against the API.
- `tests/debug_places.py <product>` – trace Maps results through filter → enrich → rank.

## Limits / later
- GSTIN is checked for format, checksum and state code only; confirming it is **active** needs a GST
  verification API (paid GSP) – planned.
- Jobs are in-memory (lost on restart); no auth yet; export (CSV/XLSX) planned.
- IndiaMART/Justdial often show relay numbers (e.g. 080-4xxx) instead of the supplier's own number.

## Search by photo (with human verification)

1. **Capture / upload** – in the UI choose *Search by: Photo*, then upload a photo or use the camera.
   The browser downsizes it to max 1280 px (JPEG) before sending.
2. **AI identification** – `POST /api/identify {image: <data URL>}`. The vision model
   (`OPENAI_VISION_MODEL`, default = `OPENAI_MODEL`) classifies it as `product`, `machinery` or
   `not_manufacturing`, and proposes `item_name`, `search_product`, process, material, alternatives
   and confidence. Nothing is searched yet; status is `pending_review`.
3. **Human verification** – the reviewer accepts or edits the product name (or picks an alternative):
   - `POST /api/identifications/{id}/confirm {product, reviewer_note?, override?, state, limit, ...}`
     starts the normal supplier search and returns the Job. `not_manufacturing` items need
     `override=true` ("Search anyway").
   - `POST /api/identifications/{id}/reject` discards it (retake the photo).
   - Confirm/reject only once (409 afterwards). `GET /api/identifications/{id}` shows who-approved-what
     (confirmed product, note, timestamps, job id).
4. The search then runs exactly like a typed product (website-verified manufacturers, contacts from own site).

Test: `python tests/identify_check.py [--search]` (pulls sample photos via Serper image search).
Limits: images up to `MAX_IMAGE_MB` (8 MB), JPEG/PNG/WEBP/GIF; identifications are kept in memory.

## Location: several states and cities

- Request fields: `states: [...]` (any of) and `cities: [...]` (any of). Old `state` still works.
  A city inside a chosen state narrows that state (Maharashtra + Pune = Pune only); other cities are added.
- Or type it with the product (one product per line): `Steel metal sheets in Karnataka or Maharashtra`,
  `Forgings in Pune, Chennai`, `Ring rolling near Chakan`. A typed location applies to that product only
  and overrides the form filters. Preview: `GET /api/parse-location?text=...`.
- City matching knows old names (Bangalore/Bengaluru, Bombay/Mumbai…) and industrial areas
  (Chakan, Bhosari, Pimpri → Pune; Peenya, Bommasandra → Bengaluru; Ambattur, Sriperumbudur → Chennai…).
- Final list keeps only suppliers whose location is confirmed in a wanted state/city.
- Each location gets its own Google, Maps, IndiaMART and Justdial searches (max 5 locations; about 5 extra Serper calls each).
- `GET /api/cities?state=...` lists known industrial cities (any other city name is accepted too).
