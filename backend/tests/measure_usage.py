"""Measure tokens + cost of one supplier search and of image identifications (API must be running).
Usage: python tests/measure_usage.py [product] [limit]"""
import base64
import json
import sys
import time

import httpx

sys.path.insert(0, ".")
from app.config import settings  # noqa: E402


def sample_image(q: str) -> tuple[bytes, str]:
    r = httpx.post("https://google.serper.dev/images", json={"q": q, "gl": "in", "num": 10},
                   headers={"X-API-KEY": settings.serper_api_key}, timeout=20)
    for it in r.json().get("images", []):
        try:
            img = httpx.get(it["imageUrl"], timeout=15, follow_redirects=True, headers={"User-Agent": "Mozilla/5.0"})
            if img.status_code == 200 and img.headers.get("content-type", "").startswith("image/") \
                    and 5_000 < len(img.content) < 6_000_000:
                return img.content, img.headers["content-type"].split(";")[0]
        except Exception:
            continue
    raise RuntimeError(q)

API = "http://127.0.0.1:8000/api"
# USD list prices (verify on openai.com / serper.dev before relying on them)
IN, CACHED, OUT = 0.10 / 1e6, 0.01 / 1e6, 0.50 / 1e6  # gpt-6-luna per token
SERPER = 0.001  # USD per credit (starter pack $50 / 50k)


def cost(u):
    llm = (u["input_tokens"] - u["cached_input_tokens"]) * IN + u["cached_input_tokens"] * CACHED + u["output_tokens"] * OUT
    serper = sum(u["serper_calls"].values()) * SERPER
    return llm, serper


def show(title, u, secs):
    llm, serper = cost(u)
    print(f"\n== {title} ({secs}s)")
    print(f"LLM calls {u['llm_calls']} | input {u['input_tokens']:,} (cached {u['cached_input_tokens']:,}) | "
          f"output {u['output_tokens']:,} (reasoning {u['reasoning_tokens']:,})")
    for k, s in sorted(u["by_step"].items(), key=lambda x: -x[1]["input_tokens"]):
        print(f"   {k:17s} calls {s['calls']:3d} | in {s['input_tokens']:8,} | out {s['output_tokens']:7,}")
    print(f"Serper calls {u['serper_calls']}")
    print(f"COST: OpenAI ${llm:.4f} + Serper ${serper:.4f} = ${llm + serper:.4f}")


product = sys.argv[1] if len(sys.argv) > 1 else "Heavy forging"
limit = int(sys.argv[2]) if len(sys.argv) > 2 else 10

for q in ["forged steel flange product photo", "CNC lathe machine", "sheet metal enclosure fabricated"]:
    raw, ct = sample_image(q)
    t0 = time.time()
    d = httpx.post(f"{API}/identify", json={"image": f"data:{ct};base64,{base64.b64encode(raw).decode()}"},
                   timeout=120).json()
    show(f"IMAGE: {q} -> {d['analysis']['item_name']} ({len(raw)//1024} KB)", d["usage"], int(time.time() - t0))

t0 = time.time()
job = httpx.post(f"{API}/searches", json={"products": [product], "limit": limit}).json()
while job["status"] not in ("completed", "failed"):
    time.sleep(5)
    job = httpx.get(f"{API}/searches/{job['id']}").json()
show(f"SEARCH: {product}, limit {limit} -> {len(job['results'][0]['suppliers'])} suppliers",
     job["usage"], int(time.time() - t0))
print(json.dumps(job["usage"]))
