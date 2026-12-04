"""Debug: trace Google Maps candidates for one product through filter -> pool -> enrich -> rank."""
import asyncio
import sys

import httpx

sys.path.insert(0, ".")
from app.pipeline import discovery, extractor, runner, validator  # noqa: E402

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())


async def main(product: str):
    profile = await extractor.expand_product(product)
    print("terms:", profile.search_terms)
    async with httpx.AsyncClient(timeout=30) as c:
        places = await discovery.search_places(c, f"{profile.search_terms[0]} manufacturers in India")
        print(f"\nplaces: {len(places)}")
        for p in places:
            print(f"  {p.name} | {p.capabilities} | {p.phone} | {p.website} | {p.address}")
        rel = await extractor.filter_places(profile, places)
        print(f"\nrelevant: {len(rel)}")
        pool = runner.Pool(validator.LocationFilter(), False)
        for p in rel:
            pool.add(p)
        print(f"in pool after add: {len(pool.items)}")
        sem = asyncio.Semaphore(6)
        await asyncio.gather(*(runner._enrich(c, sem, profile, s) for s in pool.items.values()))
        for s in pool.items.values():
            print(f"  {s.name} | type={s.business_type} | email={s.email} | state={s.state}")
        print(f"\nranked: {[s.name for s in pool.ranked(10)]}")


asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "Sheet metal parts"))
