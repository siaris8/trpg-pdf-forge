#!/usr/bin/env python
"""Build book/body.html (or one batch fragment) from work/pages/*.json.

The page JSON schema is documented in PAGE-SCHEMA.md.

Usage:
  build-book.py --all --out book/body.html --title "书名"
  build-book.py --batch b03 --out book/batches/b03.html
  build-book.py --all --check
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import sys
from pathlib import Path

import formatlib
import voicelib
from prooflib import proof_status
from termlib import audit_terms
from textlib import audit_specs
from titlelib import title_zh, validate as validate_title
from namelib import check_names

BLOCK_TYPES = {
    "p", "h2", "h3", "h4", "term", "read", "rule", "note", "info", "table", "figure",
    "statblock", "list", "quote", "pullquote", "card", "sheet", "display",
    "footnote",
}
try:
    _schema = json.loads((Path(__file__).with_name("page-schema.json")).read_text(encoding="utf-8"))
    if isinstance(_schema.get("blockTypes"), list):
        BLOCK_TYPES = set(_schema["blockTypes"])
except Exception:
    pass
PLACEHOLDER = re.compile(r"【|】|TODO|待补")


def esc(text) -> str:
    return html.escape(str(text), quote=True)


def inline(text) -> str:
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", str(text), flags=re.S)
    parts = re.split(r"(<b>|</b>|<br\s*/?>|<i>|</i>|<em>|</em>)", text)
    out = []
    keep = {"<b>", "</b>", "<br>", "<br/>", "<br />", "<i>", "</i>", "<em>", "</em>"}
    for part in parts:
        if part in keep:
            out.append("<br>" if part.startswith("<br") else part)
        else:
            out.append(esc(part))
    return "".join(out)


# Structural fields land in HTML attributes, so they are validated, not escaped
# into place: a page JSON must never be able to break out of an attribute.
CLASS_TOKEN = re.compile(r"^[a-z][a-z0-9-]*$")
WIDTH_VALUE = re.compile(r"^\d{1,3}(?:\.\d+)?%$")
HEIGHT_VALUE = re.compile(r"^\d{1,4}(?:\.\d+)?(?:mm|cm|pt|px|%)$")
SHEET_ID = re.compile(r"^[a-z0-9-]{1,64}$")
ALIGN_VALUES = {"", "num", "center", "left", "right"}
STYLE_PROPS = {
    "font-size", "font-family", "font-weight", "font-style", "color", "background",
    "background-color", "text-align", "margin", "padding", "width", "max-width",
    "letter-spacing", "line-height", "border", "border-radius", "display", "gap",
}
BAD_CSS = re.compile(r"url\(|expression\(|javascript:|@", re.I)
COUNT_CAP = 200


def class_tokens(value) -> list[str]:
    return [token for token in str(value or "").split() if CLASS_TOKEN.match(token)]


def class_attr(value) -> str:
    return " ".join(class_tokens(value))


def align_attr(value) -> str:
    return value if isinstance(value, str) and value in ALIGN_VALUES and value else ""


def style_declarations(value) -> list[tuple[str, str, bool]]:
    """(property, value, accepted) per declaration; rejected ones are reported."""
    rows = []
    for declaration in str(value or "").split(";"):
        if not declaration.strip():
            continue
        prop, sep, val = declaration.partition(":")
        prop, val = prop.strip().lower(), val.strip()
        ok = bool(sep) and prop in STYLE_PROPS and bool(val) and not BAD_CSS.search(val)
        rows.append((prop, val, ok))
    return rows


def safe_style(value) -> str:
    return ";".join(f"{prop}:{val}" for prop, val, ok in style_declarations(value) if ok)


def count_value(value, default=0, cap=COUNT_CAP) -> int:
    if isinstance(value, bool):
        return default
    if isinstance(value, int) and 0 <= value <= cap:
        return value
    return default


def image_problems(root: Path, src) -> list[str]:
    """A referenced image must be a project-relative existing file."""
    if not src:
        return ["缺少 src"]
    text = str(src)
    if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", text) or text.startswith("\\\\") or text.startswith("//"):
        return [f"图片路径不允许 scheme/UNC：{text}"]
    target = Path(text)
    if target.is_absolute():
        return [f"图片路径必须是项目相对路径：{text}"]
    resolved = (root / target).resolve()
    try:
        inside = os.path.commonpath([resolved, root.resolve()]) == str(root.resolve())
    except ValueError:
        inside = False
    if not inside:
        return [f"图片路径超出项目目录：{text}"]
    if not resolved.is_file():
        return [f"图片不存在：{text}"]
    return []


class Renderer:
    def __init__(self, root: Path, out_dir: Path, format_plan: dict | None = None):
        self.root = Path(root)
        self.out_dir = Path(out_dir)
        self.format_plan = format_plan or {"headingLabels": []}
        self.converted = 0
        self.voice_converted = 0
        self.voice_counts = {voice: 0 for voice in voicelib.VOICES}

    def term(self, name: str, body: str) -> str:
        return f'<h4 class="term">{inline(name)}</h4><p class="term-body">{inline(body)}</p>'

    def rel(self, src: str) -> str:
        if not src:
            return ""
        text = str(src)
        if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*:", text) or text.startswith("\\\\") or text.startswith("//"):
            return ""
        target = Path(text)
        if target.is_absolute():
            return ""
        resolved = (self.root / target).resolve()
        root = self.root.resolve()
        try:
            if os.path.commonpath([resolved, root]) != str(root):
                return ""
            return Path(os.path.relpath(resolved, self.out_dir)).as_posix()
        except ValueError:
            return ""

    def table(self, block: dict) -> str:
        cls = ["table"]
        if block.get("compact"):
            cls.append("compact")
        if block.get("wide"):
            cls.append("wide")
        if block.get("sheet"):
            cls.append("sheet")
        cls.extend(class_tokens(block.get("class")))
        widths = block.get("widths") or []
        if not isinstance(widths, list):
            widths = []
        aligns = block.get("align") or []
        if not isinstance(aligns, list):
            aligns = []
        out = [f'<table class="{" ".join(cls)}">']
        if block.get("caption"):
            out.append(f'<caption>{inline(block["caption"])}</caption>')
        if block.get("head"):
            ths = []
            for index, cell in enumerate(block["head"]):
                width = str(widths[index]) if index < len(widths) else ""
                style = f' style="width:{width}"' if WIDTH_VALUE.match(width) else ""
                align = aligns[index] if index < len(aligns) else ""
                cls_attr = f' class="{align_attr(align)}"' if align_attr(align) else ""
                ths.append(f'<th scope="col"{cls_attr}{style}>{inline(cell)}</th>')
            out.append("<thead><tr>" + "".join(ths) + "</tr></thead>")
        out.append("<tbody>")
        rows = block.get("rows") or []
        if not isinstance(rows, list):
            rows = []
        for row in rows:
            if not isinstance(row, list):
                continue
            tds = []
            for index, cell in enumerate(row):
                align = aligns[index] if index < len(aligns) else ""
                cls_attr = f' class="{align_attr(align)}"' if align_attr(align) else ""
                tds.append(f"<td{cls_attr}>{inline(cell)}</td>")
            out.append("<tr>" + "".join(tds) + "</tr>")
        out.append("</tbody></table>")
        return "".join(out)

    def figure(self, block: dict) -> str:
        src = self.rel(block.get("src", ""))
        height = str(block.get("height") or "")
        style = f' style="max-height:{height};width:100%;object-fit:cover"' if HEIGHT_VALUE.match(height) else ""
        cap = f'<figcaption>{inline(block["caption"])}</figcaption>' if block.get("caption") else ""
        return (
            f'<figure class="figure{" full-bleed" if block.get("fullBleed") else ""}">'
            f'<img src="{esc(src)}" alt="{esc(block.get("alt", ""))}"{style}>{cap}</figure>'
        )

    def sheet(self, block: dict) -> str:
        sheet_id = str(block.get("id", ""))
        sheet_id = sheet_id if SHEET_ID.match(sheet_id) else ""
        out = [f'<div class="character-sheet" id="{sheet_id}">']
        out.append('<div class="character-head">')
        if block.get("portrait"):
            out.append(
                '<figure class="portrait" style="flex:0 0 21mm;margin:0">'
                f'<img src="{esc(self.rel(block["portrait"]))}" alt="{esc(block.get("name", ""))}" '
                'style="display:block;width:21mm;height:21mm;object-fit:cover"></figure>'
            )
        out.append('<div style="flex:1 1 auto">')
        out.append('<div class="eyebrow">OPERATIVE PROFILE · 原型卡</div>')
        out.append(f'<h2 style="font-size:16pt;margin:0 0 1mm">{inline(block.get("name", ""))}</h2>')
        out.append(f'<div class="role">{inline(block.get("role", ""))}</div>')
        out.append("</div>")
        meta = block.get("meta") or []
        if meta:
            rows = []
            for key, value in meta:
                if value:
                    rows.append(f"<dt>{inline(key)}</dt><dd>{inline(value)}</dd>")
                else:
                    rows.append(f'<dt>{inline(key)}</dt><dd><span class="fill"></span></dd>')
            out.append('<dl class="character-meta">' + "".join(rows) + "</dl>")
        out.append("</div>")

        def section(item: dict) -> str:
            if item.get("blank"):
                body = "".join('<div class="blank-line"></div>' for _ in range(count_value(item["blank"])))
                return f'<h3>{inline(item["title"])}</h3>{body}'
            if item.get("table"):
                table = dict(item["table"])
                table.setdefault("sheet", True)
                table.setdefault("compact", True)
                return f'<h3>{inline(item["title"])}</h3>' + self.table(table)
            return ""

        left = "".join(section(item) for item in block.get("left") or [])
        right = "".join(section(item) for item in block.get("right") or [])
        if left or right:
            out.append('<div class="character-grid">')
            out.append(f'<div class="sheet-section">{left}</div>')
            out.append(f'<div class="sheet-section">{right}</div>')
            out.append("</div>")
        for item in block.get("bottom") or []:
            out.append(section(item))
        if block.get("track"):
            track = block["track"]
            impair1, impair2 = 25, 30
            if isinstance(track, dict):
                impair1 = count_value(track.get("impair1", 25), 25, 60) or 25
                impair2 = count_value(track.get("impair2", 30), 30, 60) or 30
            cells = []
            for number in range(1, 61):
                cls = ' class="th"' if number in (impair1, impair2) else ""
                cells.append(f"<span{cls}>{number}</span>")
            out.append(
                '<div class="track"><div class="track-head">'
                '<span class="label">创伤点 WOUND POINTS</span>'
                '<span class="track-note" style="font-family:var(--sans);font-size:6.4pt;color:var(--muted)">'
                f"削弱 –1 出现在 {impair1} 点 · 削弱 –2 出现在 {impair2} 点</span></div>"
                '<div class="track-grid">' + "".join(cells) + "</div></div>"
            )
        if block.get("marks"):
            boxes = '<span class="box"></span>' * count_value(block["marks"])
            out.append(
                '<div class="marks-row"><span class="label">死亡印记 MARKS OF DEATH</span>'
                + boxes + "</div>"
            )
        out.append("</div>")
        return "".join(out)

    def block(self, block: dict) -> str:
        kind = block.get("type")
        voice = block.get("voice") if block.get("voice") in voicelib.VOICES else ""
        voice_cls = f" voice-{voice}" if voice else ""
        if kind == "p":
            return f'<p class="{voice_cls.strip()}">{inline(block.get("text", ""))}</p>' if voice_cls else f'<p>{inline(block.get("text", ""))}</p>'
        if kind == "h2":
            return f'<h2{" class=\"sec\"" if block.get("sec") else ""}>{inline(block.get("text", ""))}</h2>'
        if kind == "h3":
            return f'<h3{" class=\"sec\"" if block.get("sec") else ""}>{inline(block.get("text", ""))}</h3>'
        if kind == "h4":
            return f'<h4>{inline(block.get("text", ""))}</h4>'
        if kind == "term":
            return self.term(block.get("name", ""), block.get("text", ""))
        if kind == "read":
            return (
                f'<aside class="read{voice_cls}"><span class="label">{inline(block.get("label", "READ · 朗读"))}</span>'
                f'<p>{inline(block.get("text", ""))}</p></aside>'
            )
        if kind == "rule":
            return (
                f'<div class="rule"><span class="label">{inline(block.get("label", "RULE · 规则"))}</span>'
                f'<p>{inline(block.get("text", ""))}</p></div>'
            )
        if kind == "note":
            return (
                f'<div class="note"><span class="label">{inline(block.get("label", "NOTE · 提示"))}</span>'
                f'<p>{inline(block.get("text", ""))}</p></div>'
            )
        if kind == "info":
            return f'<div class="info"><p>{inline(block.get("text", ""))}</p></div>'
        if kind == "table":
            return self.table(block)
        if kind == "figure":
            return self.figure(block)
        if kind == "statblock":
            stats = "".join(
                f"<div><span>{inline(a)}</span><span>{inline(b)}</span></div>"
                for a, b in block.get("stats", [])
            )
            text = f'<p>{inline(block["text"])}</p>' if block.get("text") else ""
            return (
                f'<div class="statblock"><div class="name">{inline(block.get("name", ""))}</div>'
                f'<div class="tagline">{inline(block.get("tagline", ""))}</div>'
                f'<div class="stats">{stats}</div>{text}</div>'
            )
        if kind == "list":
            items = "".join(f"<li>{inline(item)}</li>" for item in block.get("items", []))
            return f"<ul>{items}</ul>"
        if kind == "quote":
            return f'<p class="quote-line{voice_cls}">{inline(block.get("text", ""))}</p>'
        if kind == "pullquote":
            cite = f'<cite>{inline(block["cite"])}</cite>' if block.get("cite") else ""
            return f'<div class="pullquote">{inline(block.get("text", ""))}{cite}</div>'
        if kind == "card":
            fields = "".join(
                f"<dt>{inline(a)}</dt><dd>{inline(b)}</dd>" for a, b in block.get("fields", [])
            )
            role = f'<div class="role">{inline(block["role"])}</div>' if block.get("role") else ""
            return (
                f'<div class="card"><div class="card-label">{inline(block.get("label", ""))}</div>'
                f'<h3>{inline(block.get("title", ""))}</h3>{role}<dl>{fields}</dl></div>'
            )
        if kind == "sheet":
            return self.sheet(block)
        if kind == "display":
            return (
                f'<div class="display {class_attr(block.get("class"))}" style="{esc(safe_style(block.get("style")))}">'
                f'{inline(block.get("text", ""))}</div>'
            )
        if kind == "footnote":
            return f'<p class="footnote">{inline(block.get("text", ""))}</p>'
        raise ValueError(f"unknown block type: {kind}")

    def page(self, spec: dict) -> str:
        spec, converted = formatlib.normalize(spec, self.format_plan)
        self.converted += converted
        spec, voice_converted, voice_counts = voicelib.normalize(spec)
        self.voice_converted += voice_converted
        for voice, count in voice_counts.items():
            self.voice_counts[voice] += count
        opener = spec.get("opener")
        has_flow = bool(spec.get("top") or spec.get("col1") or spec.get("col2") or spec.get("bottom"))
        cls = "page" + (" dense" if spec.get("dense") else "")
        layout_attr = ' data-layout="sparse"' if opener and not has_flow else ""
        out = [f'<section class="{cls}"{layout_attr}>']
        if opener:
            out.append('<div class="opener compact">' if has_flow else '<div class="opener">')
            if opener.get("art"):
                out.append(
                    f'<figure class="op-art"><img src="{esc(self.rel(opener["art"]["src"]))}" '
                    f'alt="{esc(opener["art"].get("alt", ""))}"></figure>'
                )
            if opener.get("number"):
                out.append(f'<div class="op-num">{inline(opener["number"])}</div>')
            if opener.get("en"):
                out.append(f'<div class="op-en">{inline(opener["en"])}</div>')
            out.append(f'<h1>{inline(opener.get("title", spec.get("h1", "")))}</h1>')
            out.append('<div class="gold-line"></div>')
            if opener.get("lede"):
                out.append(f'<p class="op-lede">{inline(opener["lede"])}</p>')
            out.append("</div>")
        else:
            head = spec.get("eyebrow") or spec.get("h1") or spec.get("h2") or spec.get("dek")
            if head:
                out.append('<div class="page-head">')
                if spec.get("eyebrow"):
                    out.append(f'<div class="eyebrow">{inline(spec["eyebrow"])}</div>')
                if spec.get("h1"):
                    out.append(f'<h1>{inline(spec["h1"])}</h1>')
                elif spec.get("h2"):
                    out.append(f'<h2 class="pagename">{inline(spec["h2"])}</h2>')
                if spec.get("dek"):
                    out.append(f'<p class="dek">{inline(spec["dek"])}</p>')
                out.append("</div>")

        for block in spec.get("top") or []:
            out.append(self.block(block))

        col1 = spec.get("col1") or []
        col2 = spec.get("col2") or []
        if col1 or col2:
            out.append('<div class="columns">')
            if col1:
                out.append('<div class="col">' + "".join(self.block(item) for item in col1) + "</div>")
            if col2:
                out.append('<div class="col">' + "".join(self.block(item) for item in col2) + "</div>")
            out.append("</div>")

        for block in spec.get("bottom") or []:
            out.append(self.block(block))
        out.append("</section>")
        return "".join(out)


def load_specs(pages_dir: Path, toc_after: int = 2) -> list[dict]:
    specs = []
    for file in sorted(Path(pages_dir).glob("*.json")):
        if file.name.startswith("_"):
            continue
        try:
            spec = json.loads(file.read_text(encoding="utf-8-sig"))
        except Exception as error:  # noqa: BLE001
            raise ValueError(f"{file.name}: 不是有效 JSON（{error}）")
        if not isinstance(spec, dict):
            raise ValueError(f"{file.name}: 顶层必须是对象")
        spec["_file"] = file.name
        specs.append(spec)
    content = [spec for spec in specs if spec.get("kind") != "toc"]
    tocs = [spec for spec in specs if spec.get("kind") == "toc"]
    content.sort(key=lambda item: (min(item.get("src") or [10**9]), item["_file"]))
    tocs.sort(key=lambda item: item["_file"])
    # TOC pages have no source page; put them after the front matter (title/credits).
    insert_at = 0
    for index, spec in enumerate(content):
        if min(spec.get("src") or [10**9]) <= toc_after:
            insert_at = index + 1
    return content[:insert_at] + tocs + content[insert_at:]


def load_image_manifest(root: Path) -> list[dict]:
    path = root / "work" / "images" / "manifest.json"
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except Exception:  # noqa: BLE001
        return []
    return data.get("images") or []


def portrait_hints(root: Path, spec: dict) -> list[str]:
    """Warn when a character sheet's page has a source portrait but the block omits it."""
    blocks = list(spec.get("top") or []) + list(spec.get("col1") or []) + list(spec.get("col2") or []) + list(spec.get("bottom") or [])
    sheets = [block for block in blocks if isinstance(block, dict) and block.get("type") == "sheet"]
    if not sheets:
        return []
    missing = [block for block in sheets if not block.get("portrait")]
    if not missing:
        return []
    pages = set(spec.get("src") or [])
    candidates = []
    for image in load_image_manifest(root):
        if not set(image.get("pages") or []) & pages:
            continue
        if image.get("use") in ("skip", "unusable"):
            continue
        width, height = image.get("width") or 0, image.get("height") or 0
        if image.get("kind") == "small" and height > width:
            candidates.append(image)
    if not candidates:
        return []
    hints = []
    name = spec.get("_file", "?")
    for block in missing:
        title = block.get("name") or block.get("id") or "信息卡"
        extra = f"（本页候选 {len(candidates)} 张，见 manifest）" if len(candidates) > 1 else ""
        hints.append(
            f"{name}: 信息卡「{title}」没有 portrait；本页人像候选 {candidates[0]['file']}{extra}，源卡有人像时应写 portrait"
        )
    return hints


def validate_spec(spec: dict, root: Path | None = None) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    name = spec.get("_file", "?")
    src = spec.get("src")
    if spec.get("kind") == "toc":
        return errors, warnings
    if not isinstance(src, list) or not src:
        errors.append(f"{name}: 缺少 src 源页数组")

    def check_image(label: str, value) -> None:
        if root is None or not value:
            return
        for problem in image_problems(root, value):
            errors.append(f"{name}: {label} {problem}")

    def check_structure(block: dict, label: str) -> None:
        for token in str(block.get("class") or "").split():
            if not CLASS_TOKEN.match(token):
                errors.append(f"{name}: {label} class 含非法 token {token!r}")
        widths = block.get("widths")
        if widths is not None:
            if not isinstance(widths, list):
                errors.append(f"{name}: {label} widths 必须是数组")
            else:
                for width in widths:
                    if not isinstance(width, str) or not WIDTH_VALUE.match(width):
                        errors.append(f"{name}: {label} widths 含非法值 {width!r}（应如 30%）")
        aligns = block.get("align")
        if aligns is not None:
            if not isinstance(aligns, list):
                errors.append(f"{name}: {label} align 必须是数组")
            else:
                for align in aligns:
                    if not isinstance(align, str) or align not in ALIGN_VALUES:
                        errors.append(f"{name}: {label} align 含非法值 {align!r}")
        for prop, val, ok in style_declarations(block.get("style")):
            if not ok:
                errors.append(f"{name}: {label} style 含不允许的声明 {prop}:{val}")

    blocks = list(spec.get("top") or []) + list(spec.get("col1") or []) + list(spec.get("col2") or []) + list(spec.get("bottom") or [])
    for block in blocks:
        if not isinstance(block, dict):
            errors.append(f"{name}: block 不是对象")
            continue
        kind = block.get("type")
        if kind not in BLOCK_TYPES:
            errors.append(f"{name}: 未知 block 类型 {kind}")
        if kind == "table":
            head = block.get("head") or []
            rows = block.get("rows") or []
            if not isinstance(rows, list) or any(not isinstance(row, list) for row in rows):
                errors.append(f"{name}: 表格 rows 必须是二维数组")
            elif head and rows and any(len(row) != len(head) for row in rows):
                errors.append(f"{name}: 表格行列不一致")
            check_structure(block, "table")
        if kind == "figure":
            if not block.get("src"):
                errors.append(f"{name}: figure 缺少 src")
            check_image("figure", block.get("src"))
            height = block.get("height")
            if height is not None and (not isinstance(height, str) or not HEIGHT_VALUE.match(height)):
                errors.append(f"{name}: figure height 非法 {height!r}（应如 60mm）")
        if kind == "sheet":
            sheet_id = block.get("id")
            if sheet_id is not None and (not isinstance(sheet_id, str) or not SHEET_ID.match(sheet_id)):
                errors.append(f"{name}: sheet id 非法 {sheet_id!r}")
            check_image("sheet portrait", block.get("portrait"))
            for key in ("blank", "marks"):
                value = block.get(key)
                if value is not None and (isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= COUNT_CAP):
                    errors.append(f"{name}: sheet {key} 必须是 0–{COUNT_CAP} 的整数")
            track = block.get("track")
            if isinstance(track, dict):
                for key in ("impair1", "impair2"):
                    value = track.get(key)
                    if value is not None and (isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 60):
                        errors.append(f"{name}: sheet track.{key} 必须是 1–60 的整数")
            for item in list(block.get("left") or []) + list(block.get("right") or []) + list(block.get("bottom") or []):
                if isinstance(item, dict) and isinstance(item.get("table"), dict):
                    check_structure(item["table"], "sheet table")
        if kind == "display":
            check_structure(block, "display")
        if block.get("voice") is not None and block.get("voice") not in voicelib.VOICES:
            errors.append(f"{name}: voice 只能是 speech/gm/letter，收到 {block.get('voice')!r}")
    opener = spec.get("opener") or {}
    if isinstance(opener, dict) and isinstance(opener.get("art"), dict):
        check_image("opener art", opener["art"].get("src"))
    text = json.dumps(spec, ensure_ascii=False)
    if PLACEHOLDER.search(text):
        errors.append(f"{name}: 还有【】/TODO/待补 占位符")
    for page in src or []:
        if not isinstance(page, int) or page <= 0:
            errors.append(f"{name}: src 含非法页号 {page}")
    return errors, warnings


def build(specs: list[dict], renderer: Renderer, title: str, root: Path, include_toc: bool) -> str:
    toc_specs = [spec for spec in specs if spec.get("kind") == "toc"]
    content = [spec for spec in specs if spec.get("kind") != "toc"]
    toc_pages = len(toc_specs)

    headings = []
    page_no = toc_pages + 1
    for spec in content:
        heading = spec.get("h1")
        if not heading and spec.get("opener"):
            heading = spec["opener"].get("title")
        if heading and not spec.get("noToc"):
            headings.append({"title": heading, "page": page_no + 1})
        page_no += 1

    toc_html = []
    if include_toc and toc_specs:
        per_page = int(toc_specs[0].get("perPage", 68))
        chunks = [headings[index:index + per_page] for index in range(0, len(headings), per_page)]
        while len(chunks) < toc_pages:
            chunks.append([])
        for index, chunk in enumerate(chunks[:toc_pages]):
            rows = "".join(
                f'<div class="toc-row"><span class="part"></span>'
                f'<span class="title">{inline(item["title"])}</span>'
                f'<span class="page-number">{item["page"]}</span></div>'
                for item in chunk
            )
            toc_html.append(
                '<section class="page">'
                + (
                    '<div class="page-head"><div class="eyebrow">CONTENTS · 目录</div><h1>目录</h1></div>'
                    if index == 0
                    else '<div class="page-head"><div class="eyebrow">CONTENTS · 目录（续）</div><h1>目录（续）</h1></div>'
                )
                + f'<div class="toc-list">{rows}</div></section>'
            )

    body = []
    toc_iter = iter(toc_html)
    for spec in specs:
        if spec.get("kind") == "toc":
            body.append(next(toc_iter, '<section class="page"></section>'))
        else:
            body.append(renderer.page(spec))

    try:
        theme_rel = os.path.relpath(root / ".trpg" / "theme.css", renderer.out_dir).replace(os.sep, "/")
    except ValueError:
        theme_rel = (root / ".trpg" / "theme.css").as_posix()
    book_css = ""
    css_file = root / "book" / "book.css"
    if css_file.exists():
        book_css = css_file.read_text(encoding="utf-8")

    return f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>{esc(title)}</title>
<link rel="stylesheet" href="{esc(theme_rel)}">
<style>
{book_css}
</style>
</head>
<body>
{chr(10).join(body)}
</body>
</html>
"""


def main() -> int:
    parser = argparse.ArgumentParser(description="从页 JSON 构建 book/body.html 或单批 fragment")
    parser.add_argument("--root", type=Path, default=Path("."))
    parser.add_argument("--pages", type=Path, default=Path("work/pages"))
    parser.add_argument("--toc-after", type=int, default=2, help="TOC 插在源页 <= N 的前置页之后")
    parser.add_argument("--plan", type=Path, default=Path("work/batches.json"))
    parser.add_argument("--batch", default=None)
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--out", type=Path, default=None)
    parser.add_argument("--title", default=None)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--source-map", type=Path, default=Path("work/source-map.json"))
    parser.add_argument("--glossary", type=Path, default=Path("glossary/glossary.csv"))
    args = parser.parse_args()

    root = args.root.resolve()
    args.title = (args.title or title_zh(root, "TRPG")).strip() or "TRPG"
    pages_dir = (root / args.pages).resolve()
    specs = load_specs(pages_dir, args.toc_after)
    if not specs:
        print(f"找不到页 JSON：{pages_dir}", file=sys.stderr)
        return 2

    # Book-wide, so a batch fragment and the full book normalize the same way.
    format_plan = formatlib.audit(specs)

    errors: list[str] = []
    warnings: list[str] = []
    project_meta = json.loads((root / "project.json").read_text(encoding="utf-8-sig")) if (root / "project.json").exists() else {}
    if args.all and project_meta.get("titlePolicy") == "strict":
        title_result = validate_title(root, require_verified=True, check_artifacts=False)
        if not title_result["ok"]:
            errors.extend(f"书名门禁：{item}" for item in title_result["errors"])
        names = check_names(root)
        if not names["ok"]:
            errors.extend(f"名称门禁：{item}" for item in names["errors"])
    for spec in specs:
        spec_errors, spec_warnings = validate_spec(spec, root)
        errors.extend(spec_errors)
        warnings.extend(spec_warnings)
        warnings.extend(portrait_hints(root, spec))

    if args.batch:
        plan = json.loads((root / args.plan).read_text(encoding="utf-8"))
        batch = next((item for item in plan.get("batches", []) if item["id"] == args.batch), None)
        if not batch:
            print(f"找不到批次：{args.batch}", file=sys.stderr)
            return 2
        start, end = batch["pages"]
        specs = [
            spec for spec in specs
            if any(start <= page <= end for page in (spec.get("src") or []))
        ]
        if not specs:
            print(f"批次 {args.batch} 还没有页 JSON", file=sys.stderr)
            return 2

    plan_path = root / args.plan
    if plan_path.exists() and (root / "work" / "progress.json").exists():
        plan = json.loads(plan_path.read_text(encoding="utf-8"))
        targets = [item for item in plan.get("batches", []) if args.batch in (None, item["id"])]
        for target in targets:
            proof = proof_status(root, target)
            if not proof["ok"]:
                errors.extend(f"批次 {target['id']} 校对未通过：{item}" for item in proof["errors"])

    source_map_path = (root / args.source_map) if args.source_map else None
    if source_map_path and source_map_path.exists():
        try:
            source_map = json.loads(source_map_path.read_text(encoding="utf-8-sig"))
        except Exception:
            source_map = {}
        project_meta = json.loads((root / "project.json").read_text(encoding="utf-8-sig")) if (root / "project.json").exists() else {}
        audit = audit_specs(root, specs, source_map, source_lang=project_meta.get("sourceLang") or "en")
        errors.extend(audit["errors"])
        warnings.extend(audit["warnings"])
        glossary_path = (root / args.glossary) if args.glossary else None
        if glossary_path and glossary_path.exists():
            term_audit = audit_terms(root, specs, glossary_path, source_map)
            errors.extend(term_audit["errors"])
            warnings.extend(term_audit["warnings"])

    if errors:
        for error in errors[:12]:
            print(f"ERROR {error}", file=sys.stderr)
        if len(errors) > 12:
            print(f"ERROR …另有 {len(errors) - 12} 个错误，见上方同类消息", file=sys.stderr)
        print(f"校验失败：{len(errors)} 个错误", file=sys.stderr)
        print("提示：错误指向页 JSON/产物，按消息与 PAGE-SCHEMA.md 修；插件脚本为黑盒，不要读源码。", file=sys.stderr)
        return 1
    if args.check:
        for warning in warnings:
            print(f"WARN {warning}", file=sys.stderr)
        for issue in format_plan["issues"]:
            print(f"WARN {formatlib.warning_text(issue)}", file=sys.stderr)
        print(f"OK：{len(specs)} 页，{len(warnings)} 个警告，{len(format_plan['issues'])} 个排版形状提示")
        return 0

    out = args.out or (root / "book" / "batches" / f"{args.batch}.html" if args.batch else root / "book" / "body.html")
    out = out if out.is_absolute() else root / out
    out.parent.mkdir(parents=True, exist_ok=True)
    renderer = Renderer(root, out.parent, format_plan)
    html_text = build(specs, renderer, args.title, root, include_toc=not args.batch)
    out.write_text(html_text, encoding="utf-8")
    print(f"OK：{len(specs)} 页 → {out}")
    if renderer.converted:
        print(f"排版形状：统一 {renderer.converted} 处段首条目为 term（标题 + 正文）")
    if renderer.voice_converted:
        detail = " / ".join(f"{voice} {renderer.voice_counts[voice]}" for voice in voicelib.VOICES if renderer.voice_counts[voice])
        print(f"语音字体：标注 {renderer.voice_converted} 处（{detail}；楷体/仿宋，静态字体不产生 Type3）")
    for issue in format_plan["issues"]:
        print(f"WARN {formatlib.warning_text(issue)}", file=sys.stderr)
    if warnings:
        for warning in warnings[:10]:
            print(f"WARN {warning}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    raise SystemExit(main())
