"""Remove invisible and look-alike Unicode characters from text.

Only characters with no visible meaning are touched. Characters that real
writing needs are kept: ZWJ/ZWNJ and LRM/RLM next to non-ASCII text (Urdu,
Persian, Arabic, Indic scripts, emoji sequences), emoji tag sequences (flags
such as England's), a leading BOM in CSV files, NBSP and the ideographic space.
"""
from __future__ import annotations

from collections import Counter

# Always removed: no visible effect in normal prose.
ALWAYS_REMOVE = {
    0x200B: "zero-width space",
    0x2060: "word joiner",
    0xFEFF: "zero-width no-break space / BOM",
    0x00AD: "soft hyphen",
    0x180E: "mongolian vowel separator",
    0x202A: "bidi LRE", 0x202B: "bidi RLE", 0x202C: "bidi PDF",
    0x202D: "bidi LRO", 0x202E: "bidi RLO",
    0x2066: "bidi LRI", 0x2067: "bidi RLI", 0x2068: "bidi FSI", 0x2069: "bidi PDI",
}

# Removed only when not next to non-ASCII text, where scripts and emoji use them.
CONTEXTUAL = {
    0x200C: "zero-width non-joiner",
    0x200D: "zero-width joiner",
    0x200E: "left-to-right mark",
    0x200F: "right-to-left mark",
}

# Replaced with an ordinary space.
ODD_SPACES = {cp: "unusual space" for cp in (*range(0x2000, 0x200B), 0x202F, 0x205F)}

TAG_FIRST, TAG_LAST = 0xE0000, 0xE007F
BLACK_FLAG = 0x1F3F4  # emoji flag sequences: U+1F3F4 + tag letters + U+E007F


def _is_script_neighbour(ch: str | None) -> bool:
    return ch is not None and ord(ch) > 0x7F and not ch.isspace()


def _in_tag_sequence(text: str, i: int) -> bool:
    """True if the tag character at i belongs to an emoji flag sequence."""
    j = i
    while j > 0 and TAG_FIRST <= ord(text[j - 1]) <= TAG_LAST:
        j -= 1
    return j > 0 and ord(text[j - 1]) == BLACK_FLAG


def clean_text(text: str, keep_leading_bom: bool = False) -> tuple[str, Counter]:
    """Return (cleaned text, Counter of 'U+XXXX name' -> occurrences)."""
    out: list[str] = []
    found: Counter = Counter()
    n = len(text)
    for i, ch in enumerate(text):
        cp = ord(ch)
        label = f"U+{cp:04X} "
        if cp == 0xFEFF and i == 0 and keep_leading_bom:
            out.append(ch)
        elif cp in ALWAYS_REMOVE:
            found[label + ALWAYS_REMOVE[cp]] += 1
        elif cp in CONTEXTUAL:
            prev = text[i - 1] if i > 0 else None
            nxt = text[i + 1] if i + 1 < n else None
            if _is_script_neighbour(prev) or _is_script_neighbour(nxt):
                out.append(ch)
            else:
                found[label + CONTEXTUAL[cp]] += 1
        elif cp in ODD_SPACES:
            found[label + ODD_SPACES[cp]] += 1
            out.append(" ")
        elif TAG_FIRST <= cp <= TAG_LAST:
            if _in_tag_sequence(text, i):
                out.append(ch)
            else:
                found[f"U+{cp:05X} tag character"] += 1
        else:
            out.append(ch)
    return "".join(out), found
