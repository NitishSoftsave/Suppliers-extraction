"""Turns an LLM-expanded product profile into Serper queries."""
from ..schemas import ProductProfile

DIRECTORY_SITES = [
    "indiamart.com",
    "tradeindia.com",
    "exportersindia.com",
    "justdial.com",
]


MAX_LOCATIONS = 5  # each extra location adds ~5 Google searches (~$0.005)


def plan_queries(profile: ProductProfile, places: list[str] | None = None) -> dict:
    """places: location phrases (cities / states). One location -> full query set; several ->
    a compact set per location so every location gets its own Google + Maps + directory results."""
    places = (places or [])[:MAX_LOCATIONS]
    if len(places) <= 1:
        return _plan_one(profile, places[0] if places else None)
    main, *alts = profile.search_terms
    web, maps = [], []
    for p in places:
        web += [f"{main} manufacturers in {p} contact number email",
                f"{main} manufacturer in {p} site:indiamart.com",
                f"{main} manufacturer in {p} site:justdial.com"]
        if alts:
            web.append(f"{alts[0]} manufacturers in {p}")
        maps.append(f"{main} manufacturers in {p}")
    either = " or ".join(places)
    web += [f"ISO certified {main} manufacturer in {either}"]
    web += [f"{main} manufacturer {either} site:{d}" for d in ("tradeindia.com", "exportersindia.com")]
    return {"web": web, "places": maps}


def _plan_one(profile: ProductProfile, state: str | None) -> dict:
    loc = f" in {state}" if state else " in India"
    main, *alts = profile.search_terms
    web = [
        f"{main} manufacturers{loc} contact number email",
        f"{main} company{loc} contact us",
        f"ISO certified {main} manufacturer{loc}",  # surfaces compliant suppliers
    ]
    web += [f"{t} manufacturers{loc}" for t in alts[:3]]
    web += [f"{main} manufacturer{loc} site:{d}" for d in DIRECTORY_SITES]
    places = [f"{t} manufacturers{loc}" for t in profile.search_terms[:2]]
    return {"web": web, "places": places}
