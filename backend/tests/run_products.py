"""Live end-to-end check: submit products to a running API, wait, save JSON + print a summary.
Usage: python tests/run_products.py <out.json> [state] [limit] [product ...]"""
import json
import sys
import time

import httpx

API = "http://127.0.0.1:8000/api"
DEFAULT = ["Sheet metal parts", "Heavy fabrication", "Heavy machining",
           "Cold forging", "Hard forging", "Ring rolling"]

out = sys.argv[1]
state = (sys.argv[2] if len(sys.argv) > 2 else "-").strip("-") or None  # "-" = all India
limit = int(sys.argv[3]) if len(sys.argv) > 3 else 10
products = sys.argv[4:] or DEFAULT

t0 = time.time()
job = httpx.post(f"{API}/searches", json={"products": products, "state": state, "limit": limit}).json()
while True:
    time.sleep(5)
    job = httpx.get(f"{API}/searches/{job['id']}").json()
    if job["status"] in ("completed", "failed"):
        break
with open(out, "w", encoding="utf-8") as f:
    json.dump(job, f, indent=2, ensure_ascii=False)

print(f"status={job['status']} secs={int(time.time() - t0)} error={job['error']}")
for r in job["results"]:
    sups = r["suppliers"]
    n = len(sups)
    both = sum(1 for s in sups if s.get("phone") and s.get("email"))
    print(f"\n== {r['product']} [location: {r.get('location') or 'All India'}]: {n} suppliers, {both} with phone+email")
    for s in sups:
        extra = ""
        if "score" in s:
            extra = f" | score={s['score']} type={s.get('business_type')} gst={s.get('gstin') or '-'} cert={','.join(s.get('certifications') or []) or '-'}"
        print(f"  - {s['name'][:60]} | {s.get('phone') or '-'} | {s.get('email') or '-'} | "
              f"{s.get('city') or '-'}, {s.get('state') or '-'} | {s.get('website') or '-'}{extra}")
        if "contact_source" in s:
            print(f"      found via: {s.get('source')} | contacts from: {s.get('contact_source') or '-'}")
        if "capability" in s:
            print(f"      CAN MAKE: {s['capability']} | evidence: {(s.get('capability_evidence') or '-')[:110]}")
            print(f"      capacity: {(s.get('capacity') or '-')[:90]} | in-house: {', '.join(s.get('processes') or [])[:80] or '-'}"
                  f" | delivery: {(s.get('delivery') or '-')[:60]}")
