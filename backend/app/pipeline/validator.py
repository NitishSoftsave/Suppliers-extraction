"""Validation, anti-hallucination checks, compliance signals, dedupe, state filter, scoring."""
import re
from datetime import date
from urllib.parse import urlparse

from ..schemas import LLMSupplier, Supplier

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE_RE = re.compile(r"(?:\+?91[\s-]?)?0?[6-9]\d{4}[\s-]?\d{5}|0\d{2,4}[\s-]?\d{6,8}")
GSTIN_RE = re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b")
CERT_RE = re.compile(
    r"\b(ISO\s?9001|ISO\s?14001|ISO\s?45001|OHSAS\s?18001|IATF\s?16949|ISO/TS\s?16949|AS\s?9100|"
    r"ISO\s?3834|EN\s?15085|ISO\s?17025|NABL|PED\s?2014/68/EU|AD\s?2000|API\s?6A|API\s?Q1|NADCAP|"
    r"ZED\s+(?:Bronze|Silver|Gold))", re.I)
BAD_EMAIL_SUFFIX = (".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp")
PLACEHOLDER_EMAIL_DOMAINS = ("example.com", "domain.com", "email.com", "sentry.io", "wixpress.com")

# B2B directories / aggregators: a page here is NOT the supplier's own website.
DIRECTORY_DOMAINS = (
    "indiamart.com", "tradeindia.com", "exportersindia.com", "justdial.com", "sulekha.com",
    "rovanmart.com", "dial4trade.com", "tradeford.com", "go4worldbusiness.com", "alibaba.com",
    "made-in-china.com", "kompass.com", "zaubacorp.com", "thomasnet.com", "yellowpages",
    "indiacom.com", "industrybuying.com", "moglix.com", "infoisinfo", "tofler.in",
    "connect2india.com", "ofbusiness.com", "volza.com", "fundoodata.com", "asklaila.com",
    "grotal.com", "nearbuy", "manufacturers.network", "b2bmart", "tradekey.com", "clutch.co",
    "indian-traders.com", "google.", "scribd.com", "slideshare", "zoominfo.com", "dnb.com",
    "crunchbase.com", "sharescart.com", "revenuebase", "researchandmarkets", "marketresearch",
    "mordorintelligence", "grandviewresearch", "screener.in", "moneycontrol", "economictimes",
)
FREE_MAIL = ("gmail.com", "yahoo.com", "yahoo.co.in", "ymail.com", "hotmail.com", "outlook.com",
             "rediffmail.com", "live.com", "icloud.com", "gmail.co.in", "rediff.com")
GENERIC_NAME_WORDS = {
    "industries", "industry", "engineering", "engineers", "engg", "works", "pvt", "private", "ltd",
    "limited", "llp", "co", "company", "corp", "corporation", "enterprises", "india", "the", "and",
    "group", "inc", "manufacturing", "manufacturer", "manufacturers", "products", "solutions",
    "technologies", "tech", "international", "global", "services", "m/s", "ms", "metal", "metals",
    # industry words: too common to prove a domain belongs to a company
    "precision", "components", "component", "auto", "steel", "steels", "forge", "forging",
    "forgings", "casting", "castings", "fabricators", "fabrication", "machining", "automation",
    "systems", "tools", "parts", "machines", "machinery", "equipment", "equipments", "alloys",
    "plant", "unit", "works", "sheet", "die", "cast",
}
NON_SALES_EMAIL = re.compile(r"^(investor|investors|ir|cs|cosec|secretarial|hr|careers?|jobs|"
                             r"grievance|complaints?|privacy|legal|noreply|no-reply|webmaster)[.@_-]")
FOREIGN_MARKERS = (
    "usa", "united states", "u.s.a", "china", "uk", "united kingdom", "england", "germany",
    "saudi", "uae", "dubai", "riyadh", "jiangsu", "guangdong", "zhejiang", "shandong", "italy",
    "canada", "australia", "japan", "korea", "taiwan", "vietnam", "turkey", "illinois", "ohio",
    "texas", "california", "michigan", "carolina", "essen", "singapore", "malaysia", "bangladesh",
)
# Major industrial cities -> state, so web results without a stated state can still be placed.
CITY_STATE = {
    "chennai": "Tamil Nadu", "coimbatore": "Tamil Nadu", "hosur": "Tamil Nadu", "madurai": "Tamil Nadu",
    "trichy": "Tamil Nadu", "tiruchirappalli": "Tamil Nadu", "salem": "Tamil Nadu", "ambattur": "Tamil Nadu",
    "sriperumbudur": "Tamil Nadu", "tiruppur": "Tamil Nadu", "erode": "Tamil Nadu",
    "mumbai": "Maharashtra", "pune": "Maharashtra", "nashik": "Maharashtra", "aurangabad": "Maharashtra",
    "nagpur": "Maharashtra", "thane": "Maharashtra", "chakan": "Maharashtra", "bhosari": "Maharashtra",
    "pimpri": "Maharashtra", "chinchwad": "Maharashtra", "kolhapur": "Maharashtra", "navi mumbai": "Maharashtra",
    "vasai": "Maharashtra", "palghar": "Maharashtra", "satara": "Maharashtra", "sangli": "Maharashtra",
    "bengaluru": "Karnataka", "bangalore": "Karnataka", "mysuru": "Karnataka", "mysore": "Karnataka",
    "belagavi": "Karnataka", "belgaum": "Karnataka", "hubli": "Karnataka", "peenya": "Karnataka",
    "hyderabad": "Telangana", "secunderabad": "Telangana", "visakhapatnam": "Andhra Pradesh",
    "vijayawada": "Andhra Pradesh", "ahmedabad": "Gujarat", "rajkot": "Gujarat", "vadodara": "Gujarat",
    "surat": "Gujarat", "jamnagar": "Gujarat", "gondal": "Gujarat", "bhavnagar": "Gujarat", "vapi": "Gujarat",
    "faridabad": "Haryana", "gurugram": "Haryana", "gurgaon": "Haryana", "manesar": "Haryana",
    "sonipat": "Haryana", "panipat": "Haryana", "ambala": "Haryana", "bahadurgarh": "Haryana",
    "ludhiana": "Punjab", "jalandhar": "Punjab", "amritsar": "Punjab", "mohali": "Punjab", "batala": "Punjab",
    "noida": "Uttar Pradesh", "ghaziabad": "Uttar Pradesh", "kanpur": "Uttar Pradesh", "lucknow": "Uttar Pradesh",
    "agra": "Uttar Pradesh", "aligarh": "Uttar Pradesh", "greater noida": "Uttar Pradesh",
    "new delhi": "Delhi", "delhi": "Delhi", "jaipur": "Rajasthan", "bhiwadi": "Rajasthan",
    "kolkata": "West Bengal", "howrah": "West Bengal", "durgapur": "West Bengal",
    "jamshedpur": "Jharkhand", "ranchi": "Jharkhand", "raipur": "Chhattisgarh", "bhilai": "Chhattisgarh",
    "indore": "Madhya Pradesh", "pithampur": "Madhya Pradesh", "bhopal": "Madhya Pradesh",
    "kochi": "Kerala", "cochin": "Kerala", "bhubaneswar": "Odisha", "rourkela": "Odisha",
    "haridwar": "Uttarakhand", "rudrapur": "Uttarakhand", "dehradun": "Uttarakhand",
    "baddi": "Himachal Pradesh", "goa": "Goa", "chandigarh": "Chandigarh", "puducherry": "Puducherry",
}
STATE_ALIASES = {"u.p.": "Uttar Pradesh", "up": "Uttar Pradesh", "m.p.": "Madhya Pradesh",
                 "mp": "Madhya Pradesh", "tn": "Tamil Nadu", "t.n.": "Tamil Nadu",
                 "a.p.": "Andhra Pradesh", "ap": "Andhra Pradesh", "wb": "West Bengal",
                 "orissa": "Odisha", "new delhi": "Delhi", "ncr": "Delhi", "mh": "Maharashtra"}

INDIAN_STATES = [
    "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat",
    "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh",
    "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab",
    "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh",
    "Uttarakhand", "West Bengal", "Delhi", "Chandigarh", "Puducherry", "Jammu and Kashmir",
    "Ladakh",
]
GST_STATE_CODES = {
    "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh",
    "05": "Uttarakhand", "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh",
    "10": "Bihar", "11": "Sikkim", "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur",
    "15": "Mizoram", "16": "Tripura", "17": "Meghalaya", "18": "Assam", "19": "West Bengal",
    "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
    "24": "Gujarat", "27": "Maharashtra", "29": "Karnataka", "30": "Goa", "32": "Kerala",
    "33": "Tamil Nadu", "34": "Puducherry", "36": "Telangana", "37": "Andhra Pradesh",
    "38": "Ladakh",
}


def _digits(s: str) -> str:
    return re.sub(r"\D", "", s)


def is_directory(url: str | None) -> bool:
    return bool(url) and any(d in url.lower() for d in DIRECTORY_DOMAINS)


# ---------- contact extraction / verification ----------
def find_emails(text: str) -> list[str]:
    out = []
    for e in EMAIL_RE.findall(text):
        e = e.lower().strip(".")
        if e.endswith(BAD_EMAIL_SUFFIX) or e.split("@")[1] in PLACEHOLDER_EMAIL_DOMAINS:
            continue
        if NON_SALES_EMAIL.match(e):
            continue
        if e not in out:
            out.append(e)
    # prefer sales-type mailboxes
    return sorted(out, key=lambda e: 0 if re.match(r"(sales|enquir|inquir|info|marketing|contact|business)", e) else 1)


def find_phones(text: str) -> list[str]:
    out = []
    for m in PHONE_RE.findall(text):
        m = m.strip()
        if m not in out:
            out.append(m)
    return out


def site_phones(text: str) -> list[str]:
    """Phones on a company website: explicit tel: links first, then numbers in the text."""
    tel = [ln[7:].strip() for ln in text.splitlines() if ln.startswith("Phone: ")]
    tel = [t for t in tel if len(_digits(t)) >= 8]
    return list(dict.fromkeys(tel + find_phones(text)))


def find_gstins(text: str) -> list[str]:
    return [g for g in dict.fromkeys(GSTIN_RE.findall(text.upper())) if gstin_checksum_ok(g)]


def find_certifications(text: str) -> list[str]:
    out = []
    for m in CERT_RE.findall(text):
        norm = re.sub(r"\s+", " ", m.upper().replace("ISO9", "ISO 9").replace("IATF1", "IATF 1"))
        if norm not in out:
            out.append(norm)
    return out


def clean_phone(phone: str | None, source_text: str) -> str | None:
    """Keep the phone only if its digits really occur in the source text."""
    if not phone:
        return None
    d = _digits(phone)
    if len(d) < 8:
        return None
    return phone.strip() if d[-10:] in _digits(source_text) else None


def clean_email(email: str | None, source_text: str) -> str | None:
    if not email:
        return None
    email = email.strip().lower()
    if not EMAIL_RE.fullmatch(email) or email not in source_text.lower() or NON_SALES_EMAIL.match(email):
        return None
    return email


def clean_certifications(certs: list[str]) -> list[str]:
    """Drop bare/vague entries ('ISO', 'TS') and short forms already covered ('ISO 9001' when
    'ISO 9001:2015' is present)."""
    out: list[str] = []
    for c in certs:
        c = re.sub(r"\s+", " ", c.strip())
        if len(c) < 4 or (not re.search(r"\d", c) and c.upper() not in
                          {"NABL", "ASME", "PED", "NORSOK", "NADCAP", "ASME U STAMP"}
                          and not c.upper().startswith(("ASME", "ZED", "NADCAP", "IBR", "ABS"))):
            continue
        out.append(c)
    norm = lambda s: re.sub(r"[^A-Z0-9]", "", s.upper())  # noqa: E731
    keep = []
    for c in out:
        n = norm(c)
        if any(n != norm(o) and norm(o).startswith(n) for o in out):
            continue  # a more specific version exists
        if n not in (norm(k) for k in keep):
            keep.append(c)
    return keep


def normalize_city(city: str | None) -> str | None:
    """Keep a clean city name; recover a known city from an address fragment; else None."""
    if not city:
        return None
    low = city.lower()
    for c in CITY_STATE:
        if re.search(rf"\b{c}\b", low):
            return city.strip() if len(city) <= 25 else c.title()
    if len(city) > 25 or re.search(r"[\d:]", city) or city.strip().lower().startswith(("dist", "near", "plot")):
        return None
    return city.strip()


# ---------- GSTIN ----------
_B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"


def gstin_checksum_ok(g: str) -> bool:
    g = g.upper()
    if not GSTIN_RE.fullmatch(g):
        return False
    total = 0
    for i, ch in enumerate(g[:14]):
        prod = _B36.index(ch) * (2 if i % 2 else 1)
        total += prod // 36 + prod % 36
    return _B36[(36 - total % 36) % 36] == g[14]


def clean_gstin(gstin: str | None, source_text: str) -> str | None:
    if not gstin:
        return None
    g = re.sub(r"\s", "", gstin).upper()
    return g if gstin_checksum_ok(g) and g in source_text.upper().replace(" ", "") else None


def gstin_state(g: str | None) -> str | None:
    return GST_STATE_CODES.get(g[:2]) if g else None


# ---------- conversion ----------
def root_url(url: str | None) -> str | None:
    if not url:
        return None
    p = urlparse(url if "://" in url else "https://" + url)
    return f"{p.scheme}://{p.netloc}" if p.netloc else None


def _sld(url: str | None) -> str:
    """'https://www.abc-forge.co.in' -> 'abcforge'."""
    host = urlparse(url if url and "://" in url else f"https://{url}").netloc.lower().removeprefix("www.")
    label = host.split(".")[0] if host else ""
    return re.sub(r"[^a-z0-9]", "", label)


def _name_tokens(name: str) -> list[str]:
    name = re.sub(r"\(.*?\)", " ", name.lower())
    return [t for t in re.split(r"[^a-z0-9]+", name) if t]


def domain_matches_name(name: str, url: str | None) -> bool:
    """Does the website/email domain plausibly belong to this company name?"""
    sld = _sld(url)
    if len(sld) < 3:
        return False
    tokens = _name_tokens(name)
    if not tokens:
        return False
    sig = [t for t in tokens if t not in GENERIC_NAME_WORDS and len(t) >= 3]
    if any(t in sld for t in sig) or (len(sld) >= 4 and sld in "".join(tokens)):
        return True
    initials = "".join(t[0] for t in tokens if t not in {"the", "and", "pvt", "ltd", "m/s"})
    if len(initials) >= 2 and sld.startswith(initials):
        return True
    if len(tokens) >= 2 and (tokens[0][:3] + tokens[1][:3]) in sld:  # "Machine Tools" -> mactool
        return True
    paren = re.findall(r"\(([^)]+)\)", name.lower())  # "Aditya (AEPL)" -> aepl
    return any(re.sub(r"[^a-z0-9]", "", p) in sld for p in paren if len(p) >= 3)


def email_belongs(email: str | None, name: str, website: str | None) -> bool:
    if not email:
        return False
    dom = email.split("@")[1]
    if dom in FREE_MAIL:
        return True
    if website and _sld(website) == _sld(dom):
        return True
    return domain_matches_name(name, dom)


def normalize_state(st: str | None) -> str | None:
    if not st:
        return None
    low = st.strip().lower()
    if low in STATE_ALIASES:
        return STATE_ALIASES[low]
    compact = low.replace(" ", "")
    for s in INDIAN_STATES:
        if s.lower().replace(" ", "") in compact:  # also matches 'Tamilnadu'
            return s
    return None  # not an Indian state


def is_foreign(s: Supplier) -> bool:
    """True if there is positive evidence the supplier is outside India."""
    d = re.sub(r"[^\d+]", "", s.phone or "")
    if d.startswith("+") and not d.startswith("+91"):
        return True
    blob = " " + " ".join(filter(None, [s.address, s.city, s.state])).lower() + " "
    if " india" in blob or normalize_state(s.state):
        return False
    if any(re.search(rf"\b{c}\b", blob) for c in CITY_STATE):  # known Indian city wins
        return False
    return any(re.search(rf"\b{re.escape(m)}\b", blob) for m in FOREIGN_MARKERS)


def name_key(name: str) -> str:
    toks = [t for t in _name_tokens(name) if t not in GENERIC_NAME_WORDS]
    return "".join(toks) or re.sub(r"[^a-z0-9]", "", name.lower())


def same_name(a: str, b: str) -> bool:
    """'Bharat Forge Ltd.' == 'Bharat Forge'; 'Vinir' ~ 'Vinir Engineering Limited Unit 2 (...)'."""
    ka, kb = name_key(a), name_key(b)
    if ka == kb:
        return True
    short, long_ = sorted((ka, kb), key=len)
    return len(short) >= 5 and long_.startswith(short)


def to_supplier(s: LLMSupplier, source_url: str, source_text: str) -> Supplier:
    name = s.name.strip()
    website = root_url(s.website)
    if is_directory(website) or (website and not domain_matches_name(name, website)):
        website = None
    email = clean_email(s.email, source_text)
    if email and not email_belongs(email, name, website):
        email = None  # e.g. a different company's email on a listing page
    year = s.established_year
    if year and not (1900 <= year <= date.today().year):
        year = None
    return Supplier(
        name=name,
        email=email,
        phone=clean_phone(s.phone, source_text),
        city=s.city,
        state=s.state,
        address=s.address,
        website=website,
        source_url=source_url,
        source="web",
        business_type=s.business_type,
        capabilities=s.capabilities,
        gstin=clean_gstin(s.gstin, source_text),
        certifications=list(dict.fromkeys(
            c for c in s.certifications if c and c.lower() in source_text.lower())),
        established_year=year,
        sources=[source_url],
    )


# ---------- location ----------
def detect_state(supplier: Supplier) -> str | None:
    city = (supplier.city or "").lower().strip()
    if city in CITY_STATE:  # an unambiguous known city beats an LLM-stated state
        return CITY_STATE[city]
    if st := normalize_state(supplier.state):
        return st
    blob = " ".join(filter(None, [supplier.address, supplier.city])).lower()
    compact = blob.replace(" ", "")
    for st in INDIAN_STATES:
        if st.lower().replace(" ", "") in compact:
            return st
    for city, st in CITY_STATE.items():
        if re.search(rf"\b{city}\b", blob):
            return st
    return gstin_state(supplier.gstin)


def infer_state_from_text(text: str) -> str | None:
    """Most-mentioned Indian state on a company's own website (state names + known cities)."""
    low = text.lower()
    counts: dict[str, int] = {}
    for st in INDIAN_STATES:
        n = len(re.findall(rf"\b{re.escape(st.lower())}\b", low)) + low.count(st.lower().replace(" ", ""))
        if n:
            counts[st] = counts.get(st, 0) + n
    for city, st in CITY_STATE.items():
        n = len(re.findall(rf"\b{re.escape(city)}\b", low))
        if n:
            counts[st] = counts.get(st, 0) + n
    if not counts:
        return None
    best = max(counts, key=counts.get)
    # require a clear winner so multi-plant companies are not mislabelled
    others = sorted(counts.values(), reverse=True)
    return best if len(others) == 1 or others[0] >= 2 * others[1] else None


def detect_city(supplier: Supplier) -> str | None:
    """From 'No 5, X Rd, Ambattur, Chennai, Tamil Nadu 600058' take the part before the state."""
    if not supplier.address:
        return None
    parts = [p.strip() for p in supplier.address.split(",") if p.strip()]
    for i, part in enumerate(parts):
        if any(st.lower() in part.lower() for st in INDIAN_STATES) and i > 0:
            city = re.sub(r"\d", "", parts[i - 1]).strip(" -")
            return city or None
    return None


# Old / alternate city names, and industrial areas that belong to a city.
CITY_ALIASES = {"bangalore": "bengaluru", "mysore": "mysuru", "belgaum": "belagavi", "gurgaon": "gurugram",
                "cochin": "kochi", "trichy": "tiruchirappalli", "bombay": "mumbai", "calcutta": "kolkata",
                "madras": "chennai", "vizag": "visakhapatnam", "baroda": "vadodara", "poona": "pune",
                "hubballi": "hubli", "new delhi": "delhi"}
CITY_AREAS = {
    "pune": ["pimpri", "chinchwad", "chakan", "bhosari", "hinjewadi", "talegaon", "ranjangaon", "hadapsar"],
    "bengaluru": ["peenya", "bommasandra", "whitefield", "hoskote", "nelamangala", "jigani",
                  "electronic city", "attibele", "dobbaspet", "bidadi"],
    "chennai": ["ambattur", "guindy", "sriperumbudur", "oragadam", "maraimalai nagar", "thirumudivakkam",
                "gummidipoondi", "padi"],
    "mumbai": ["andheri", "bhandup", "kurla", "goregaon", "navi mumbai", "turbhe", "rabale"],
    "delhi": ["okhla", "naraina", "bawana", "narela", "mayapuri", "wazirpur"],
    "ahmedabad": ["vatva", "naroda", "odhav", "sanand", "changodar"],
    "rajkot": ["shapar", "aji gidc", "metoda"],
    "hyderabad": ["secunderabad", "balanagar", "jeedimetla", "patancheru", "cherlapally", "kukatpally"],
    "coimbatore": ["ganapathy", "peelamedu", "kurichi", "sidco"],
    "kolkata": ["howrah"],
}
for _c in ("mangaluru", "mangalore", "davangere", "tumakuru", "tumkur", "shivamogga", "ballari", "kalaburagi"):
    CITY_STATE.setdefault(_c, "Karnataka")
for _c in ("solapur", "ahmednagar", "jalgaon", "amravati", "ratnagiri", "raigad", "taloja", "bhiwandi"):
    CITY_STATE.setdefault(_c, "Maharashtra")
CITY_STATE.setdefault("mandi gobindgarh", "Punjab")


def canonical_city(name: str | None) -> str | None:
    """'Bangalore' -> 'bengaluru'; returns lower-case canonical name (unknown cities pass through)."""
    if not name or not name.strip():
        return None
    low = re.sub(r"\s+", " ", name.strip().lower())
    return CITY_ALIASES.get(low, low)


def _city_names(city: str) -> list[str]:
    """All spellings + industrial areas that count as being in `city` (canonical, lower-case)."""
    names = {city} | {k for k, v in CITY_ALIASES.items() if v == city} | set(CITY_AREAS.get(city, []))
    return sorted(names, key=len, reverse=True)


def city_state(city: str) -> str | None:
    c = canonical_city(city)
    if c in CITY_STATE:
        return CITY_STATE[c]
    alias = next((k for k, v in CITY_ALIASES.items() if v == c and k in CITY_STATE), None)
    if alias:
        return CITY_STATE[alias]
    return next((CITY_STATE.get(main) or city_state(main) for main, areas in CITY_AREAS.items()
                 if c in areas and main != c), None)


def _exact_state(token: str) -> str | None:
    low = token.strip().lower().rstrip(".")
    if low in STATE_ALIASES and len(low) > 2:  # skip 2-letter aliases ("up", "mp") in free text
        return STATE_ALIASES[low]
    compact = low.replace(" ", "")
    return next((s for s in INDIAN_STATES if s.lower().replace(" ", "") == compact), None)


def _known_city(token: str) -> str | None:
    c = canonical_city(token)
    if c and (c in CITY_STATE or c in CITY_AREAS or city_state(c)):
        return c
    return None


def parse_location(text: str) -> tuple[str, list[str], list[str]]:
    """'Steel metal sheets in Karnataka or Maharashtra' -> ('Steel metal sheets', [KA, MH], []).
    'Forgings in Pune, Chennai' -> ('Forgings', [], ['Pune', 'Chennai']).
    Only recognised Indian states / cities are taken; otherwise the text is returned unchanged."""
    for m in reversed(list(re.finditer(r"\s+(?:in|at|near|around|from|within)\s+", text, re.I))):
        head, tail = text[:m.start()].strip(), text[m.end():].strip(" .")
        tokens = [t.strip() for t in re.split(r",|/|&|;|\band\b|\bor\b", tail, flags=re.I) if t.strip()]
        states, cities = [], []
        for t in tokens:
            t = re.sub(r"^(?:the\s+)?(?:state of|city of)\s+", "", t, flags=re.I).strip()
            t = re.sub(r"\s+(?:state|city|region|area|district)$", "", t, flags=re.I).strip()
            if t.lower() in ("india", "all india", "pan india"):
                continue
            if st := _exact_state(t):
                states.append(st)
            elif c := _known_city(t):
                cities.append(c.title())
            else:
                break
        else:
            if head and (states or cities or tokens):
                return head, list(dict.fromkeys(states)), list(dict.fromkeys(cities))
    return text.strip(), [], []


class LocationFilter:
    """Which locations a buyer wants. States are OR-ed; a selected city inside a selected state
    narrows that state to the city (Maharashtra + Pune = Pune only); other cities are added."""

    def __init__(self, states: list[str] | None = None, cities: list[str] | None = None):
        self.states = list(dict.fromkeys(filter(None, (normalize_state(s) for s in states or []))))
        self.cities = list(dict.fromkeys(filter(None, (canonical_city(c) for c in cities or []))))
        self.city_states = {c: city_state(c) for c in self.cities}
        narrowed = {st for st in self.city_states.values() if st}
        self.whole_states = [s for s in self.states if s not in narrowed]

    @property
    def active(self) -> bool:
        return bool(self.states or self.cities)

    @property
    def places(self) -> list[str]:
        """Location phrases for search queries."""
        return [c.title() for c in self.cities] + self.whole_states

    @property
    def label(self) -> str | None:
        return " or ".join(self.places) or None

    def city_hit(self, s: Supplier, extra_text: str = "") -> str | None:
        blob = " ".join(filter(None, [s.city, s.address, extra_text])).lower()
        for c in self.cities:
            if any(re.search(rf"\b{re.escape(n)}\b", blob) for n in _city_names(c)):
                return c.title()
        return None

    def check(self, s: Supplier, final: bool = False) -> bool:
        """Keep the supplier? Unknown locations are kept while collecting, dropped in the final list."""
        if is_foreign(s):
            return False
        if not self.active:
            return True
        if self.city_hit(s):
            return True
        st = detect_state(s)
        if st and st in self.whole_states:
            return True
        if final:
            return False
        if st is None:
            return True  # can't tell yet; their website may reveal it
        # state known: could still be in a wanted city if its own city is unknown
        if st in self.city_states.values() or None in self.city_states.values():
            return not normalize_city(s.city)
        return False

    def known(self, s: Supplier) -> bool:
        return bool(self.city_hit(s) or (detect_state(s) in self.whole_states))


def matches_state(supplier: Supplier, wanted: str | None) -> bool:
    """Unknown location is kept (we can't prove a mismatch); known mismatch / abroad is dropped."""
    if is_foreign(supplier):
        return False
    if not wanted:
        return True
    found = detect_state(supplier)
    return found is None or found.lower() == wanted.lower()


# ---------- dedupe / merge ----------
def dedupe_key(s: Supplier) -> str:
    if s.website:
        return urlparse(s.website).netloc.removeprefix("www.")
    return re.sub(r"[^a-z0-9]", "", s.name.lower())


def phone_key(s: Supplier) -> str | None:
    d = _digits(s.phone or "")
    return d[-10:] if len(d) >= 10 else None


def merge(into: Supplier, other: Supplier) -> None:
    """Fill blanks of `into` from `other` and union list-type evidence."""
    for f in ("email", "phone", "city", "state", "address", "website", "gstin",
              "capabilities", "established_year", "rating", "reviews"):
        if not getattr(into, f) and getattr(other, f):
            setattr(into, f, getattr(other, f))
    if into.business_type == "unknown":
        into.business_type = other.business_type
    into.certifications = list(dict.fromkeys(into.certifications + other.certifications))
    into.sources = list(dict.fromkeys(into.sources + other.sources))


# ---------- scoring ----------
def score(s: Supplier, wanted_state: str | None = None) -> None:
    """Reliability score 0-100 + human-readable flags. Mutates s."""
    s.certifications = clean_certifications(s.certifications)
    pts, flags = 0, []
    if wanted_state and not s.state:
        flags.append("Location unverified")
    # capability to make & deliver the product carries the most weight
    pts += {"confirmed": 25, "likely": 12, "unverified": 0, "no": 0}[s.capability]
    flags.append({"confirmed": "Can manufacture: confirmed", "likely": "Can manufacture: likely",
                  "unverified": "Capability unverified", "no": "Does not make it"}[s.capability])
    if s.source == "ai_knowledge":
        flags.append("AI-suggested, verified on Google + own website")
    if s.contact_source == "own website":
        flags.append("Contacts from own website")
    if s.delivery:
        pts += 5
        flags.append("Delivery: " + s.delivery[:60])
    if s.custom_orders:
        pts += 3
        flags.append("Makes to drawing/spec")
    type_pts = {"manufacturer": 10, "job_work": 8, "unknown": 3, "trader": 0}
    pts += type_pts[s.business_type]
    flags.append({"manufacturer": "Manufacturer", "job_work": "Job-work / service",
                  "trader": "Trader / dealer", "unknown": "Type unverified"}[s.business_type])

    s.gst_valid = False
    if s.gstin and gstin_checksum_ok(s.gstin):
        gst_st = gstin_state(s.gstin)
        if s.state and gst_st and gst_st.lower() != s.state.lower():
            flags.append(f"GSTIN state ({gst_st}) differs from address")
            pts += 5
        else:
            s.gst_valid = True
            flags.append("GSTIN valid")
            pts += 12
    if s.certifications:
        pts += 10
        flags.append("Certified: " + ", ".join(s.certifications[:3]))
    pts += 8 if s.phone else 0
    pts += 8 if s.email else 0
    if s.website:
        pts += 5
    pts += 4 if (s.address or s.city) else 0
    if s.rating and s.reviews and s.rating >= 4.0 and s.reviews >= 10:
        pts += 5
        flags.append(f"Google {s.rating}★ ({s.reviews} reviews)")
    if len(s.sources) >= 2:
        pts += 5
        flags.append(f"Found on {len(s.sources)} sources")
    if s.established_year and s.established_year <= date.today().year - 5:
        pts += 5
        flags.append(f"Since {s.established_year}")
    s.score = min(pts, 100)
    s.flags = flags
