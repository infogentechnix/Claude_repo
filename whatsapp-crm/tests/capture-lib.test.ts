import { describe, expect, it } from "vitest";
import {
  CODE_ALPHABET,
  linkSources,
  newLinkCode,
  normaliseAuMobile,
  prefillWithRef,
  waMeUrl,
  websiteSnippet,
} from "../src/lib/capture";

describe("link codes", () => {
  it("are six characters from the unambiguous alphabet", () => {
    for (let i = 0; i < 200; i++) expect(newLinkCode()).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(CODE_ALPHABET).not.toMatch(/[01IO]/);
  });
});

describe("prefilled message", () => {
  it("adds the ref tag once, at the end", () => {
    expect(prefillWithRef("Hi, I saw your sign", "K7P2QX")).toBe("Hi, I saw your sign [ref K7P2QX]");
    expect(prefillWithRef("", "K7P2QX")).toBe("Hi! [ref K7P2QX]");
    expect(prefillWithRef("Hello [ref K7P2QX]", "K7P2QX")).toBe("Hello [ref K7P2QX]");
  });

  it("builds a wa.me link with the message encoded", () => {
    expect(waMeUrl("61400000000", "Hi & bye [ref K7P2QX]")).toBe(
      "https://wa.me/61400000000?text=Hi%20%26%20bye%20%5Bref%20K7P2QX%5D",
    );
  });
});

describe("Australian mobile numbers", () => {
  it("accepts local, +61 and spaced forms", () => {
    expect(normaliseAuMobile("0412 345 678")).toBe("61412345678");
    expect(normaliseAuMobile("+61 412-345-678")).toBe("61412345678");
    expect(normaliseAuMobile("61412345678")).toBe("61412345678");
    expect(normaliseAuMobile("(02) 9876 5432")).toBe("61298765432");
  });

  it("keeps other international numbers and rejects junk", () => {
    expect(normaliseAuMobile("+44 7700 900123")).toBe("447700900123");
    expect(normaliseAuMobile("12")).toBeNull();
    expect(normaliseAuMobile("call me")).toBeNull();
  });
});

describe("website snippet", () => {
  it("links to the tracked redirect and escapes the label", () => {
    const html = websiteSnippet("https://crm.example/l/K7P2QX", 'Chat "now" <b>');
    expect(html).toContain('href="https://crm.example/l/K7P2QX"');
    expect(html).toContain("Chat &quot;now&quot; &lt;b&gt;");
    expect(html).toContain('rel="noopener"');
  });
});

it("offers every lead source except unknown and plain WhatsApp", () => {
  expect(Object.keys(linkSources)).not.toContain("unknown");
  expect(Object.keys(linkSources)).toContain("qr_code");
});
