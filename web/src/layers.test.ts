import { describe, expect, it } from "vitest";

import {
  ALGAE_COLOR,
  ALGAE_COLOR_DARK,
  RISK_SIZE,
  diamondSdf,
  ensureRiskIcon,
  framingForNearest,
  pinColor,
  riskFeatures,
  riskHaloWidth,
} from "./layers";
import type { RiskItem } from "./risk";

const near: [number, number] = [9.5, 56.2];
const far: [number, number] = [12.5, 55.7];
const farther: [number, number] = [15.2, 55.1];

describe("framingForNearest", () => {
  const view = (contains: boolean) => ({
    center: [9.4, 56.1] as [number, number],
    zoom: 13,
    contains: () => contains,
  });

  it("leaves the camera alone when a find is already on screen", () => {
    expect(framingForNearest(view(true), [near, far])).toBeNull();
  });

  it("leaves the camera alone when the species has no finds", () => {
    expect(framingForNearest(view(false), [])).toBeNull();
  });

  it("frames the current centre together with the nearest find", () => {
    const framing = framingForNearest(view(false), [far, near, farther]);
    expect(framing).not.toBeNull();
    expect(framing?.bounds).toEqual([
      [9.4, 56.1],
      [9.5, 56.2],
    ]);
  });

  it("never zooms in past the current zoom", () => {
    expect(framingForNearest(view(false), [far])?.maxZoom).toBe(13);
  });
});

// --- algae group colours vs the risk colours ---

const hexRgb = (hex: string): number[] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const linear = (hex: string): number[] =>
  hexRgb(hex).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
const luminance = (hex: string): number => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** OKLab (Ottosson 2020): distances in it follow perceived difference. */
const oklab = (hex: string): number[] => {
  const [r, g, b] = linear(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};
const distance = (a: string, b: string): number => {
  const [x, y] = [oklab(a), oklab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};

/** CIE L*a*b* (D65). */
const cielab = (hex: string): number[] => {
  const [r, g, b] = linear(hex);
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047);
  const y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
/** CIEDE2000 (Sharma, Wu & Dalal 2005), between two L*a*b* colours. */
const deltaE00 = ([l1, a1, b1]: number[], [l2, a2, b2]: number[]): number => {
  const rad = Math.PI / 180;
  const pow7 = (c: number) => Math.sqrt(c ** 7 / (c ** 7 + 25 ** 7));
  const g = 0.5 * (1 - pow7((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2));
  const [a1p, a2p] = [a1 * (1 + g), a2 * (1 + g)];
  const [c1, c2] = [Math.hypot(a1p, b1), Math.hypot(a2p, b2)];
  const hue = (a: number, b: number) =>
    a === 0 && b === 0 ? 0 : (Math.atan2(b, a) / rad + 360) % 360;
  const [h1, h2] = [hue(a1p, b1), hue(a2p, b2)];
  let dh = c1 * c2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * rad);
  const [lm, cm] = [(l1 + l2) / 2, (c1 + c2) / 2];
  let hm = h1 + h2;
  if (c1 * c2 !== 0) hm = Math.abs(h1 - h2) <= 180 ? hm / 2 : (hm + (hm < 360 ? 360 : -360)) / 2;
  const t =
    1 -
    0.17 * Math.cos((hm - 30) * rad) +
    0.24 * Math.cos(2 * hm * rad) +
    0.32 * Math.cos((3 * hm + 6) * rad) -
    0.2 * Math.cos((4 * hm - 63) * rad);
  const sl = 1 + (0.015 * (lm - 50) ** 2) / Math.sqrt(20 + (lm - 50) ** 2);
  const [sc, sh] = [1 + 0.045 * cm, 1 + 0.015 * cm * t];
  const rt = -Math.sin(60 * Math.exp(-(((hm - 275) / 25) ** 2)) * rad) * 2 * pow7(cm);
  const [dl, dc, dhh] = [(l2 - l1) / sl, (c2 - c1) / sc, dH / sh];
  return Math.sqrt(dl ** 2 + dc ** 2 + dhh ** 2 + rt * dc * dhh);
};
const ciede2000 = (a: string, b: string): number => deltaE00(cielab(a), cielab(b));

/** The traffic light (style.css --level-*, the same in both themes) and the
 * amber of "foreløbig" (--provisional, per theme). */
const TRAFFIC = ["#c0392b", "#d39e00", "#2e8b57"];

describe("algae group colours", () => {
  const themes = [
    {
      name: "light",
      colors: ALGAE_COLOR,
      water: "#b6cacf",
      land: "#f1efe9",
      surface: "#ffffff",
      provisional: "#9a5b00",
    },
    {
      name: "dark",
      colors: ALGAE_COLOR_DARK,
      water: "#3a4e54",
      land: "#1d2324",
      surface: "#1c2627",
      provisional: "#e0a85a",
    },
  ];

  for (const t of themes) {
    it(`reach 3:1 on the water, the land and the surface (${t.name})`, () => {
      for (const c of Object.values(t.colors)) {
        expect(contrast(c, t.water)).toBeGreaterThanOrEqual(3);
        expect(contrast(c, t.land)).toBeGreaterThanOrEqual(3);
        expect(contrast(c, t.surface)).toBeGreaterThanOrEqual(3);
      }
    });

    it(`do not pass for a traffic light or "foreløbig" (${t.name})`, () => {
      // The old palette was 0.03 from them (brown vs amber, green vs green);
      // 0.075 in OKLab is a difference seen at a glance.
      for (const c of Object.values(t.colors))
        for (const signal of [...TRAFFIC, t.provisional])
          expect(distance(c, signal)).toBeGreaterThanOrEqual(0.075);
    });
  }

  it("measures CIEDE2000 as published", () => {
    // pairs 1, 4 and 17 of the test data in Sharma, Wu & Dalal (2005)
    expect(deltaE00([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 4);
    expect(deltaE00([50, -1.3802, -84.2814], [50, 0, -82.7485])).toBeCloseTo(1, 4);
    expect(deltaE00([50, 2.5, 0], [73, 25, -18])).toBeCloseTo(27.1492, 4);
  });

  it('keeps grønalge apart from the "Grøn" verdict, the pin and the accent', () => {
    // a find of a green alga beside a green verdict or the teal pin: the sea
    // green this palette had first was 14.4 from the one and 11.7 from the other
    const LEVEL_GREEN = "#2e8b57";
    // --accent in style.css, and the pin on the map
    const teal = { light: ["#1f6f78", pinColor(false)], dark: ["#5fb3bc", pinColor(true)] };
    for (const c of [LEVEL_GREEN, ...teal.light])
      expect(ciede2000(ALGAE_COLOR.grønalge, c)).toBeGreaterThanOrEqual(15);
    for (const c of [LEVEL_GREEN, ...teal.dark])
      expect(ciede2000(ALGAE_COLOR_DARK.grønalge, c)).toBeGreaterThanOrEqual(15);
  });

  it("keeps the three groups apart from each other", () => {
    for (const colors of [ALGAE_COLOR, ALGAE_COLOR_DARK]) {
      const [b, r, g] = [colors.brunalge, colors.rødalge, colors.grønalge];
      for (const [x, y] of [
        [b, r],
        [b, g],
        [r, g],
      ])
        expect(ciede2000(x, y)).toBeGreaterThanOrEqual(15);
    }
  });
});

describe("riskFeatures", () => {
  const item = (group: RiskItem["group"], lat: number, title: string = group): RiskItem => ({
    group,
    lon: 10.2,
    lat,
    distanceM: 100,
    title,
    detail: "",
  });
  const order = (items: RiskItem[]) =>
    riskFeatures(items).map(
      (f) => `${f.properties?.g}@${(f.geometry as GeoJSON.Point).coordinates[1]}`,
    );

  it("draws the sewage sources over the rain outlets, whatever order they came in", () => {
    const items = [item("overloeb", 56.1), item("regnvand", 56.1), item("rens", 56.1)];
    const expected = ["regnvand@56.1", "rens@56.1", "overloeb@56.1"];
    expect(order(items)).toEqual(expected);
    expect(order([...items].reverse())).toEqual(expected);
  });

  it("stacks one group north to south, the southern marker on top", () => {
    expect(order([item("havne", 56.1), item("havne", 56.3), item("havne", 56.2)])).toEqual([
      "havne@56.3",
      "havne@56.2",
      "havne@56.1",
    ]);
  });

  it("numbers the features in drawing order, for the sort key", () => {
    const features = riskFeatures([item("overloeb", 56), item("regnvand", 56), item("havne", 56)]);
    expect(features.map((f) => f.properties?.i)).toEqual([0, 1, 2]);
    expect(features.map((f) => f.properties?.title)).toEqual(["regnvand", "havne", "overloeb"]);
  });
});

describe("riskHaloWidth", () => {
  const lerp = (z: number, z1: number, v1: number, z2: number, v2: number) =>
    v1 + ((Math.min(z2, Math.max(z1, z)) - z1) / (z2 - z1)) * (v2 - v1);

  it("never reaches the edge of the diamond's image, on the map or the photo", () => {
    // the field ends `buffer` image pixels beyond the diamond; a halo that
    // wide fills the square image (white blocks on the photo)
    const buffer = diamondSdf().width / 2 - 10;
    for (const photo of [false, true]) {
      const halo = riskHaloWidth(photo);
      for (let z = 4; z <= 20; z += 0.25) {
        const size = lerp(z, RISK_SIZE.minZoom, RISK_SIZE.min, RISK_SIZE.maxZoom, RISK_SIZE.max);
        const width =
          typeof halo === "number"
            ? halo
            : lerp(z, ...(halo.slice(3) as [number, number, number, number]));
        // half a screen pixel to spare, for the antialiased rim
        expect(width).toBeLessThanOrEqual(buffer * size - 0.5);
      }
    }
  });

  it("is wider on the photo", () => {
    expect(riskHaloWidth(false)).toBe(1.5);
    expect(riskHaloWidth(true)).toEqual(["interpolate", ["linear"], ["zoom"], 8, 1.9, 11, 2.5]);
  });
});

describe("ensureRiskIcon", () => {
  function fakeMap() {
    const images = new Set<string>();
    const handlers: ((e: { id: string }) => void)[] = [];
    const map = {
      hasImage: (id: string) => images.has(id),
      addImage: (id: string, _image: unknown, options?: { sdf?: boolean }) => {
        expect(options?.sdf).toBe(true);
        images.add(id);
      },
      on: (type: string, handler: (e: { id: string }) => void) => {
        expect(type).toBe("styleimagemissing");
        handlers.push(handler);
      },
    };
    return { images, handlers, map: map as unknown as Parameters<typeof ensureRiskIcon>[0] };
  }

  it("adds the diamond once and listens once", () => {
    const { images, handlers, map } = fakeMap();
    ensureRiskIcon(map);
    ensureRiskIcon(map);
    expect([...images]).toEqual(["risk-diamond"]);
    expect(handlers).toHaveLength(1);
  });

  it("puts the diamond back when the style has lost it", () => {
    const { images, handlers, map } = fakeMap();
    ensureRiskIcon(map);
    images.clear();
    handlers[0]({ id: "something-else" });
    expect(images.size).toBe(0);
    handlers[0]({ id: "risk-diamond" });
    expect([...images]).toEqual(["risk-diamond"]);
  });
});

describe("diamondSdf", () => {
  const { width, height, data } = diamondSdf(10, 6);
  const alpha = (x: number, y: number) => data[(y * width + x) * 4 + 3] / 255;

  it("has room for the halo round the diamond", () => {
    expect(width).toBe(32);
    expect(height).toBe(32);
  });

  it("is inside at the centre, on the edge at the tips, empty in the corners", () => {
    expect(alpha(16, 16)).toBe(1);
    // the right tip is 10 px from the centre: alpha about 0.75 there
    expect(alpha(25, 15)).toBeGreaterThan(0.7);
    expect(alpha(25, 15)).toBeLessThan(0.85);
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(31, 31)).toBe(0);
  });

  it("is a diamond, not a square: the box corner is outside", () => {
    // (22,22) is 6 px from the centre on both axes: outside |x|+|y| <= 10
    expect(alpha(22, 22)).toBeLessThan(0.75);
    expect(alpha(16, 23)).toBeGreaterThan(0.75);
  });
});
