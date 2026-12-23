import html
import re

from selectolax.lexbor import LexborHTMLParser, LexborNode

_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")
_INLINE_WHITESPACE_RE = re.compile(r"[ \t\r\n]+")
_HTML_TAG_RE = re.compile(
    r"</?(?:p|br|div|ul|ol|li|strong|b|em|i|u|h[1-6]|span|a|section|article|table|thead|tbody|tr|td|th|blockquote|pre|code|hr|html|body|main|header|footer)\b[^>]*>",
    re.IGNORECASE,
)
_ENCODED_HTML_TAG_RE = re.compile(
    r"&(?:amp;)*lt;/?(?:p|br|div|ul|ol|li|strong|b|em|i|u|h[1-6]|span|a|section|article|table|thead|tbody|tr|td|th|blockquote|pre|code|hr)\b",
    re.IGNORECASE,
)
_LEADING_BULLET_RE = re.compile(r"^(?:[-*•·▪▸–—]\s+)")

_PARAGRAPH_TAGS = frozenset(
    {"p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "section", "article", "blockquote", "pre", "table"}
)
_LINE_BREAK_TAGS = frozenset({"div", "tr", "dt", "dd", "header", "footer"})
_SKIP_TAGS = frozenset({"script", "style", "noscript", "svg", "iframe", "template"})


def unescape_text(raw: str | None, *, max_passes: int = 3) -> str:
    """Iteratively decode HTML entities in a plain-text field and normalize spaces."""
    if not raw:
        return ""
    text = raw
    for _ in range(max_passes):
        decoded = html.unescape(text)
        if decoded == text:
            break
        text = decoded
    text = text.replace("\xa0", " ")
    text = _INLINE_WHITESPACE_RE.sub(" ", text)
    return text.strip()


def _normalize_multiline_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\xa0", " ")
    lines = [_MULTI_SPACE_RE.sub(" ", line).strip() for line in text.split("\n")]
    normalized = "\n".join(lines)
    normalized = _MULTI_NEWLINE_RE.sub("\n\n", normalized)
    return normalized.strip()


def _render_node(node: LexborNode, out: list[str]) -> None:
    tag = (node.tag or "").lower()
    if tag in _SKIP_TAGS or tag == "-comment":
        return
    if tag == "-text":
        content = node.text_content or ""
        if content:
            out.append(_INLINE_WHITESPACE_RE.sub(" ", content))
        return
    if tag == "br":
        out.append("\n")
        return
    if tag == "hr":
        out.append("\n\n")
        return
    if tag == "li":
        item_parts: list[str] = []
        for child in node.iter(include_text=True):
            _render_node(child, item_parts)
        item_text = _normalize_multiline_text("".join(item_parts))
        if item_text:
            item_text = _LEADING_BULLET_RE.sub("", item_text)
            out.append(f"\n- {item_text}")
        return
    if tag in {"td", "th"}:
        cell_parts: list[str] = []
        for child in node.iter(include_text=True):
            _render_node(child, cell_parts)
        cell_text = _normalize_multiline_text("".join(cell_parts))
        if cell_text:
            if out and not out[-1].endswith(("\n", " | ")):
                out.append(" | ")
            out.append(cell_text)
        return

    if tag in _PARAGRAPH_TAGS:
        out.append("\n\n")
    elif tag in _LINE_BREAK_TAGS:
        out.append("\n")

    for child in node.iter(include_text=True):
        _render_node(child, out)

    if tag in _PARAGRAPH_TAGS:
        out.append("\n\n")
    elif tag in _LINE_BREAK_TAGS:
        out.append("\n")


def html_to_text(raw_html: str | None) -> str:
    """Convert raw, entity-encoded, or double-encoded HTML into clean plain text."""
    if not raw_html:
        return ""

    # Iteratively unescape only while entity-encoded HTML tags are present
    # (e.g. LinkedIn JSON-LD / Greenhouse `&lt;p&gt;...&amp;amp;...&lt;/p&gt;`).
    # This avoids unescaping literal `<T>` generics inside already-decoded HTML.
    prepared = raw_html
    for _ in range(3):
        if not _ENCODED_HTML_TAG_RE.search(prepared):
            break
        decoded = html.unescape(prepared)
        if decoded == prepared:
            break
        prepared = decoded

    # Plain text without HTML tags: decode entities while preserving line breaks.
    if not _HTML_TAG_RE.search(prepared):
        plain = prepared
        for _ in range(3):
            decoded = html.unescape(plain)
            if decoded == plain:
                break
            plain = decoded
        return _normalize_multiline_text(plain)

    tree = LexborHTMLParser(prepared)
    for bad in tree.css("script, style, noscript, svg, iframe"):
        bad.decompose()

    root = tree.body or tree.root
    if root is None:
        return ""

    parts: list[str] = []
    _render_node(root, parts)
    text = "".join(parts)

    # Decode any residual double-encoded entities (e.g. `&amp;amp;` -> `&amp;` -> `&`)
    for _ in range(2):
        decoded = html.unescape(text)
        if decoded == text:
            break
        text = decoded

    return _normalize_multiline_text(text)
