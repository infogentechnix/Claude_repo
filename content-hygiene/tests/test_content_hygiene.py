"""Tests for content-hygiene. Fixtures are synthetic and built in memory."""
from __future__ import annotations

import io
import struct
import sys
import zipfile
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import clean
from exif_clean import sanitize_exif
from media_clean import clean_jpeg, clean_png
from office_clean import clean_office
from text_clean import clean_text

# ---------- builders ----------

def build_exif() -> bytes:
    """Little-endian TIFF: IFD0 = Orientation(6), Artist, GPS pointer; GPS IFD = LatRef, Lat."""
    ifd0_off = 8
    ifd0_entries = 3
    ifd0_size = 2 + ifd0_entries * 12 + 4
    artist_off = ifd0_off + ifd0_size
    artist = b"Jane Doe\x00\x00\x00\x00"  # 12 bytes
    gps_off = artist_off + len(artist)
    gps_size = 2 + 2 * 12 + 4
    lat_off = gps_off + gps_size
    lat = struct.pack("<6I", 31, 1, 30, 1, 0, 1)

    b = bytearray(b"II*\x00" + struct.pack("<I", ifd0_off))
    b += struct.pack("<H", ifd0_entries)
    b += struct.pack("<HHIHH", 0x0112, 3, 1, 6, 0)          # Orientation = 6
    b += struct.pack("<HHII", 0x013B, 2, len(artist), artist_off)  # Artist
    b += struct.pack("<HHII", 0x8825, 4, 1, gps_off)          # GPS IFD pointer
    b += struct.pack("<I", 0)
    b += artist
    b += struct.pack("<H", 2)
    b += struct.pack("<HHI", 0x0001, 2, 2) + b"N\x00\x00\x00"  # GPSLatitudeRef inline
    b += struct.pack("<HHII", 0x0002, 5, 3, lat_off)           # GPSLatitude
    b += struct.pack("<I", 0)
    b += lat
    return bytes(b)


def build_jpeg(exif: bytes, extra_segments: bytes = b"") -> bytes:
    payload = b"Exif\x00\x00" + exif
    app1 = b"\xff\xe1" + struct.pack(">H", len(payload) + 2) + payload
    return b"\xff\xd8" + app1 + extra_segments + b"\xff\xda\x00\x02SCANDATA\xff\xd9"


def segment(marker: int, payload: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(payload) + 2) + payload


def png_chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)


def build_png(*chunks: bytes) -> bytes:
    ihdr = png_chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 0, 0, 0, 0))
    idat = png_chunk(b"IDAT", zlib.compress(b"\x00\x00"))
    return b"\x89PNG\r\n\x1a\n" + ihdr + b"".join(chunks) + idat + png_chunk(b"IEND", b"")


def parse_png(data: bytes) -> list[tuple[bytes, bytes]]:
    out, pos = [], 8
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + length]
        crc = struct.unpack(">I", data[pos + 8 + length:pos + 12 + length])[0]
        assert crc == zlib.crc32(kind + body) & 0xFFFFFFFF, f"bad CRC in {kind!r}"
        out.append((kind, body))
        pos += 12 + length
    return out


def build_docx(core_creator: str = "Jane Doe", comment_author: str | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr(
            "docProps/core.xml",
            '<cp:coreProperties xmlns:dc="d" xmlns:cp="c"><dc:title>Plan</dc:title>'
            f"<dc:creator>{core_creator}</dc:creator><cp:lastModifiedBy>J. Doe</cp:lastModifiedBy>"
            "</cp:coreProperties>",
        )
        z.writestr("docProps/app.xml", "<Properties><Company>Acme Ltd</Company><Pages>1</Pages></Properties>")
        z.writestr("word/document.xml", "<w:document>Hello</w:document>")
        if comment_author:
            z.writestr("word/comments.xml", f'<w:comments><w:comment w:author="{comment_author}"/></w:comments>')
    return buf.getvalue()


# ---------- text ----------

def test_removes_zero_width_and_bidi_controls():
    cleaned, found = clean_text("he\u200bllo\u202e world\u2060")
    assert cleaned == "hello world"
    assert sum(found.values()) == 3


def test_normalises_unusual_spaces_but_keeps_nbsp():
    cleaned, found = clean_text("a\u2009b\u202fc\u00a0d")
    assert cleaned == "a b c\u00a0d"
    assert sum(found.values()) == 2


def test_keeps_zwnj_in_persian_and_urdu_words():
    word = "\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645"  # Persian: mi-khaham
    cleaned, found = clean_text(word)
    assert cleaned == word
    assert not found


def test_keeps_zwj_in_emoji_sequence():
    family = "\U0001F468\u200d\U0001F469\u200d\U0001F467"
    cleaned, found = clean_text(family)
    assert cleaned == family
    assert not found


def test_removes_zwj_between_ascii_letters():
    cleaned, found = clean_text("ab\u200dcd")
    assert cleaned == "abcd"
    assert found


def test_keeps_emoji_flag_tag_sequence_but_drops_stray_tags():
    england = "\U0001F3F4\U000E0067\U000E0062\U000E0065\U000E006E\U000E0067\U000E007F"
    cleaned, found = clean_text(england + " ok\U000E0041")
    assert cleaned == england + " ok"
    assert sum(found.values()) == 1


def test_bom_kept_only_when_requested():
    assert clean_text("\ufeffa,b", keep_leading_bom=True)[0] == "\ufeffa,b"
    assert clean_text("\ufeffa,b")[0] == "a,b"


def test_clean_text_is_idempotent():
    once, _ = clean_text("x\u200b\u2003y\u202d")
    twice, found = clean_text(once)
    assert once == twice and not found


# ---------- EXIF / JPEG ----------

def test_exif_blanks_gps_and_artist_keeps_orientation():
    exif = build_exif()
    new, found = sanitize_exif(exif, fix=True)
    assert set(found) == {"Artist", "GPS location"}
    assert len(new) == len(exif)
    assert b"Jane Doe" not in new
    assert struct.pack("<6I", 31, 1, 30, 1, 0, 1) not in new
    # Orientation entry (tag 0x0112, value 6) untouched
    assert struct.pack("<HHIHH", 0x0112, 3, 1, 6, 0) in new


def test_exif_check_mode_does_not_modify():
    exif = build_exif()
    same, found = sanitize_exif(exif, fix=False)
    assert same == exif and found


def test_exif_second_pass_finds_nothing():
    once, _ = sanitize_exif(build_exif(), fix=True)
    _, found = sanitize_exif(once, fix=True)
    assert found == []


def test_exif_garbage_is_ignored():
    assert sanitize_exif(b"not exif at all", fix=True) == (b"not exif at all", [])


def test_jpeg_keeps_c2pa_and_xmp_segments():
    c2pa = segment(0xEB, b"JP\x00\x00jumbc2pa-manifest")
    xmp = segment(0xE1, b"http://ns.adobe.com/xap/1.0/\x00<x:xmpmeta>AI</x:xmpmeta>")
    data = build_jpeg(build_exif(), c2pa + xmp)
    new, found, notes = clean_jpeg(data, fix=True)
    assert "GPS location" in found
    assert c2pa in new and xmp in new
    assert new.endswith(b"SCANDATA\xff\xd9")
    assert len(new) == len(data)
    assert any("XMP kept" in n for n in notes)


def test_jpeg_rejects_non_jpeg():
    assert clean_jpeg(b"hello", fix=True)[1] == []


# ---------- PNG ----------

def test_png_drops_author_blanks_exif_keeps_c2pa_and_xmp():
    author = png_chunk(b"tEXt", b"Author\x00Jane Doe")
    title = png_chunk(b"tEXt", b"Title\x00Launch")
    xmp = png_chunk(b"iTXt", b"XML:com.adobe.xmp\x00\x00\x00\x00\x00<x/>")
    c2pa = png_chunk(b"caBX", b"jumbc2pa")
    exif = png_chunk(b"eXIf", build_exif())
    data = build_png(author, title, xmp, c2pa, exif)

    new, found, notes = clean_png(data, fix=True)
    chunks = parse_png(new)  # also verifies every CRC
    kinds = [k for k, _ in chunks]
    assert "tEXt Author" in found and "GPS location" in found
    assert title in new and xmp in new and c2pa in new
    assert b"Jane Doe" not in new
    assert kinds[0] == b"IHDR" and kinds[-1] == b"IEND"
    assert any("XMP kept" in n for n in notes)


def test_png_check_mode_does_not_modify():
    data = build_png(png_chunk(b"tEXt", b"Author\x00Jane Doe"))
    same, found, _ = clean_png(data, fix=False)
    assert same == data and found == ["tEXt Author"]


# ---------- Office ----------

def test_docx_blanks_personal_properties_and_keeps_title():
    new, found, _ = clean_office(build_docx(), fix=True)
    assert set(found) == {"dc:creator", "cp:lastModifiedBy", "Company"}
    with zipfile.ZipFile(io.BytesIO(new)) as z:
        core = z.read("docProps/core.xml").decode()
        app = z.read("docProps/app.xml").decode()
        assert z.namelist()[0] == "[Content_Types].xml"
        assert z.read("word/document.xml") == b"<w:document>Hello</w:document>"
    assert "<dc:creator></dc:creator>" in core and "<dc:title>Plan</dc:title>" in core
    assert "<Company></Company>" in app and "<Pages>1</Pages>" in app
    assert clean_office(new, fix=True)[1] == []


def test_docx_notes_comment_authors_without_changing_them():
    data = build_docx(comment_author="Jane Doe")
    new, _, notes = clean_office(data, fix=True)
    assert any("comments.xml" in n for n in notes)
    with zipfile.ZipFile(io.BytesIO(new)) as z:
        assert b'w:author="Jane Doe"' in z.read("word/comments.xml")


def test_office_rejects_non_zip():
    assert clean_office(b"nope", fix=True)[2] == ["not a valid Office file"]


# ---------- CLI ----------

def test_cli_check_reports_and_fix_cleans(tmp_path, capsys):
    doc = tmp_path / "notes.md"
    doc.write_text("Launch\u200b plan", encoding="utf-8")
    assert clean.main([str(doc)]) == 1
    assert doc.read_text(encoding="utf-8") == "Launch\u200b plan"
    assert clean.main(["--fix", str(doc)]) == 0
    assert doc.read_text(encoding="utf-8") == "Launch plan"
    assert clean.main([str(doc)]) == 0
    assert "zero-width space" in capsys.readouterr().out


def test_cli_walks_directories_and_skips_unsupported(tmp_path):
    (tmp_path / "a.txt").write_text("ok\u2060", encoding="utf-8")
    (tmp_path / "script.py").write_text("x = '\u200b'", encoding="utf-8")
    (tmp_path / "photo.jpg").write_bytes(build_jpeg(build_exif()))
    assert clean.main(["--fix", "--quiet", str(tmp_path)]) == 0
    assert (tmp_path / "a.txt").read_text(encoding="utf-8") == "ok"
    assert (tmp_path / "script.py").read_text(encoding="utf-8") == "x = '\u200b'"
    assert b"Jane Doe" not in (tmp_path / "photo.jpg").read_bytes()


def test_cli_missing_file_is_an_error(tmp_path):
    assert clean.main([str(tmp_path / "missing.md")]) == 2


def test_cli_skips_non_utf8_text(tmp_path):
    f = tmp_path / "latin.txt"
    f.write_bytes(b"caf\xe9")
    assert clean.main(["--fix", str(f)]) == 0
    assert f.read_bytes() == b"caf\xe9"
