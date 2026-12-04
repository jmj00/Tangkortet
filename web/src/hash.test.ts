import { describe, expect, it } from "vitest";

import { formatHash, inDenmark, parseHash } from "./hash";

describe("hash links", () => {
  it("round-trips a pin and tab", () => {
    const hash = formatHash([10.4, 56.2], "risiko");
    expect(hash).toBe("#pin=56.20000,10.40000&tab=risiko");
    expect(parseHash(hash)).toEqual({ pin: [10.4, 56.2], tab: "risiko", species: null });
    expect(parseHash(formatHash(null, "arter", "fucus-serratus"))).toEqual({
      pin: null,
      tab: "arter",
      species: "fucus-serratus",
    });
  });

  it("ignores pins outside Denmark, junk and unknown tabs", () => {
    const empty = { pin: null, tab: null, species: null };
    expect(parseHash("#pin=48.8,2.3&tab=x&art=<script>")).toEqual(empty);
    expect(parseHash("#pin=abc")).toEqual(empty);
    expect(parseHash("")).toEqual(empty);
  });
});

describe("inDenmark", () => {
  it("holds Denmark and its waters, and nothing far off or not a number", () => {
    expect(inDenmark(10.219, 56.151)).toBe(true); // Aarhus
    expect(inDenmark(14.9, 55.1)).toBe(true); // Bornholm
    expect(inDenmark(56.151, 10.219)).toBe(false); // swapped
    expect(inDenmark(2.35, 48.85)).toBe(false);
    expect(inDenmark(NaN, 56)).toBe(false);
  });
});
