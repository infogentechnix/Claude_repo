"""Private-metadata cleaning for JPEG and PNG files.

JPEG: private fields inside the APP1 "Exif" segment are blanked in place.
PNG: private fields inside eXIf are blanked; tEXt/zTXt/iTXt chunks keyed
"Author" or "Comment" are dropped.

Left untouched on purpose: XMP, C2PA content credentials (JPEG APP11, PNG
caBX) and every other chunk, so AI-disclosure labels stay intact.
"""
from __future__ import annotations

import struct
import zlib

from exif_clean import sanitize_exif

EXIF_HEADER = b"Exif\x00\x00"
XMP_HEADER = b"http://ns.adobe.com/xap/1.0/\x00"
PNG_SIG = b"\x89PNG\r\n\x1a\n"
PNG_PRIVATE_TEXT_KEYS = {b"Author", b"Comment"}
PNG_TEXT_CHUNKS = {b"tEXt", b"zTXt", b"iTXt"}


def clean_jpeg(data: bytes, fix: bool) -> tuple[bytes, list[str], list[str]]:
    """Return (data, private fields found, notes)."""
    if data[:2] != b"\xff\xd8":
        return data, [], ["not a JPEG"]
    out = bytearray(data)
    found: list[str] = []
    notes: list[str] = []
    pos = 2
    while pos + 4 <= len(data) and data[pos] == 0xFF:
        marker = data[pos + 1]
        if marker == 0xDA or marker == 0xD9:  # start of scan / end of image
            break
        if marker == 0x01 or 0xD0 <= marker <= 0xD7:
            pos += 2
            continue
        seg_len = struct.unpack(">H", data[pos + 2:pos + 4])[0]
        body = pos + 4
        payload = data[body:pos + 2 + seg_len]
        if marker == 0xE1 and payload.startswith(EXIF_HEADER):
            tiff = payload[len(EXIF_HEADER):]
            new_tiff, hits = sanitize_exif(tiff, fix)
            found += hits
            start = body + len(EXIF_HEADER)
            out[start:start + len(new_tiff)] = new_tiff
        elif marker == 0xE1 and payload.startswith(XMP_HEADER):
            notes.append("XMP kept (may hold creator or AI-disclosure data; not changed)")
        pos += 2 + seg_len
    return (bytes(out) if fix else data), found, notes


def _chunk(kind: bytes, body: bytes) -> bytes:
    crc = zlib.crc32(kind + body) & 0xFFFFFFFF
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", crc)


def clean_png(data: bytes, fix: bool) -> tuple[bytes, list[str], list[str]]:
    """Return (data, private fields found, notes)."""
    if not data.startswith(PNG_SIG):
        return data, [], ["not a PNG"]
    out = [PNG_SIG]
    found: list[str] = []
    notes: list[str] = []
    pos = len(PNG_SIG)
    while pos + 8 <= len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        raw = data[pos:pos + 12 + length]
        pos += 12 + length
        if kind == b"eXIf":
            new_body, hits = sanitize_exif(body, fix=True)
            found += hits
            out.append(_chunk(kind, new_body) if hits else raw)
        elif kind in PNG_TEXT_CHUNKS and body.split(b"\x00", 1)[0] in PNG_PRIVATE_TEXT_KEYS:
            key = body.split(b"\x00", 1)[0].decode("latin-1")
            found.append(f"{kind.decode()} {key}")
        else:
            if kind == b"iTXt" and body.startswith(b"XML:com.adobe.xmp"):
                notes.append("XMP kept (may hold creator or AI-disclosure data; not changed)")
            out.append(raw)
        if kind == b"IEND":
            break
    return (b"".join(out) if fix else data), found, notes
