#!/usr/bin/env python
"""Detect one content shape rendered two ways, and normalize it.

A definition entry ("Shield: ...") can be authored two ways in page JSON:

* heading + body — an ``h4`` (or a ``term`` block) followed by a paragraph;
* one paragraph — ``"Shield: ..."`` with the label inline.

Both are valid JSON, but a book that uses both looks like two different books:
one page has bold entry headings, the next crams the same labels into running
text. This module detects that mix and rewrites the inline shape into the
canonical ``term`` block.

Recognition is content-agnostic: it uses only block structure plus small
lexical guards (label length, whitespace, common prose particles, repetition),
never the glossary, so the rule applies to every project.
"""
from __future__ import annotations

import re
from collections import Counter

# "Label: body" with a short label at the start of a paragraph. A leading or
# trailing markdown bold marker is tolerated: "**Shield**: ...".
TERM_LEAD = re.compile(
    r"^\s*(?:\*\*)?(?P<name>[^\s：:，。；、！？!?「」『』（）()\[\]【】<>*]{1,12})(?:\*\*)?\s*[：:]\s*(?P<body>\S.*)$",
    re.S,
)

# A term-like label: 2–6 characters, no whitespace, no sentence/prose particles.
# "驾驶" / "顺手牵羊" / "GM" pass; "不妨这样想" / "关系还能带来资源" / "侦探在四个方面分配构建点" do not.
TERM_NAME = re.compile(r"^[0-9A-Za-z\u4e00-\u9fff·]{2,6}$")
PROSE_CHARS = frozenset("的了是们这那你我他她它不想能会要还把被在给与或就都又很更最个么着过吗呢吧啊")

# Common prose lead-ins that are not definition entries.
STOP_LABELS = frozenset({
    "注意", "注", "提示", "说明", "译注", "编者注", "警告", "例", "示例",
    "参见", "附", "备注", "补充", "小贴士",
})

BLOCK_KEYS = ("top", "col1", "col2", "bottom")

# Non-blocking layout hints: content that would read better as body text or
# full-width blocks. Thresholds are intentionally generous; they only warn.
HINT_LIMITS = {"rule": 5, "note": 6, "read": 8, "quote": 3, "pullquote": 2, "info": 5}
CALLOUT_TYPES = frozenset({"read", "rule", "note", "info"})
WIDE_TYPES = frozenset({"figure", "statblock", "sheet"})
COLUMN_KEYS = ("col1", "col2")


def _blocks(spec: dict):
    for key in BLOCK_KEYS:
        for index, block in enumerate(spec.get(key) or []):
            if isinstance(block, dict):
                yield key, index, block


def _label(block: dict) -> str:
    if block.get("type") == "h4":
        return str(block.get("text") or "").strip()
    if block.get("type") == "term":
        return str(block.get("name") or "").strip()
    return ""


def heading_labels(spec: dict) -> list[str]:
    """Labels a page already renders as headings (``h4`` or ``term``)."""
    return [label for _, _, block in _blocks(spec) if (label := _label(block))]


def term_like(name: str) -> bool:
    """Whether a label looks like a game term rather than a prose clause."""
    return bool(TERM_NAME.match(name)) and not (set(name) & PROSE_CHARS)


def _entry(key: str, index: int, block: dict) -> dict | None:
    """One ``p`` block shaped like ``"Label: body"``, or None."""
    if block.get("type") != "p":
        return None
    match = TERM_LEAD.match(str(block.get("text") or "").strip())
    if not match:
        return None
    name = match.group("name").strip()
    body = match.group("body").strip()
    if not name or not body or name in STOP_LABELS:
        return None
    return {"key": key, "index": index, "name": name, "body": body}


def inline_entries(spec: dict) -> list[dict]:
    """Every ``p`` block shaped like ``"Label: body"``, prose lead-ins excluded."""
    return [
        entry
        for key, index, block in _blocks(spec)
        if (entry := _entry(key, index, block))
    ]


def definition_entries(spec: dict) -> list[dict]:
    """Inline entries that form a definition list on this page.

    The page must carry at least two distinct term-like labels, and a label may
    appear only once: repeated labels ("Success: …" three times) are field
    captions in a sequence, not a definition list, and are left as prose.
    """
    entries = [entry for entry in inline_entries(spec) if term_like(entry["name"])]
    counts = Counter(entry["name"] for entry in entries)
    distinctive = [entry for entry in entries if counts[entry["name"]] == 1]
    return distinctive if len(distinctive) >= 2 else []


def classify(spec: dict) -> dict:
    """One page's entry shapes, with the source page numbers it covers."""
    return {
        "file": str(spec.get("_file") or ""),
        "src": [int(page) for page in (spec.get("src") or []) if isinstance(page, (int, float))],
        "headings": heading_labels(spec),
        "inline": definition_entries(spec),
    }


def _page_hints(spec: dict) -> list[dict]:
    """Warning-only hints for blocks that fight the page rhythm or column width."""
    file = str(spec.get("_file") or "")
    pages = [file] if file else []
    length_blocks = []
    narrow_blocks = []
    callouts = 0
    for key in BLOCK_KEYS:
        full_width = key in ("top", "bottom")
        chars_per_line = 40 if full_width else 18
        for block in spec.get(key) or []:
            if not isinstance(block, dict):
                continue
            kind = str(block.get("type") or "")
            if kind in CALLOUT_TYPES:
                callouts += 1
            if key in COLUMN_KEYS and (
                kind in WIDE_TYPES
                or (kind == "table" and (block.get("wide") or len(block.get("head") or []) >= 5))
            ):
                narrow_blocks.append({
                    "kind": kind,
                    "placement": key,
                    "columns": len(block.get("head") or []),
                })
            if kind in HINT_LIMITS:
                text = str(block.get("text") or "").strip()
                if not text:
                    continue
                lines = max(1, (len(text) + chars_per_line - 1) // chars_per_line)
                if lines > HINT_LIMITS[kind]:
                    length_blocks.append({
                        "kind": kind,
                        "placement": key,
                        "estimatedLines": lines,
                        "limit": HINT_LIMITS[kind],
                    })
    issues = []
    if length_blocks:
        issues.append({
            "level": "warning",
            "code": "callout-length",
            "pages": pages,
            "blocks": length_blocks,
            "message": "提示框内容过长",
        })
    if callouts > 3:
        issues.append({
            "level": "warning",
            "code": "callout-density",
            "pages": pages,
            "count": callouts,
            "message": "单页提示框过多",
        })
    if narrow_blocks:
        issues.append({
            "level": "warning",
            "code": "narrow-placement",
            "pages": pages,
            "blocks": narrow_blocks,
            "message": "跨栏块放在栏内",
        })
    return issues


def audit(specs: list[dict]) -> dict:
    """Book-wide shape audit: a plan for ``normalize()`` plus review issues.

    ``ok`` is False when any page mixes shapes, but the caller treats every
    issue as a warning: the build can rewrite the inline shape deterministically.
    """
    pages = [classify(spec) for spec in specs]
    heading_pages = [page for page in pages if page["headings"]]
    inline_pages = [page for page in pages if page["inline"]]
    heading_labels_all = sorted({label for page in pages for label in page["headings"]})
    style = "heading" if heading_pages else ("inline" if inline_pages else "none")

    issues = []
    if heading_pages and inline_pages:
        issues.append({
            "level": "warning",
            "code": "mixed-shapes",
            "pages": sorted({page["file"] for page in inline_pages if page["file"]}),
            "labels": sorted({entry["name"] for page in inline_pages for entry in page["inline"]}),
            "message": "同一本书里条目有标题式（h4/term）和段首式（名称：正文）两种形状",
        })

    drifted = sorted(
        {entry["name"] for page in pages for entry in page["inline"]}
        & set(heading_labels_all)
    )
    if drifted:
        issues.append({
            "level": "warning",
            "code": "label-drift",
            "pages": sorted({page["file"] for page in pages if any(entry["name"] in drifted for entry in page["inline"]) and page["file"]}),
            "labels": drifted,
            "message": "同一个标签既做过标题，又出现在段首",
        })

    for spec in specs:
        issues.extend(_page_hints(spec))

    return {
        "ok": not issues,
        "style": style,
        "headingLabels": heading_labels_all,
        "pages": [
            {
                "file": page["file"],
                "src": page["src"],
                "headings": len(page["headings"]),
                "inline": len(page["inline"]),
            }
            for page in pages
            if page["headings"] or page["inline"]
        ],
        "issues": issues,
    }


def normalize(spec: dict, plan: dict) -> tuple[dict, int]:
    """Rewrite a page's definition list to ``term`` blocks.

    Only a book that already uses heading entries anywhere is normalized, so a
    project that consistently writes every entry inline keeps its one shape.
    Pages whose "Label: body" paragraphs are ordinary prose are untouched.
    """
    if plan.get("style") != "heading":
        return spec, 0
    entries = definition_entries(spec)
    if not entries:
        return spec, 0
    lists = {key: list(spec.get(key) or []) for key in BLOCK_KEYS}
    for entry in entries:
        lists[entry["key"]][entry["index"]] = {
            "type": "term",
            "name": entry["name"],
            "text": entry["body"],
        }
    return {**spec, **lists}, len(entries)


def warning_text(issue: dict) -> str:
    """One-line, actionable message for CHECK warnings."""
    pages = "、".join(issue.get("pages") or []) or "全书"
    code = issue.get("code")
    if code == "callout-length":
        details = "、".join(
            f"{item.get('kind', '?')} 约 {item.get('estimatedLines', '?')} 行（建议 ≤{item.get('limit', '?')}）"
            for item in (issue.get("blocks") or [])[:4]
        )
        return (
            f"排版提示：第 {pages} 页 {details}；长内容改成正文，或把提示框拆成短句/移到跨栏。"
        )
    if code == "callout-density":
        return (
            f"排版提示：第 {pages} 页有 {issue.get('count', '?')} 个提示框（read/rule/note/info，建议 ≤3）；"
            "合并重复提示，或把次要内容改为正文/列表。"
        )
    if code == "narrow-placement":
        details = "、".join(
            f"{item.get('kind', '?')}（{item.get('placement', '?')}）"
            for item in (issue.get("blocks") or [])[:4]
        )
        return (
            f"排版提示：第 {pages} 页 {details} 放在栏内；宽表/图/数据块建议移到 top/bottom 跨栏。"
        )
    labels = "、".join((issue.get("labels") or [])[:6])
    labels = f"；{labels}" if labels else ""
    return (
        f"排版形状：{issue.get('message', '')}（{pages}{labels}）。"
        "build-book 会自动统一为 term；建议页 JSON 直接写 {\"type\": \"term\", \"name\": ..., \"text\": ...}"
    )
