# content-hygiene

Cleans documents and media before they are shared: invisible Unicode characters
and private metadata. Stdlib Python only, no network, no dependencies.

```bash
python3 content-hygiene/clean.py PATH...          # check; exit 1 if anything found
python3 content-hygiene/clean.py --fix PATH...    # clean in place
python3 content-hygiene/clean.py --fix --quiet DIR  # whole folder, list only changes
```

## What it cleans

| Files | Cleaned | Kept |
| --- | --- | --- |
| Text: md, txt, html, rst, csv, tsv, tex, adoc, xml, json, yaml, srt, vtt, svg | Zero-width spaces, word joiners, stray BOMs, soft hyphens, bidi controls (Trojan-source characters), stray tag characters; unusual spaces become normal spaces | ZWJ/ZWNJ and LRM/RLM next to non-ASCII text (Urdu, Persian, Arabic, Indic, emoji), emoji flag sequences, NBSP, ideographic space, leading BOM in CSV/TSV |
| JPEG, PNG | GPS location, Artist, HostComputer, XPAuthor, XPComment, UserComment, camera owner and serial numbers, MakerNote; PNG `Author` and `Comment` text chunks | Orientation, colour profile, camera settings, Title, XMP, C2PA content credentials |
| DOCX, XLSX, PPTX | Creator, last-modified-by, Company, Manager | Content, title; comment and tracked-change authors are reported but not changed |

EXIF values are overwritten with zeros in place, so the file layout and every
offset stay valid. Files are replaced atomically.

## What it never does

It does not remove or hide AI provenance: C2PA content credentials, XMP
(including IPTC "digital source type"), SynthID or other watermarks are left as
they are, and text is never rewritten. That keeps AI-disclosure labels intact,
which ad platforms (Meta, TikTok) and the EU AI Act rely on.

Not handled: PDF metadata, EXIF thumbnails (they can show the uncropped image),
video and audio metadata.

## Hook

`.claude/hooks/content-hygiene-check.py` runs after every Write/Edit/MultiEdit on
a supported file and reports findings back to Claude. Vendored trees
(`.claude/`, `free-for-dev/`, `graphify-out/`, `.planning/`) are skipped.
`CONTENT_HYGIENE_HOOK=fix` cleans automatically; `off` disables it.

## Tests

```bash
python3 -m pytest content-hygiene/tests -q
```
