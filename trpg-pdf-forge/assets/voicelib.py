"""Voice typography: give spoken lines, GM narration and letters their own face.

Deterministic and conservative, like formatlib: only obvious shapes are converted,
explicit `voice` in the page JSON always wins. Fonts are static WPS-safe faces
(KaiTi / FangSong with SimSun fallback) so the PDF never gains Type3 glyphs.
"""
from __future__ import annotations

import re

VOICES = ("speech", "gm", "letter")

QUOTE_PAIRS = (("「", "」"), ("“", "”"), ("\"", "\""))
SALUTATIONS = ("亲爱的", "敬爱的", "吾友", "致 ", "致：", "您好：", "见字如面")
CLOSINGS = ("此致", "敬礼", "敬上", "谨启", "顿首", "顺颂时祺")
GM_LEAD = re.compile(r"^(GM|主持人|旁白)[：:]")
LETTER_LABEL = re.compile(r"书信|信件|来信|函")


def _wrapped_speech(text: str) -> bool:
    body = text.strip()
    if "\n" in body or len(body) < 8:
        return False
    for left, right in QUOTE_PAIRS:
        if body.startswith(left) and body.endswith(right) and len(body) > len(left) + len(right):
            inner = body[len(left):-len(right)]
            # A quoted paragraph whose inside is itself fully quoted is not speech.
            if inner.startswith(left) and inner.endswith(right):
                continue
            return True
    return False


def _letter(text: str, label: str = "") -> bool:
    if LETTER_LABEL.search(label or ""):
        return True
    body = text.strip()
    if any(body.startswith(word) for word in SALUTATIONS):
        return True
    if "此致" in body and "敬礼" in body:
        return True
    return any(body.endswith(word) for word in ("敬上", "谨启", "顿首"))


def classify(block: dict) -> str | None:
    """The voice a block should carry, or None to leave the body face alone."""
    kind = block.get("type")
    if kind not in ("p", "quote", "read"):
        return None
    explicit = block.get("voice")
    if explicit in VOICES:
        return explicit
    text = str(block.get("text") or "")
    label = str(block.get("label") or "")
    if kind == "read":
        return "letter" if _letter(text, label) else "gm"
    if _letter(text, label):
        return "letter"
    if GM_LEAD.match(text.strip()):
        return "gm"
    if _wrapped_speech(text):
        return "speech"
    return None


def normalize(spec: dict) -> tuple[dict, int, dict]:
    """Apply voice tags in place; returns (spec, converted, per-voice counts)."""
    converted = 0
    counts = {voice: 0 for voice in VOICES}
    for key in ("top", "col1", "col2", "bottom"):
        for block in spec.get(key) or []:
            if not isinstance(block, dict):
                continue
            voice = classify(block)
            if not voice:
                continue
            counts[voice] += 1
            if block.get("voice") != voice:
                block["voice"] = voice
                converted += 1
    return spec, converted, counts


def audit(specs: list[dict]) -> dict:
    counts = {voice: 0 for voice in VOICES}
    pages = []
    for spec in specs:
        local = {voice: 0 for voice in VOICES}
        for key in ("top", "col1", "col2", "bottom"):
            for block in spec.get(key) or []:
                if isinstance(block, dict):
                    voice = classify(block)
                    if voice:
                        local[voice] += 1
        if sum(local.values()):
            pages.append({"file": spec.get("_file", "?"), **local})
        for voice in VOICES:
            counts[voice] += local[voice]
    return {"counts": counts, "pages": pages, "total": sum(counts.values())}
