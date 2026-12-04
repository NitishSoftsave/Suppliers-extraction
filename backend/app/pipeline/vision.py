"""Identify a manufacturing product or machine from a photo (vision LLM).

The result is only a proposal: a human must confirm (or edit) it before any supplier search runs.
"""
import base64
import binascii
import logging
import re

from ..config import settings
from ..schemas import ImageAnalysis
from .extractor import _get_client
from .usage import record_llm

log = logging.getLogger(__name__)

_MAGIC = {
    b"\xff\xd8\xff": "image/jpeg",
    b"\x89PNG\r\n\x1a\n": "image/png",
    b"GIF87a": "image/gif",
    b"GIF89a": "image/gif",
}


class ImageError(ValueError):
    pass


def decode_image(data: str) -> tuple[bytes, str]:
    """Accept a data URL or bare base64; return (bytes, mime). Raises ImageError if not a usable image."""
    m = re.match(r"^data:([\w/+.-]+);base64,(.*)$", data.strip(), re.S)
    b64 = m.group(2) if m else data.strip()
    try:
        raw = base64.b64decode(b64, validate=False)
    except (binascii.Error, ValueError) as e:
        raise ImageError("Image is not valid base64") from e
    if not raw:
        raise ImageError("Image is empty")
    if len(raw) > settings.max_image_mb * 1024 * 1024:
        raise ImageError(f"Image is larger than {settings.max_image_mb:g} MB")
    mime = next((t for sig, t in _MAGIC.items() if raw.startswith(sig)), None)
    if not mime and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        mime = "image/webp"
    if not mime:
        raise ImageError("Unsupported image type (use JPEG, PNG, WEBP or GIF)")
    return raw, mime


VISION_SYSTEM = """You are an industrial sourcing engineer looking at a photo sent by a buyer in
India who wants to find manufacturers/suppliers.
Decide what the photo shows:
- kind = "product": a manufactured industrial part, component or product (e.g. forged flange,
  sheet-metal enclosure, machined shaft, casting, fabricated structure, gear, fastener, ring).
- kind = "machinery": a manufacturing machine or equipment (e.g. forging press, CNC lathe,
  press brake, ring rolling mill, welding robot, furnace).
- kind = "not_manufacturing": anything else (people, food, animals, landscapes, documents,
  consumer scenes, screenshots), or the object cannot be made out.
Fields:
- item_name: precise industrial name of what is visible (not a brand unless clearly printed).
- search_product: the short term a buyer would type to find Indian MANUFACTURERS of it, in the
  trade's own words, e.g. "Forged flanges", "Sheet metal enclosures", "Hydraulic forging press".
  For machinery, it is the machine itself. For not_manufacturing, give your best guess anyway.
- manufacturing_process: how such an item is typically made (product) or what process the
  machine performs (machinery); null if unclear.
- material: only if visible or strongly implied, else null.
- description: one or two sentences of what is actually visible.
- alternatives: up to 4 other plausible identifications / search terms.
- confidence: high / medium / low. Use low when the photo is blurry, partial or ambiguous.
- reason: one sentence explaining the kind decision.
Describe only what you can see. Do not invent part numbers, brands, sizes or makers."""


async def analyze_image(raw: bytes, mime: str) -> ImageAnalysis:
    url = f"data:{mime};base64,{base64.b64encode(raw).decode()}"
    resp = await _get_client().chat.completions.parse(
        model=settings.openai_vision_model or settings.openai_model,
        messages=[
            {"role": "system", "content": VISION_SYSTEM},
            {"role": "user", "content": [
                {"type": "text", "text": "Identify this item for supplier sourcing."},
                {"type": "image_url", "image_url": {"url": url, "detail": "auto"}},
            ]},
        ],
        response_format=ImageAnalysis,
    )
    record_llm("image_identify", resp.usage)
    a = resp.choices[0].message.parsed
    a.item_name = a.item_name.strip()
    a.search_product = (a.search_product or a.item_name).strip()
    a.alternatives = [x.strip() for x in a.alternatives if x.strip() and x.strip().lower() != a.search_product.lower()][:4]
    return a
