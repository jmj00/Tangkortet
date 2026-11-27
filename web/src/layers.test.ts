import { describe, expect, it } from "vitest";

import { ALGAE_COLOR, ALGAE_COLOR_DARK, diamondSdf, framingForNearest } from "./layers";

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
