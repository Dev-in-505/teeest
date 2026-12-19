import { describe, expect, it } from "vitest";
import { buildBioLink, hasLuxuryPerk, parseWriteQuery, sanitizeBioValue } from "../../src/shared/bio-link";
import { textLooksRtl, wrapCanvasText } from "../../src/shared/canvas-text";

const measure = (text: string) => [...text].length * 10;

describe("bio-link URL builder", () => {
  it("builds encoded name and username write links", () => {
    expect(buildBioLink("name", "نورة")).toBe(
      "https://maktoub.pages.dev/write?to=%D9%86%D9%88%D8%B1%D8%A9",
    );
    expect(buildBioLink("handle", "@Sara_1")).toBe("https://maktoub.pages.dev/write?user=Sara_1");
    expect(buildBioLink("name", "  ")).toBe("https://maktoub.pages.dev/write");
  });

  it("strips control characters and respects field limits", () => {
    expect(sanitizeBioValue("handle", "@@cool.user")).toBe("cool.user");
    expect(sanitizeBioValue("name", "أ".repeat(80)).length).toBe(50);
  });
});

describe("write query param parser", () => {
  it("reads recipient name and username from /write query params", () => {
    expect(parseWriteQuery("?to=ليان")).toEqual({ mode: "name", recipient: "ليان" });
    expect(parseWriteQuery("user=@noura")).toEqual({ mode: "handle", recipient: "noura" });
    expect(parseWriteQuery(new URLSearchParams("to=Ahmad&user=ahmad_1"))).toEqual({
      mode: "handle",
      recipient: "ahmad_1",
    });
    expect(parseWriteQuery("?to=")).toBeNull();
  });
});

describe("canvas RTL text wrapping helper", () => {
  it("wraps Arabic and English on spaces and keeps explicit line breaks", () => {
    expect(wrapCanvasText("رسالة دافئة لك اليوم", 80, measure)).toEqual(["رسالة", "دافئة لك", "اليوم"]);
    expect(wrapCanvasText("A warm letter for you", 90, measure)).toEqual(["A warm", "letter", "for you"]);
    expect(wrapCanvasText("سطر أول\nسطر ثان", 200, measure)).toEqual(["سطر أول", "سطر ثان"]);
  });

  it("breaks oversized tokens and can clip to a max line count", () => {
    expect(wrapCanvasText("abcdefghij", 40, measure)).toEqual(["abcd", "efgh", "ij"]);
    expect(wrapCanvasText("one two three four", 50, measure, { maxLines: 2 })).toEqual(["one", "two…"]);
  });

  it("detects Arabic script for RTL canvas layout", () => {
    expect(textLooksRtl("إلى نورة")).toBe(true);
    expect(textLooksRtl("To Noura")).toBe(false);
  });
});

describe("luxury perk detection", () => {
  it("treats royal, VIP, and verified seal letters as luxury", () => {
    expect(hasLuxuryPerk({ isRoyal: true })).toBe(true);
    expect(hasLuxuryPerk({ vipBadge: true })).toBe(true);
    expect(hasLuxuryPerk({ sealStyle: "gold" })).toBe(true);
    expect(hasLuxuryPerk({ isRoyal: false, vipBadge: false, sealStyle: null })).toBe(false);
  });
});
