"""Blank personal document properties in DOCX, XLSX and PPTX files.

Blanked: dc:creator and cp:lastModifiedBy (docProps/core.xml), Company and
Manager (docProps/app.xml). Content, comments and tracked changes are not
touched; the report notes when comments or tracked changes carry author names.
"""
from __future__ import annotations

import io
import re
import zipfile

FIELDS = {
    "docProps/core.xml": ("dc:creator", "cp:lastModifiedBy"),
    "docProps/app.xml": ("Company", "Manager"),
}
AUTHOR_PARTS = re.compile(r"(comments|people|commentsExtended|threadedComments).*\.xml$|^word/document\.xml$")


def _blank(xml: str, tag: str) -> tuple[str, bool]:
    pattern = re.compile(rf"(<{tag}(?:\s[^>]*)?>)([^<]+)(</{tag}>)")
    new, n = pattern.subn(r"\1\3", xml)
    return new, n > 0


def clean_office(data: bytes, fix: bool) -> tuple[bytes, list[str], list[str]]:
    """Return (data, private fields found, notes)."""
    try:
        src = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return data, [], ["not a valid Office file"]
    found: list[str] = []
    notes: list[str] = []
    buf = io.BytesIO()
    with src, zipfile.ZipFile(buf, "w") as dst:
        for info in src.infolist():
            content = src.read(info.filename)
            if info.filename in FIELDS:
                xml = content.decode("utf-8")
                for tag in FIELDS[info.filename]:
                    xml, hit = _blank(xml, tag)
                    if hit:
                        found.append(tag)
                content = xml.encode("utf-8")
            elif AUTHOR_PARTS.search(info.filename) and re.search(rb'(w:author|authorId|author)="[^"]+"', content):
                notes.append(f"{info.filename}: comments or tracked changes carry author names (not changed)")
            dst.writestr(info, content, compress_type=info.compress_type)
    return (buf.getvalue() if fix else data), found, notes
