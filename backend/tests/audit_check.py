"""Live check of the relevance audit on the 'Ring rolling / Tamil Nadu' list that previously failed."""
import asyncio
import sys

sys.path.insert(0, ".")
from app.pipeline import extractor  # noqa: E402
from app.schemas import Supplier  # noqa: E402

SUPS = [
    ("Packings & Jointings Gaskets Pvt. Ltd.", "ring joint gaskets, spiral wound gaskets"),
    ("Charvi Ring Products", "seamless rolled rings, forged rings"),
    ("Goodrich Gasket Private Limited", "ring type joint gaskets"),
    ("Vinir Engineering Limited Unit 2", "custom heavy forgings, seamless rolled rings"),
    ("National Engineering Industries Ltd.", "bearing rings"),
    ("AK Jain Forgings LLP", "ring forgings"),
    ("Sundaram Forgings", None),
    ("Turbo Hi-Tech forge", "rolled rings and forgings"),
]
ALWAYS_KEEP = {"Charvi Ring Products", "Vinir Engineering Limited Unit 2", "AK Jain Forgings LLP",
               "Turbo Hi-Tech forge"}
SHOULD_DROP = {"Packings & Jointings Gaskets Pvt. Ltd.", "Goodrich Gasket Private Limited"}


async def main():
    profile = await extractor.expand_product("Ring rolling")
    sups = [Supplier(name=n, capabilities=c) for n, c in SUPS]
    for run in range(3):
        removed = {sups[i].name for i in await extractor.audit_relevance(profile, sups)}
        bad = removed & ALWAYS_KEEP
        print(f"run {run + 1}: removed={sorted(removed)}")
        assert not bad, f"wrongly removed real ring rollers: {bad}"
        print("   gaskets removed:", SHOULD_DROP <= removed)


asyncio.run(main())
print("AUDIT OK")
