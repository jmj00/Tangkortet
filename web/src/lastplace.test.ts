import { describe, expect, it } from "vitest";

import {
  coordDecimals,
  forgetLastPlace,
  LAST_PLACE_KEY,
  lastPlaceAsPlace,
  lastPlaceTitle,
  makeLastPlace,
  MAX_AGE_MS,
  parseLastPlace,
  readLastPlace,
  serializeLastPlace,
  storedLabel,
  writeLastPlace,
  type LastPlace,
  type StorageSource,
} from "./lastplace";

const NOW = Date.UTC(2026, 10, 27);
const DAY = 24 * 60 * 60 * 1000;

/** A localStorage stand-in. */
function memory(initial: Record<string, string> = {}): {
  source: StorageSource;
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    source: () => ({
      getItem: (k) => data.get(k) ?? null,
      setItem: (k, v) => void data.set(k, v),
      removeItem: (k) => void data.delete(k),
    }),
  };
}

const kalo: LastPlace = { lng: 10.47301, lat: 56.28312, label: "Kalø Vig", kind: "search", t: NOW };

describe("makeLastPlace", () => {
  it("rounds a chosen spot to 5 decimals and keeps its name and kind", () => {
    expect(makeLastPlace([10.473014567, 56.283118901], "Kalø Vig", "search", NOW)).toEqual(kalo);
    expect(makeLastPlace([10.2330049, 56.1589951], "Ved Aarhus", "tap", NOW)).toMatchObject({
      lng: 10.233,
      lat: 56.159,
      kind: "tap",
    });
  });

  it("stores the device's own position no finer than about 10 m, and not as 'Min placering'", () => {
    expect(coordDecimals("locate")).toBe(4);
    expect(
      makeLastPlace([10.21912345, 56.15098765], "Min placering · Ved Aarhus", "locate", NOW),
    ).toEqual({
      lng: 10.2191,
      lat: 56.151,
      label: "Ved Aarhus",
      kind: "locate",
      t: NOW,
    });
    expect(makeLastPlace([10.2191, 56.151], "Min placering", "locate", NOW)?.label).toBe("");
  });

  it("is null outside Denmark", () => {
    expect(makeLastPlace([2.35, 48.85], "Paris", "search", NOW)).toBeNull();
    expect(makeLastPlace([NaN, 56], "x", "tap", NOW)).toBeNull();
  });
});

describe("storedLabel", () => {
  it("drops 'Min placering', tidies spaces and caps the length", () => {
    expect(storedLabel("Min placering · 1,2 km fra Ebeltoft")).toBe("1,2 km fra Ebeltoft");
    expect(storedLabel("  Kalø   Vig ")).toBe("Kalø Vig");
    expect(storedLabel("x".repeat(200))).toHaveLength(80);
  });
});

describe("parseLastPlace", () => {
  it("round-trips what was stored", () => {
    expect(parseLastPlace(serializeLastPlace(kalo), NOW + DAY)).toEqual(kalo);
  });

  it("stores the place and nothing else: no verdict, no risk data", () => {
    expect(Object.keys(JSON.parse(serializeLastPlace(kalo)) as object).sort()).toEqual(
      ["kind", "label", "lat", "lng", "t", "v"].sort(),
    );
    // and nothing extra comes back out of a record that has more in it
    const padded = JSON.stringify({ ...kalo, v: 1, verdict: "green", level: "green" });
    expect(parseLastPlace(padded, NOW)).toEqual(kalo);
  });

  it("is null for nothing, and for corrupt JSON", () => {
    expect(parseLastPlace(null, NOW)).toBeNull();
    expect(parseLastPlace(undefined, NOW)).toBeNull();
    expect(parseLastPlace("", NOW)).toBeNull();
    expect(parseLastPlace("{lng:10", NOW)).toBeNull();
    expect(parseLastPlace("null", NOW)).toBeNull();
    expect(parseLastPlace('"Kalø"', NOW)).toBeNull();
    expect(parseLastPlace("[10.4,56.2]", NOW)).toBeNull();
  });

  const stored = (over: Record<string, unknown>): string =>
    JSON.stringify({ v: 1, ...kalo, ...over });

  it("ignores coordinates outside Denmark or not numbers", () => {
    expect(parseLastPlace(stored({ lng: 2.35, lat: 48.85 }), NOW)).toBeNull();
    expect(parseLastPlace(stored({ lat: 59 }), NOW)).toBeNull();
    expect(parseLastPlace(stored({ lng: "10.4" }), NOW)).toBeNull();
    expect(parseLastPlace(stored({ lat: null }), NOW)).toBeNull();
    // swapped (latitude first), as in a shared link
    expect(parseLastPlace(stored({ lng: 56.28, lat: 10.47 }), NOW)).toBeNull();
  });

  it("ignores another version, an unknown kind and a missing time", () => {
    expect(parseLastPlace(stored({ v: 2 }), NOW)).toBeNull();
    expect(parseLastPlace(JSON.stringify(kalo), NOW)).toBeNull(); // no version
    expect(parseLastPlace(stored({ kind: "link" }), NOW)).toBeNull();
    expect(parseLastPlace(stored({ t: "yesterday" }), NOW)).toBeNull();
  });

  it("forgets a place not opened for a year, and one dated in the future", () => {
    expect(parseLastPlace(stored({ t: NOW - MAX_AGE_MS + DAY }), NOW)).not.toBeNull();
    expect(parseLastPlace(stored({ t: NOW - MAX_AGE_MS - DAY }), NOW)).toBeNull();
    expect(parseLastPlace(stored({ t: NOW + 2 * DAY }), NOW)).toBeNull();
    // a clock set back a little is fine
    expect(parseLastPlace(stored({ t: NOW + DAY / 2 }), NOW)).not.toBeNull();
  });

  it("takes a missing or odd label as no name", () => {
    expect(parseLastPlace(stored({ label: 42 }), NOW)?.label).toBe("");
    expect(parseLastPlace(stored({ label: "Min placering · Ved Egå" }), NOW)?.label).toBe(
      "Ved Egå",
    );
  });
});

describe("the storage", () => {
  it("writes, reads back and forgets ('Glem')", () => {
    const { source, data } = memory();
    expect(readLastPlace(source, NOW)).toBeNull();
    expect(writeLastPlace(kalo, source)).toBe(true);
    expect([...data.keys()]).toEqual([LAST_PLACE_KEY]);
    expect(readLastPlace(source, NOW)).toEqual(kalo);
    forgetLastPlace(source);
    expect(data.size).toBe(0);
    expect(readLastPlace(source, NOW)).toBeNull();
  });

  it("keeps one place only: the latest", () => {
    const { source, data } = memory();
    writeLastPlace(kalo, source);
    const next = makeLastPlace([10.233, 56.159], "Ved Aarhus", "tap", NOW + DAY);
    writeLastPlace(next, source);
    expect(data.size).toBe(1);
    expect(readLastPlace(source, NOW + DAY)).toEqual(next);
  });

  it("does not store a spot outside Denmark (makeLastPlace gave null)", () => {
    const { source, data } = memory();
    expect(writeLastPlace(makeLastPlace([2.35, 48.85], "Paris", "search", NOW), source)).toBe(
      false,
    );
    expect(data.size).toBe(0);
  });

  it("reads corrupt storage as nothing", () => {
    expect(readLastPlace(memory({ [LAST_PLACE_KEY]: "{{{" }).source, NOW)).toBeNull();
  });

  it("removes what is stored but is no longer a place", () => {
    const stored = (over: Record<string, unknown>): string =>
      JSON.stringify({ v: 1, ...kalo, ...over });
    const cases: Record<string, string> = {
      corrupt: "{{{",
      empty: "",
      "another version": stored({ v: 2 }),
      expired: stored({ t: NOW - MAX_AGE_MS - DAY }),
      "outside Denmark": stored({ lng: 2.35, lat: 48.85 }),
      "unknown kind": stored({ kind: "link" }),
    };
    for (const [name, raw] of Object.entries(cases)) {
      const { source, data } = memory({ [LAST_PLACE_KEY]: raw, other: "kept" });
      expect(readLastPlace(source, NOW), name).toBeNull();
      expect(data.has(LAST_PLACE_KEY), name).toBe(false);
      expect(data.get("other"), name).toBe("kept");
    }
  });

  it("leaves a valid place where it is", () => {
    const { source, data } = memory({ [LAST_PLACE_KEY]: serializeLastPlace(kalo) });
    expect(readLastPlace(source, NOW)).toEqual(kalo);
    expect(data.has(LAST_PLACE_KEY)).toBe(true);
  });

  it("reads as nothing when the removal throws", () => {
    const source: StorageSource = () => ({
      getItem: () => "{{{",
      setItem: () => undefined,
      removeItem: () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    expect(readLastPlace(source, NOW)).toBeNull();
  });

  it("works without storage", () => {
    for (const source of [() => null, () => undefined] as StorageSource[]) {
      expect(readLastPlace(source, NOW)).toBeNull();
      expect(writeLastPlace(kalo, source)).toBe(false);
      expect(() => forgetLastPlace(source)).not.toThrow();
    }
  });

  it("works when reaching for the storage throws (blocked site data)", () => {
    const blocked: StorageSource = () => {
      throw new DOMException("denied", "SecurityError");
    };
    expect(readLastPlace(blocked, NOW)).toBeNull();
    expect(writeLastPlace(kalo, blocked)).toBe(false);
    expect(() => forgetLastPlace(blocked)).not.toThrow();
  });

  it("works when every call on the storage throws (full, private mode)", () => {
    const boom = (): never => {
      throw new DOMException("full", "QuotaExceededError");
    };
    const broken: StorageSource = () => ({ getItem: boom, setItem: boom, removeItem: boom });
    expect(readLastPlace(broken, NOW)).toBeNull();
    expect(writeLastPlace(kalo, broken)).toBe(false);
    expect(() => forgetLastPlace(broken)).not.toThrow();
  });
});

describe("the start screen's card", () => {
  it("names the place", () => {
    expect(lastPlaceTitle(kalo)).toBe("Se igen: Kalø Vig");
    expect(lastPlaceTitle({ label: "" })).toBe("Se igen: dit seneste sted");
  });

  it("hands a searched place on with its name", () => {
    expect(lastPlaceAsPlace(kalo)).toEqual({
      lngLat: [10.47301, 56.28312],
      label: "Kalø Vig",
      zoom: 13,
    });
  });

  it("has a tapped or located spot looked up again, never 'Min placering'", () => {
    expect(lastPlaceAsPlace({ ...kalo, kind: "tap", label: "Ved Aarhus" }).lookup).toBe(true);
    expect(lastPlaceAsPlace({ ...kalo, kind: "locate", label: "Ved Egå" }).lookup).toBe(true);
    expect(lastPlaceAsPlace({ ...kalo, label: "" }).lookup).toBe(true);
  });
});
