"""Live check of photo -> AI identification -> human-review gate.
Finds sample photos via Serper image search, sends each to /api/identify, then checks the
review rules (no search without confirmation; not-manufacturing needs override; no double confirm).
Usage: python tests/identify_check.py [query ...]   (needs the API running)"""
import base64
import sys

import httpx

sys.path.insert(0, ".")
from app.config import settings  # noqa: E402

API = "http://127.0.0.1:8000/api"
SEARCH = "--search" in sys.argv  # also confirm the first product photo and run the supplier search
QUERIES = [a for a in sys.argv[1:] if a != "--search"] or ["forged steel flange product photo", "CNC lathe machine",
                           "sheet metal enclosure fabricated", "golden retriever dog"]


def sample_image(q: str) -> tuple[bytes, str]:
    r = httpx.post("https://google.serper.dev/images", json={"q": q, "gl": "in", "num": 10},
                   headers={"X-API-KEY": settings.serper_api_key}, timeout=20)
    for it in r.json().get("images", []):
        try:
            img = httpx.get(it["imageUrl"], timeout=15, follow_redirects=True,
                            headers={"User-Agent": "Mozilla/5.0"})
            ct = img.headers.get("content-type", "")
            if img.status_code == 200 and ct.startswith("image/") and 5_000 < len(img.content) < 6_000_000:
                return img.content, ct.split(";")[0]
        except Exception:
            continue
    raise RuntimeError(f"no downloadable image for {q!r}")


first = None
for q in QUERIES:
    raw, ct = sample_image(q)
    r = httpx.post(f"{API}/identify", json={"image": f"data:{ct};base64,{base64.b64encode(raw).decode()}"},
                   timeout=120)
    if r.status_code != 201:
        print(f"[{q}] -> HTTP {r.status_code}: {r.text[:200]}")
        continue
    d = r.json()
    a = d["analysis"]
    print(f"[{q}] -> {a['kind']} ({a['confidence']}) | item: {a['item_name']} | search: {a['search_product']}"
          f" | process: {a['manufacturing_process']} | alt: {a['alternatives']}")
    assert d["status"] == "pending_review" and d["job_id"] is None, "must wait for human review"
    if a["kind"] == "not_manufacturing":
        r2 = httpx.post(f"{API}/identifications/{d['id']}/confirm", json={"product": a["search_product"]})
        assert r2.status_code == 422, "not-manufacturing must need override"
        print("   gate ok: confirm without override refused (422)")
        httpx.post(f"{API}/identifications/{d['id']}/reject", json={"reviewer_note": "test"})
    elif first is None:
        first = d

# bad input is refused
assert httpx.post(f"{API}/identify", json={"image": "data:image/png;base64,aGVsbG8="}).status_code == 422
print("gate ok: non-image refused (422)")

if first and SEARCH:
    import time
    prod = first["analysis"]["search_product"]
    job = httpx.post(f"{API}/identifications/{first['id']}/confirm",
                     json={"product": prod, "reviewer_note": "confirmed in test", "limit": 5}).json()
    assert httpx.get(f"{API}/identifications/{first['id']}").json()["job_id"] == job["id"]
    t0 = time.time()
    while job["status"] not in ("completed", "failed"):
        time.sleep(5)
        job = httpx.get(f"{API}/searches/{job['id']}").json()
    print(f"\nsearch for confirmed product {prod!r}: {job['status']} in {int(time.time() - t0)}s")
    for s in job["results"][0]["suppliers"]:
        print(f"  - {s['name']} | {s.get('phone') or '-'} | {s.get('email') or '-'} | "
              f"{s.get('city') or '-'}, {s.get('state') or '-'} | {s['capability']} | {s.get('website') or '-'}")
    assert httpx.post(f"{API}/identifications/{first['id']}/confirm", json={"product": prod}).status_code == 409
    print("gate ok: cannot confirm twice (409)")
elif first:
    r = httpx.post(f"{API}/identifications/{first['id']}/reject", json={"reviewer_note": "test only"})
    assert r.json()["status"] == "rejected"
    r = httpx.post(f"{API}/identifications/{first['id']}/confirm", json={"product": "x y"})
    assert r.status_code == 409, "rejected item must not start a search"
    print("gate ok: rejected identification cannot be confirmed (409)")
