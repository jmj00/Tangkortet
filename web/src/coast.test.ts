import { describe, expect, it } from "vitest";

import {
  AWAY_FROM_COAST_TEXT,
  awayFromCoast,
  beachType,
  cellFeatures,
  cellsFor,
  decode,
  featureDistance,
  kindLabel,
  metres,
  nearbyFeatures,
  nearestWater,
  NONE_TEXT,
  summarize,
  summaryLine,
  waterText,
  type CoastFeature,
  type CoastSummary,
  type LonLat,
} from "./coast";
import type { NamesSummary } from "./names";
import type { CoastCell, CoastIndex } from "./types";

/** 1e-5 degrees, delta-encoded, as the pipeline writes them. */
function enc(points: LonLat[]): number[] {
  const out: number[] = [];
  let px = 0;
  let py = 0;
  for (const [lon, lat] of points) {
    const x = Math.round(lon * 1e5);
    const y = Math.round(lat * 1e5);
    out.push(x - px, y - py);
    px = x;
    py = y;
  }
  return out;
}

// About 62 m per 0.001 degrees of longitude, 111 m per 0.001 of latitude.
const coastNorth: LonLat[] = [
  [10.2, 56.14],
  [10.2, 56.16],
]; // runs north: land to the west (left), water to the east

describe("decode", () => {
  it("undoes the pipeline's delta encoding", () => {
    expect(decode([1020000, 5615000, 1, -2])).toEqual([
      [10.2, 56.15],
      [10.20001, 56.14998],
    ]);
  });
});

describe("nearestWater", () => {
  it("tells land from water by the coastline's direction", () => {
    const land = nearestWater([coastNorth], [10.199, 56.15]);
    expect(land?.inWater).toBe(false);
    expect(land?.distanceM).toBeCloseTo(62, -1);
    const sea = nearestWater([coastNorth], [10.202, 56.15]);
    expect(sea?.inWater).toBe(true);
    expect(sea?.distanceM).toBeCloseTo(124, -1);
  });

  it("judges a corner against both edges", () => {
    // north, then east: land to the north-west (left of both edges), the
    // sea to the south-east
    const bend: LonLat[] = [
      [10.2, 56.14],
      [10.2, 56.15],
      [10.21, 56.15],
    ];
    expect(nearestWater([bend], [10.199, 56.151])?.inWater).toBe(false);
    expect(nearestWater([bend], [10.201, 56.149])?.inWater).toBe(true);
  });

  it("wraps round a closed islet, whichever vertex is nearest", () => {
    // a 60 x 55 m islet, anticlockwise (land on the left, inside)
    const islet: LonLat[] = [
      [10.3, 56.1],
      [10.301, 56.1],
      [10.301, 56.1005],
      [10.3, 56.1005],
      [10.3, 56.1],
    ];
    // off each corner, including the first/last one
    for (const pin of [
      [10.2995, 56.0995],
      [10.3015, 56.0995],
      [10.3015, 56.101],
      [10.2995, 56.101],
    ] as LonLat[]) {
      expect(nearestWater([islet], pin)?.inWater).toBe(true);
    }
    expect(nearestWater([islet], [10.3005, 56.10025])?.inWater).toBe(false);
  });

  it("is null beyond the radius", () => {
    expect(nearestWater([coastNorth], [10.1, 56.15])).toBeNull();
    expect(nearestWater([], [10.1, 56.15])).toBeNull();
  });
});

describe("words", () => {
  it("names beaches by their surface only when it is tagged", () => {
    expect(beachType("sand")).toBe("sand");
    expect(beachType("pebblestone")).toBe("sten");
    expect(beachType("sand;gravel;stones")).toBe("sand");
    expect(beachType("gravel")).toBe("grus");
    expect(beachType("grass")).toBeNull();
    expect(beachType(null)).toBeNull();
    expect(kindLabel({ kind: "beach", detail: "boulders" })).toBe("Stenstrand");
    expect(kindLabel({ kind: "beach", detail: null })).toBe("Strand");
    expect(kindLabel({ kind: "pier", detail: "bade" })).toBe("Badebro");
    expect(kindLabel({ kind: "pier", detail: null })).toBe("Bro");
    expect(kindLabel({ kind: "groyne", detail: null })).toBe("Høfde");
    expect(kindLabel({ kind: "breakwater", detail: null })).toBe("Mole");
    expect(kindLabel({ kind: "saltmarsh", detail: null })).toBe("Strandeng");
    expect(kindLabel({ kind: "tidalflat", detail: null })).toBe("Vadeflade");
    expect(kindLabel({ kind: "marina", detail: null })).toBe("Lystbådehavn");
    expect(kindLabel({ kind: "sand", detail: null })).toBe("Sandområde");
    expect(kindLabel({ kind: "cliff", detail: null })).toBe("Skrænt");
    expect(kindLabel({ kind: "cliff", detail: null, name: "Møns Klint" })).toBe("Klint");
  });

  it("rounds distances to 10 m and says where the water is", () => {
    expect(metres(3)).toBe("10 m");
    expect(metres(144)).toBe("140 m");
    expect(metres(1234)).toBe("1,2 km");
    expect(waterText({ distanceM: 42, inWater: false })).toBe("Vandet 40 m væk");
    expect(waterText({ distanceM: 120, inWater: true })).toBe("I vandet, 120 m fra kysten");
    expect(waterText({ distanceM: 6, inWater: true })).toBe("Ved vandkanten");
  });
});

const beachRing: LonLat[] = [
  [10.1995, 56.145],
  [10.1999, 56.145],
  [10.1999, 56.146],
  [10.1995, 56.146],
  [10.1995, 56.145],
];

const cell: CoastCell = {
  coastline: [enc(coastNorth)],
  features: [
    ["w1", "beach", "a", enc(beachRing), "Testby Strand", "sand"],
    [
      "w2",
      "pier",
      "l",
      enc([
        [10.2, 56.147],
        [10.201, 56.147],
      ]),
      null,
      "bade",
    ],
    [
      "w3",
      "groyne",
      "l",
      enc([
        [10.2, 56.148],
        [10.2004, 56.148],
      ]),
    ],
    [
      "w4",
      "groyne",
      "l",
      enc([
        [10.2, 56.152],
        [10.2004, 56.152],
      ]),
    ],
    ["w5", "sand", "a", enc(beachRing.map(([x, y]) => [x - 0.001, y]))],
    ["n6", "harbour", "p", enc([[10.25, 56.15]]), "Langt væk Havn"],
  ],
};

describe("features near the pin", () => {
  it("counts an area once across cells, and 0 m inside it", () => {
    const features = cellFeatures([cell, cell]);
    expect(features.filter((f) => f.id === "w1")).toHaveLength(1);
    const beach = features.find((f) => f.id === "w1") as CoastFeature;
    expect(featureDistance(beach, [10.1997, 56.1455])).toBe(0);
    expect(featureDistance(beach, [10.1997, 56.147])).toBeCloseTo(111, -1);
  });

  it("keeps the nearest of each kind within 1 km, nearest first, sand only without a beach", () => {
    const pin: LonLat = [10.1997, 56.1462];
    const near = nearbyFeatures(cellFeatures([cell]), pin);
    expect(near.map((n) => n.label)).toEqual(["Sandstrand", "Badebro", "Høfde"]);
    expect(near[0].feature.name).toBe("Testby Strand");
    expect(near[2].feature.id).toBe("w3"); // not the groyne further north
  });

  it("sums up in one line", () => {
    const summary = summarize([cell], [10.1997, 56.1462]);
    expect(summaryLine(summary)).toBe("Vandet 20 m væk · Sandstrand 20 m · Badebro 90 m");
    expect(summaryLine({ water: null, nearby: [] })).toBe(NONE_TEXT);
    // a lake marina without a coastline near is not the coast
    const lake: CoastCell = { coastline: [], features: cell.features };
    expect(summarize([lake], [10.1997, 56.1462])).toEqual({ water: null, nearby: [] });
    expect(NONE_TEXT).toBe("Ingen kyst inden for 1 km");
    // ...but a pin out on a Wadden Sea flat, far from the coastline, is the coast
    const flatRing: LonLat[] = [
      [8.6, 55.27],
      [8.64, 55.27],
      [8.64, 55.3],
      [8.6, 55.3],
      [8.6, 55.27],
    ];
    const wadden: CoastCell = {
      coastline: [],
      features: [["r1", "tidalflat", "a", enc(flatRing)]],
    };
    const onFlat = summarize([wadden], [8.62, 55.285]);
    expect(onFlat.water).toBeNull();
    expect(summaryLine(onFlat)).toBe("Vadeflade ved nålen");
    // beside the flat (not on it) with no coastline near: still no coast
    expect(summarize([wadden], [8.66, 55.285]).nearby).toEqual([]);
  });
});

describe("cellsFor", () => {
  const index: CoastIndex = {
    cell_deg: 0.2,
    cells: ["51_280"],
    coverage: ["50_280", "51_280"],
    source: "",
    license: "ODbL 1.0",
  };

  it("fetches only the cells with a file", () => {
    expect(cellsFor(index, [10.3, 56.1])).toEqual(["51_280"]);
  });

  it("is null outside the sample's coverage", () => {
    expect(cellsFor(index, [12.5, 55.7])).toBeNull();
    expect(cellsFor({ ...index, coverage: null }, [12.5, 55.7])).toEqual([]);
  });
});

describe("awayFromCoast (the inland notice)", () => {
  const LAND = Array<boolean>(16).fill(false);
  const SEA = Array<boolean>(16).fill(true);
  const someSea = LAND.map((_, i) => i >= 3 && i <= 6);
  const none: CoastSummary = { water: null, nearby: [] };
  const names = (water: NamesSummary["water"]): NamesSummary => ({
    water,
    landform: null,
    shoal: null,
    beaches: [],
    harbours: [],
    onLandforms: [],
  });
  const cell: CoastCell = {
    coastline: [enc(coastNorth)],
    features: [
      [
        "w1",
        "harbour",
        "a",
        enc([
          [10.2, 56.149],
          [10.203, 56.149],
          [10.203, 56.151],
          [10.2, 56.151],
          [10.2, 56.149],
        ]),
        "Havnen",
      ],
    ],
  };

  it("is said inland: no coastline within 1 km and land all round", () => {
    // Silkeborg, 30 km from the sea: no coast cells at all
    expect(awayFromCoast(summarize([], [9.5451, 56.1697]), LAND)).toBe(true);
    // 3 km west of the coastline, in a cell that has one
    expect(awayFromCoast(summarize([cell], [10.152, 56.15]), LAND)).toBe(true);
    expect(awayFromCoast(none, LAND)).toBe(true);
  });

  it("is not said on the water near the shore", () => {
    const pin: LonLat = [10.205, 56.145]; // 300 m out
    const s = summarize([cell], pin);
    expect(s.water?.inWater).toBe(true);
    expect(awayFromCoast(s, SEA)).toBe(false);
    expect(awayFromCoast(s, LAND)).toBe(false); // whatever the points say
  });

  it("is not said on a beach or just behind it", () => {
    for (const lon of [10.1999, 10.1997, 10.19]) {
      const s = summarize([cell], [lon, 56.145]); // at the edge, 20 m and 600 m from the water
      expect(s.water?.inWater).toBe(false);
      expect(awayFromCoast(s, someSea)).toBe(false);
      expect(awayFromCoast(s, LAND)).toBe(false);
    }
  });

  it("is not said in a harbour", () => {
    const s = summarize([cell], [10.2015, 56.15]);
    expect(s.nearby[0]).toMatchObject({ label: "Havn", distanceM: 0 });
    expect(awayFromCoast(s, someSea)).toBe(false);
    expect(awayFromCoast(s, LAND)).toBe(false);
  });

  it("is not said on a tidal flat far from the coastline", () => {
    const flat: CoastCell = {
      coastline: [],
      features: [
        [
          "r1",
          "tidalflat",
          "a",
          enc([
            [8.6, 55.27],
            [8.64, 55.27],
            [8.64, 55.3],
            [8.6, 55.3],
            [8.6, 55.27],
          ]),
        ],
      ],
    };
    const s = summarize([flat], [8.62, 55.285]);
    expect(s.water).toBeNull();
    expect(awayFromCoast(s, SEA)).toBe(false);
    expect(awayFromCoast(s, LAND)).toBe(false);
  });

  it("is not said far out at sea, where there is no coastline within 1 km either", () => {
    expect(awayFromCoast(none, SEA)).toBe(false);
    expect(awayFromCoast(none, someSea)).toBe(false);
    // inside a named water, even if the points found no water body there
    const inKattegat = names({ name: "Kattegat", kind: "hav", inside: true, distanceM: 0 });
    expect(awayFromCoast({ ...none, names: inKattegat }, LAND)).toBe(false);
    // a named water some way off does not make an inland pin a coastal one
    const far = names({ name: "Kalø Vig", kind: "bugt", inside: false, distanceM: 2600 });
    expect(awayFromCoast({ ...none, names: far }, LAND)).toBe(true);
  });

  it("is not said while anything is unknown", () => {
    expect(awayFromCoast(none, null)).toBe(false); // the sea query failed or is still out
    expect(awayFromCoast(none, [])).toBe(false);
    expect(awayFromCoast(null, LAND)).toBe(false); // no coast data for the area
    expect(awayFromCoast("loading", LAND)).toBe(false);
    expect(awayFromCoast("error", LAND)).toBe(false);
  });

  it("says where the pin is, and nothing about the place", () => {
    expect(AWAY_FROM_COAST_TEXT).toBe(
      "Nålen ligger ikke ved kysten. Flyt nålen ud til vandkanten for at vurdere et sted, hvor der kan gro tang.",
    );
    expect(AWAY_FROM_COAST_TEXT).not.toMatch(/sikker|ufarlig|tryg|risiko|grøn/i);
  });
});
