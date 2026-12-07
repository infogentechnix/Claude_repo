"""Blank private EXIF fields in place, without changing the layout.

Works on a TIFF-structured EXIF block (the payload of a JPEG APP1 "Exif"
segment or a PNG eXIf chunk). Values are overwritten with zeros, so every
offset stays valid and orientation, colour and camera settings survive.

Blanked: the whole GPS directory, Artist, HostComputer, XPAuthor, XPComment,
UserComment, CameraOwnerName, BodySerialNumber, LensSerialNumber, MakerNote.
Nothing about AI provenance lives here; C2PA and XMP are separate blocks.
"""
from __future__ import annotations

import struct

TYPE_SIZES = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8}

IFD0_PRIVATE = {0x013B: "Artist", 0x013C: "HostComputer", 0x9C9C: "XPComment", 0x9C9D: "XPAuthor"}
EXIF_PRIVATE = {
    0x9286: "UserComment",
    0x927C: "MakerNote",
    0xA430: "CameraOwnerName",
    0xA431: "BodySerialNumber",
    0xA435: "LensSerialNumber",
}
EXIF_IFD_TAG = 0x8769
GPS_IFD_TAG = 0x8825
ENTRY_SIZE = 12


class _Tiff:
    def __init__(self, buf: bytearray):
        if buf[:2] == b"II":
            self.end = "<"
        elif buf[:2] == b"MM":
            self.end = ">"
        else:
            raise ValueError("not a TIFF/EXIF block")
        self.buf = buf

    def u16(self, off: int) -> int:
        return struct.unpack_from(self.end + "H", self.buf, off)[0]

    def u32(self, off: int) -> int:
        return struct.unpack_from(self.end + "I", self.buf, off)[0]

    def entries(self, ifd: int):
        """Yield (entry_offset, tag, type, count) for one IFD."""
        if ifd <= 0 or ifd + 2 > len(self.buf):
            return
        for k in range(self.u16(ifd)):
            e = ifd + 2 + k * ENTRY_SIZE
            if e + ENTRY_SIZE > len(self.buf):
                return
            yield e, self.u16(e), self.u16(e + 2), self.u32(e + 4)

    def value_span(self, e: int, typ: int, count: int) -> tuple[int, int]:
        size = TYPE_SIZES.get(typ, 1) * count
        start = e + 8 if size <= 4 else self.u32(e + 8)
        length = max(4, size)
        if start + length > len(self.buf):
            return start, 0
        return start, length

    def blank(self, start: int, length: int) -> bool:
        """Zero a span; return True if it held anything."""
        if length <= 0 or not any(self.buf[start:start + length]):
            return False
        self.buf[start:start + length] = bytes(length)
        return True


def _blank_tags(t: _Tiff, ifd: int, private: dict[int, str], found: list[str]) -> None:
    for e, tag, typ, count in t.entries(ifd):
        if tag in private and t.blank(*t.value_span(e, typ, count)):
            found.append(private[tag])


def _blank_gps(t: _Tiff, gps: int, found: list[str]) -> None:
    entries = list(t.entries(gps))
    if not entries:
        return
    for e, _tag, typ, count in entries:
        start, length = t.value_span(e, typ, count)
        if length and e + 8 != start:  # data stored outside the entry
            t.blank(start, length)
    end = gps + 2 + len(entries) * ENTRY_SIZE + 4
    t.buf[gps:end] = bytes(end - gps)  # zero entries, next-IFD 0: an empty IFD
    found.append("GPS location")


def sanitize_exif(block: bytes, fix: bool) -> tuple[bytes, list[str]]:
    """Return (block, private fields found). With fix=False the block is unchanged."""
    buf = bytearray(block)
    try:
        t = _Tiff(buf)
        ifd0 = t.u32(4)
        found: list[str] = []
        exif_ifd = gps_ifd = 0
        for e, tag, _typ, _count in t.entries(ifd0):
            if tag == EXIF_IFD_TAG:
                exif_ifd = t.u32(e + 8)
            elif tag == GPS_IFD_TAG:
                gps_ifd = t.u32(e + 8)
        _blank_tags(t, ifd0, IFD0_PRIVATE, found)
        _blank_tags(t, exif_ifd, EXIF_PRIVATE, found)
        _blank_gps(t, gps_ifd, found)
    except (ValueError, struct.error):
        return block, []
    return (bytes(buf) if fix else block), found
