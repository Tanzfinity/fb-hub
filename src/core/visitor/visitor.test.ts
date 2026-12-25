import { describe, expect, it } from "vitest";
import { accentIsReadable, textOnAccent } from "./accent";
import { embedCodes, normaliseSite, sitesFromText } from "./sites";

describe("normaliseSite", () => {
  it("keeps only the site's address and offers its www partner", () => {
    expect(normaliseSite("hotel.co.uk/spa?x=1")).toEqual({
      origin: "https://hotel.co.uk",
      pair: "https://www.hotel.co.uk",
    });
    expect(normaliseSite(" HTTPS://WWW.Hotel.co.uk/ ")).toEqual({
      origin: "https://www.hotel.co.uk",
      pair: "https://hotel.co.uk",
    });
    expect(normaliseSite("https://spa.hotel.co.uk:8443")).toEqual({
      origin: "https://spa.hotel.co.uk:8443",
      pair: null,
    });
    expect(normaliseSite("https://my-hotel.wixsite.com")?.pair).toBeNull();
  });

  it("refuses anything that is not one https website", () => {
    for (const bad of [
      "",
      "http://hotel.co.uk",
      "javascript:alert(1)",
      "https://*.hotel.co.uk",
      "https://user@hotel.co.uk",
      "https://hotel",
      "https://10.0.0.1",
      "https://hotel.co.uk;script-src",
    ]) {
      expect(normaliseSite(bad), bad).toBeNull();
    }
  });
});

describe("sitesFromText", () => {
  it("reads one address a line, adds partners when asked and names the bad lines", () => {
    expect(sitesFromText("hotel.co.uk\n\nhotel.co.uk/spa\n", true)).toEqual({
      origins: ["https://hotel.co.uk", "https://www.hotel.co.uk"],
      bad: [],
    });
    expect(sitesFromText("hotel.co.uk\nhttp://old.co.uk", false)).toEqual({
      origins: ["https://hotel.co.uk"],
      bad: ["http://old.co.uk"],
    });
  });
});

describe("accent", () => {
  it("puts dark or light text on the spa's colour, whichever reads better", () => {
    expect(textOnAccent("#0a7266")).toBe("#ffffff");
    expect(textOnAccent("#ffe08a")).not.toBe("#ffffff");
    expect(accentIsReadable("#0a7266")).toBe(true);
    expect(accentIsReadable("red")).toBe(false);
  });
});

describe("embedCodes", () => {
  it("gives the three ways of adding the booking screen", () => {
    const codes = embedCodes("spa", {
      base: "https://hub.example.com",
      slug: "oak-spa",
      title: "Oak & Ash Spa",
      button: "Book now",
    });
    expect(codes.link).toBe("https://hub.example.com/book/oak-spa");
    expect(codes.script).toContain('data-taventra-spa="oak-spa"');
    expect(codes.script).toContain('src="https://hub.example.com/embed/spa.js"');
    expect(codes.frame).toContain('src="https://hub.example.com/embed/spa/oak-spa"');
    expect(codes.frame).toContain('title="Oak &amp; Ash Spa"');
    expect(codes.button).toContain('href="https://hub.example.com/book/oak-spa"');
  });

  it("points an events form at its own page and script", () => {
    const codes = embedCodes("events", {
      base: "https://hub.example.com",
      slug: "oak-events",
      title: "Events",
      button: "Ask <us>",
    });
    expect(codes.link).toBe("https://hub.example.com/enquire/oak-events");
    expect(codes.script).toContain('data-taventra-events="oak-events"');
    expect(codes.script).toContain("/embed/events.js");
    expect(codes.frame).toContain("/embed/events/oak-events");
    expect(codes.button).toContain(">Ask &lt;us&gt;</a>");
  });
});
