import html
import re

from selectolax.lexbor import LexborHTMLParser

_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")


def html_to_text(raw_html: str | None) -> str:
    """Convert raw or HTML-entity-encoded markup into clean plain text."""
    if not raw_html:
        return ""

    # Greenhouse frequently returns entity-encoded HTML (&lt;p&gt;...&lt;/p&gt;)
    unescaped = html.unescape(raw_html)
    tree = LexborHTMLParser(unescaped)
    for node in tree.css("script, style, noscript"):
        node.decompose()

    text = tree.text(separator="\n", strip=True)
    text = _MULTI_SPACE_RE.sub(" ", text)
    text = _MULTI_NEWLINE_RE.sub("\n\n", text)
    return text.strip()
