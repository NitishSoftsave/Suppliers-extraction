"""Smoke test for the key-free parts: validator + fetcher (httpx and Playwright)."""
import asyncio
import sys

import httpx

sys.path.insert(0, ".")
from app.pipeline import fetcher, validator  # noqa: E402
from app.pipeline.discovery import clean_name  # noqa: E402
from app.schemas import LLMSupplier, Supplier  # noqa: E402

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())


def _llm(**kw):
    base = dict(name="X", is_relevant=True, business_type="manufacturer", capabilities=None,
                email=None, phone=None, city=None, state=None, address=None, website=None,
                gstin=None, certifications=[], established_year=None)
    base.update(kw)
    return LLMSupplier(**base)


def test_validator():
    text = ("ABC Fab Pvt Ltd, Ambattur, Chennai, Tamil Nadu. Call +91 98400 12345 or mail "
            "sales@abcfab.in. GSTIN: 27AAPFU0939F1ZV. We are ISO 9001:2015 and IATF 16949 certified.")
    s = validator.to_supplier(_llm(name="ABC Fab", email="sales@abcfab.in", phone="+91 98400 12345",
                                   city="Chennai", state="Tamil Nadu", website="abcfab.in",
                                   gstin="27AAPFU0939F1ZV", certifications=["ISO 9001:2015", "AS9100"]),
                              "https://abcfab.in/contact", text)
    assert s.phone and s.email and s.website == "https://abcfab.in", s
    assert s.gstin == "27AAPFU0939F1ZV" and s.certifications == ["ISO 9001:2015"], s  # AS9100 not in text
    fake = validator.to_supplier(_llm(email="x@made.up", phone="9999999999", gstin="27AAPFU0939F1ZX"), "u", text)
    assert fake.phone is None and fake.email is None and fake.gstin is None, fake

    assert validator.gstin_checksum_ok("27AAPFU0939F1ZV")
    assert not validator.gstin_checksum_ok("27AAPFU0939F1ZA")
    assert validator.gstin_state("27AAPFU0939F1ZV") == "Maharashtra"
    assert validator.find_gstins(text) == ["27AAPFU0939F1ZV"]
    assert "ISO 9001" in validator.find_certifications(text) and "IATF 16949" in validator.find_certifications(text)

    # GSTIN says Maharashtra, address says Tamil Nadu -> not counted as valid
    validator.score(s)
    assert not s.gst_valid and any("differs" in f for f in s.flags), s.flags
    s.state = "Maharashtra"
    s.capability, s.delivery = "confirmed", "PAN India and exports to Europe"
    validator.score(s)
    assert s.gst_valid and s.score >= 80, (s.score, s.flags)
    assert "Can manufacture: confirmed" in s.flags
    s.capability = "unverified"
    validator.score(s)
    assert s.score <= 75 and "Capability unverified" in s.flags, (s.score, s.flags)

    assert validator.is_directory("https://www.indiamart.com/proddir/x.html")
    assert validator.to_supplier(_llm(website="https://www.indiamart.com/abc"), "u", "").website is None
    assert clean_name("SNEHA INDUSTRIES - VMC & CNC Machining, fabrication") == "SNEHA INDUSTRIES"
    assert clean_name("A-1 Forge") == "A-1 Forge"
    assert clean_name("Veer-O-Metals Private Limited") == "Veer-O-Metals Private Limited"
    assert clean_name("SAHYADRI INDUSTRIES- Sheet Metal Fabrication /Heavy") == "SAHYADRI INDUSTRIES"
    assert clean_name("Quality Engineering Co. | CNC Machining") == "Quality Engineering Co."
    assert validator.detect_state(Supplier(name="a", address="Kakkalur, Thiruvallur, Tamilnadu, Pin- 602003")) == "Tamil Nadu"
    assert not validator.matches_state(Supplier(name="a", address="Pune, Maharashtra"), "Tamil Nadu")
    assert validator.matches_state(Supplier(name="a"), "Tamil Nadu")

    # cases taken from the baseline run
    V = validator
    assert V.domain_matches_name("Machine Tools (India) Limited", "https://www.mactool.com")
    assert V.domain_matches_name("Aditya (AEPL)", "https://www.adityainc.com")
    assert V.domain_matches_name("Vinir Engineering", "https://vinirforge.org")
    assert V.domain_matches_name("RMS Precision Products", "https://www.rmsprecision.com")
    assert not V.domain_matches_name("K.V.S. INDUSTRIES", "https://www.scribd.com")
    assert not V.domain_matches_name("Bharat Forge Limited", "https://happyforgingsltd.com")
    assert not V.email_belongs("sales@revenuebase.ai", "Kalyani Technoforge Limited", None)
    assert V.email_belongs("shivshaktiforge75@gmail.com", "Shiv Shakti Forging", None)
    assert V.is_foreign(Supplier(name="a", phone="+966 11 265 2030"))
    assert V.is_foreign(Supplier(name="a", city="Greenville", state="South Carolina"))
    assert not V.is_foreign(Supplier(name="a", city="Pune", state="Jiangsu"))  # known Indian city wins
    assert V.detect_state(Supplier(name="a", city="Pune", state="Jiangsu")) == "Maharashtra"
    assert not V.is_foreign(Supplier(name="a", phone="+91 98400 12345"))
    assert V.detect_state(Supplier(name="a", city="Pune")) == "Maharashtra"
    assert V.detect_state(Supplier(name="a", city="Ghaziabad", state="U.P.")) == "Uttar Pradesh"
    assert V.name_key("Bharat Forge Ltd.") == V.name_key("Bharat Forge Limited") == V.name_key("Bharat Forge")
    # cases from the v3 run
    assert not V.domain_matches_name("Gemsons Precision Engineering Private Limited", "https://leweiprecision.com")
    assert not V.domain_matches_name("Raltech Precision Engineering", "https://leweiprecision.com")
    assert V.domain_matches_name("Ring Forging Pvt Ltd", "https://www.ringforging.com")
    assert V.domain_matches_name("Steel Fabrication India", "https://steelfabricationindia.com")
    assert V.domain_matches_name("Akron Ring Forge Pvt. Ltd.", "http://www.akronringforge.com")
    assert V.detect_state(Supplier(name="a", city="Ghaziabad", state="Maharashtra")) == "Uttar Pradesh"
    assert V.normalize_city("Near Gurudwara Babe Saheedan Behind Solar Power Plant Ludhiana Southern bye pass") == "Ludhiana"
    assert V.normalize_city("Dist:") is None and V.normalize_city("Pimpri-Chinchwad") == "Pimpri-Chinchwad"
    assert V.clean_certifications(["ISO 9001:2015", "ISO 9001", "ISO", "IATF", "IATF 16949", "NABL"]) == \
        ["ISO 9001:2015", "IATF 16949", "NABL"], V.clean_certifications(["ISO 9001:2015", "ISO 9001", "ISO", "IATF", "IATF 16949", "NABL"])
    assert V.find_emails("investors@artson.net sales@artson.net") == ["sales@artson.net"]
    assert V.infer_state_from_text("Works: Plot 12, GIDC Metoda, Rajkot, Gujarat 360021. Rajkot office") == "Gujarat"
    assert V.infer_state_from_text("Plants at Pune, Maharashtra and Chennai, Tamil Nadu") is None  # ambiguous
    print("validator ok")
    test_location()


def test_location():
    P = validator.parse_location
    assert P("Steel metal sheets in Karnataka or Maharashtra") == ("Steel metal sheets", ["Karnataka", "Maharashtra"], [])
    assert P("Forgings in Pune, Bangalore and Tamil Nadu") == ("Forgings", ["Tamil Nadu"], ["Pune", "Bengaluru"])
    assert P("Ring rolling near Chakan") == ("Ring rolling", [], ["Chakan"])
    assert P("Sheet metal parts in India") == ("Sheet metal parts", [], [])
    assert P("Parts made in house") == ("Parts made in house", [], [])  # not a place
    assert P("Machining in house in Coimbatore") == ("Machining in house", [], ["Coimbatore"])
    assert P("Steel in UP")[1] == []  # 2-letter aliases are not taken from free text

    L = validator.LocationFilter
    f = L(["Karnataka", "Maharashtra"], [])
    assert f.check(Supplier(name="a", city="Pune", state="Maharashtra"), final=True)
    assert f.check(Supplier(name="a", address="Peenya, Bengaluru, Karnataka"), final=True)
    assert not f.check(Supplier(name="a", city="Chennai"))
    assert f.check(Supplier(name="a")) and not f.check(Supplier(name="a"), final=True)  # unknown: keep, then drop
    f = L(["Maharashtra"], ["Pune"])  # city narrows its state
    assert f.places == ["Pune"]
    assert f.check(Supplier(name="a", city="Chakan", state="Maharashtra"), final=True)  # Pune industrial area
    assert f.check(Supplier(name="a", address="Plot 4, MIDC Bhosari, Maharashtra"), final=True)
    assert not f.check(Supplier(name="a", city="Mumbai", state="Maharashtra"))
    assert not f.check(Supplier(name="a", state="Maharashtra"), final=True)  # city unverified
    assert f.check(Supplier(name="a", state="Maharashtra"))  # ...but kept while collecting
    f = L(["Karnataka"], ["Bangalore", "Pune"])  # Bengaluru narrows Karnataka; Pune adds Maharashtra city
    assert f.places == ["Bengaluru", "Pune"] and f.label == "Bengaluru or Pune"
    assert not f.check(Supplier(name="a", city="Mysuru", state="Karnataka"))
    f = L([], ["Hosur"])
    assert f.check(Supplier(name="a", address="SIPCOT, Hosur, Tamil Nadu"), final=True)
    print("location ok")


async def test_fetch():
    async with httpx.AsyncClient() as c:
        text, _ = await fetcher.fetch_page(c, "https://example.com")
        print("httpx/example.com chars:", len(text))
        html = await fetcher._fetch_playwright("https://example.com")
        print("playwright html chars:", len(html or ""))
        assert html, "playwright failed"
    await fetcher.close_browser()


test_validator()
asyncio.run(test_fetch())
print("ALL OK")
