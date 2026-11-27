// Map layers: a species' finds (attached solid, drift as a ring, unknown faint)
// and the risk factors around the pin with the search radius.

import type maplibregl from "maplibre-gl";
import { fitCamera, mapInsets, visibleCenter, visibleTest } from "./camera";
import { legendFor } from "./maplegend";
import type { RiskItem } from "./risk";
import { GROUPS, type GroupKey } from "./risk";
import type { Attachment, SpeciesDoc } from "./types";
import { ATTACHMENTS, shownName } from "./types";

/** The algae groups' colours. Muted tones that hint at the botanical names
 * (olive-brown, plum, moss green) without reading as the risk traffic light:
 * none sits near its red, yellow or green, nor near the amber of "foreløbig"
 * (0.075 or more from each in OKLab, layers.test.ts). The green is a dark,
 * dull moss, CIEDE2000 15 or more from both the "Grøn" verdict and the teal
 * of the pin and the accent. The group never rests on colour alone: its marks
 * in the lists carry the group's letter (species.css), and on the map the
 * finds are circles while the risk markers are diamonds. Each colour reaches
 * 3:1 on the muted water (#b6cacf), which a washed-up ring (no halo) needs.
 * The same values as --spp-* in style.css. */
export const ALGAE_COLOR: Record<string, string> = {
  brunalge: "#635535",
  rødalge: "#7e2f6a",
  grønalge: "#36592a",
};

/** The same groups lighter, for the dark basemap (a ring in the light-theme
 * colour all but disappears on dark land): 3:1 or more on the dark water
 * (#3a4e54) and land. */
export const ALGAE_COLOR_DARK: Record<string, string> = {
  brunalge: "#b7ab8a",
  rødalge: "#d899c8",
  grønalge: "#a6cf94",
};

const ACCENT = { light: "#1f6f78", dark: "#7cc4cc" };

export const prefersDark = (): boolean =>
  globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;

/** The colour a species' finds are drawn in (its algae group), per theme. */
export function algaeColor(group: string, dark = prefersDark()): string {
  return (dark ? ALGAE_COLOR_DARK : ALGAE_COLOR)[group] ?? (dark ? ACCENT.dark : ACCENT.light);
}

/** The pin and the dashed risk ring, per theme. Dark: near-white, a colour no
 * risk group or algae group uses (a cyan was too close to the pale blue of
 * the dark Regnvand markers, #9cc8e6). */
export function pinColor(dark = prefersDark()): string {
  return dark ? "#f4f7f8" : ACCENT.light;
}

/** Halo round a solid mark: white on the light map, near-black on the dark
 * one, so a mark reads against land and water alike. */
export const haloColor = (dark = prefersDark()): string => (dark ? "#0d1415" : "#ffffff");

/** Risk markers on the light basemap; each reaches 3:1 against its white
 * halo (Regnvand's blue darkened for it). */
export const RISK_COLOR: Record<GroupKey, string> = {
  overloeb: "#b3412c",
  rens: "#7d4f96",
  industri: "#55555f",
  havne: "#2f6f9f",
  klapplads: "#8c6d1f",
  akvakultur: "#2f8f7f",
  regnvand: "#5689ad",
  badevand: "#3a9a5b",
};

/** The same groups lighter for the dark basemap: 3:1 or more against the
 * dark water (#3a4e54) and land as well as the dark halo. */
export const RISK_COLOR_DARK: Record<GroupKey, string> = {
  overloeb: "#ec7a62",
  rens: "#bf93db",
  industri: "#b2b2bf",
  havne: "#6aa8d8",
  klapplads: "#d4ab55",
  akvakultur: "#52c4ad",
  regnvand: "#9cc8e6",
  badevand: "#62c784",
};

export function riskColor(group: GroupKey, dark = prefersDark()): string {
  return (dark ? RISK_COLOR_DARK : RISK_COLOR)[group];
}

function riskColorExpression(dark: boolean): maplibregl.ExpressionSpecification {
  const color: unknown[] = ["match", ["get", "g"]];
  for (const [group, c] of Object.entries(dark ? RISK_COLOR_DARK : RISK_COLOR))
    color.push(group, c);
  color.push("#888888");
  return color as maplibregl.ExpressionSpecification;
}

/** Which markers lie on top where they share a spot, bottom first: the many
 * rain outlets lowest, the sewage sources highest. */
const RISK_DRAW_ORDER: readonly GroupKey[] = [
  "regnvand",
  "badevand",
  "havne",
  "klapplads",
  "akvakultur",
  "industri",
  "rens",
  "overloeb",
];

/** Pure: the risk markers in the order they are drawn, bottom first, each
 * with its place in that order as `i` (the layer's "symbol-sort-key"). By
 * group (RISK_DRAW_ORDER), then north to south, so the same markers always
 * stack the same way whatever order the data cells arrived in. */
export function riskFeatures(items: readonly RiskItem[]): GeoJSON.Feature[] {
  const rank = (g: GroupKey): number => RISK_DRAW_ORDER.indexOf(g);
  return [...items]
    .sort(
      (a, b) =>
        rank(a.group) - rank(b.group) ||
        b.lat - a.lat ||
        a.lon - b.lon ||
        a.title.localeCompare(b.title),
    )
    .map((item, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [item.lon, item.lat] },
      properties: { g: item.group, title: item.title, i },
    }));
}

/** What the key last said about the risk markers, for a theme change. */
let shownRisk: { radiusM: number; groups: GroupKey[] } | null = null;

function riskLegend(dark = prefersDark()) {
  if (!shownRisk) return null;
  return {
    radiusM: shownRisk.radiusM,
    groups: GROUPS.filter((g) => shownRisk?.groups.includes(g.key)).map((g) => ({
      key: g.key,
      label: g.label,
      color: riskColor(g.key, dark),
    })),
  };
}

/** The risk markers' shape: a diamond, so a possible source never looks like
 * a find (a circle) whatever the colours, colour-blind eyes included. */
const RISK_ICON = "risk-diamond";
/** Half the diamond's diagonal in the image, and the space round it for the
 * halo: MapLibre draws an SDF icon's edge at alpha 0.75 and its halo out to
 * 6 image pixels beyond it. */
const DIAMOND_R = 10;
const SDF_BUFFER = 6;
/** The markers' size by zoom (a factor on the image): a little wider than the
 * circles they replaced (radius 3.5 to 7.5 px), tip to tip 8 to 17 px. */
export const RISK_SIZE = { minZoom: 8, min: 0.42, maxZoom: 14, max: 0.85 };

/** Pure: the halo round a risk marker, in screen pixels. On the photo it is
 * wider, but only as wide as the image has room for: the field ends
 * SDF_BUFFER image pixels out, which at the smallest size is 2.5 px on the
 * screen, and a halo that reaches it fills the whole square image (white
 * blocks on the photo when zoomed out). So it grows with the marker. */
export function riskHaloWidth(photo: boolean): maplibregl.ExpressionSpecification | number {
  if (!photo) return 1.5;
  return ["interpolate", ["linear"], ["zoom"], RISK_SIZE.minZoom, 1.9, 11, 2.5];
}

const imageHooked = new WeakSet<object>();

/** Make sure the diamond is among the style's images, now and later: if the
 * style ever loses it (a replaced style, a dropped context), MapLibre asks
 * for it with "styleimagemissing" and gets it back. */
export function ensureRiskIcon(map: Pick<maplibregl.Map, "hasImage" | "addImage" | "on">): void {
  const add = () => {
    if (!map.hasImage(RISK_ICON)) map.addImage(RISK_ICON, diamondSdf(), { sdf: true });
  };
  add();
  if (imageHooked.has(map)) return;
  imageHooked.add(map);
  map.on("styleimagemissing", (e: { id: string }) => {
    if (e.id === RISK_ICON) add();
  });
}

/** Pure: a diamond as a signed distance field for `addImage(..., { sdf: true })`,
 * RGBA with the distance in alpha (0.75 on the edge, 1/8 per pixel). */
export function diamondSdf(
  r = DIAMOND_R,
  buffer = SDF_BUFFER,
): {
  width: number;
  height: number;
  data: Uint8Array;
} {
  const size = 2 * (r + buffer);
  const data = new Uint8Array(size * size * 4);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // pixel centre, folded into one quadrant: the edge from (r,0) to (0,r)
      const px = Math.abs(x + 0.5 - c);
      const py = Math.abs(y + 0.5 - c);
      const t = Math.min(1, Math.max(0, (px - py + r) / (2 * r)));
      const edge = Math.hypot(px - r * t, py - r * (1 - t));
      const d = px + py <= r ? -edge : edge;
      const a = Math.min(1, Math.max(0, 0.75 - d / 8));
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  return { width: size, height: size, data };
}

const OBS = "observations";
const RISK = "risk";
const RING = "risk-radius";
/** A halo-coloured band under the dashed ring, shown on the aerial photo
 * only: there the ring crosses dark water and bright sand alike. */
const RING_CASING = "risk-radius-casing";

/** Whether the basemap is the aerial photo (map.ts). On the photo the marks
 * keep the theme's colours (so the key still matches) but get stronger
 * halos, and washed-up rings a halo-coloured core. */
let photoBase = false;

export const onPhoto = (): boolean => photoBase;

/** Called by map.ts when the basemap switches between map and photo. */
export function setPhotoBasemap(map: maplibregl.Map, photo: boolean): void {
  if (photoBase === photo) return;
  photoBase = photo;
  paintMarks(map);
}

function paintMarks(map: maplibregl.Map): void {
  const dark = prefersDark();
  if (map.getLayer(OBS)) {
    map.setPaintProperty(
      OBS,
      "circle-stroke-width",
      photoBase ? ["match", ["get", "a"], "drift", 3, 2] : ["match", ["get", "a"], "drift", 2, 1],
    );
    map.setPaintProperty(
      OBS,
      "circle-opacity",
      photoBase
        ? ["match", ["get", "a"], "attached", 0.95, "drift", 0.55, 0.6]
        : ["match", ["get", "a"], "attached", 0.9, "drift", 0, 0.35],
    );
    if (shownGroup) paintObservations(map, shownGroup);
  }
  if (map.getLayer(RISK)) map.setPaintProperty(RISK, "icon-halo-width", riskHaloWidth(photoBase));
  if (map.getLayer(RING_CASING)) {
    map.setPaintProperty(RING_CASING, "line-color", haloColor(dark));
    map.setPaintProperty(RING_CASING, "line-opacity", photoBase ? 0.75 : 0);
  }
}

function setGeoJson(map: maplibregl.Map, id: string, data: GeoJSON.FeatureCollection): boolean {
  const source = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return false;
  }
  map.addSource(id, { type: "geojson", data });
  return true;
}

/** The group of the species whose finds are on the map, for a theme change. */
let shownGroup: string | null = null;

function paintObservations(map: maplibregl.Map, group: string): void {
  const dark = prefersDark();
  const color = algaeColor(group, dark);
  // on the photo a washed-up ring gets a translucent halo-coloured core
  map.setPaintProperty(
    OBS,
    "circle-color",
    photoBase ? ["match", ["get", "a"], "drift", haloColor(dark), color] : color,
  );
  map.setPaintProperty(OBS, "circle-stroke-color", [
    "match",
    ["get", "a"],
    "drift",
    color,
    haloColor(dark),
  ]);
}

export function showObservations(
  map: maplibregl.Map,
  doc: SpeciesDoc,
  visible: Set<Attachment>,
): void {
  const features: GeoJSON.Feature[] = doc.observations
    .filter((o) => visible.has(ATTACHMENTS[o[3]]))
    .map(([lon, lat, year, a, depth]) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { a: ATTACHMENTS[a], year, depth },
    }));
  if (setGeoJson(map, OBS, { type: "FeatureCollection", features })) {
    // Under the ring and the risk markers, which belong to the pin.
    map.addLayer(
      {
        id: OBS,
        type: "circle",
        source: OBS,
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 6, 3, 12, 7],
          // attached: solid with a halo; drift: a ring; unknown: faint
          "circle-stroke-width": ["match", ["get", "a"], "drift", 2, 1],
          "circle-opacity": ["match", ["get", "a"], "attached", 0.9, "drift", 0, 0.35],
        },
      },
      [RING_CASING, RING].find((id) => map.getLayer(id)),
    );
  }
  shownGroup = doc.group;
  paintMarks(map);
  shownFinds = {
    name: shownName(doc),
    kinds: ATTACHMENTS.filter((a) => visible.has(a) && doc.attachment_counts[a] > 0),
  };
  legendFor(map).update({ finds: { ...shownFinds, color: algaeColor(doc.group) } });
}

/** What the key says about the finds on the map (its colour follows the theme). */
let shownFinds: { name: string; kinds: Attachment[] } | null = null;
/** Whether the pin is on the map, for the key. */
let pinShown = false;

/** Tell the key whether a pin is on the map (main.ts sets the marker). */
export function setPinInLegend(map: maplibregl.Map, shown: boolean): void {
  pinShown = shown;
  legendFor(map).update({ pin: shown ? pinColor() : null });
}

/** Repaint the layers in the colours of the current theme (map.ts calls it
 * when the OS switches between light and dark). */
export function restyleLayers(map: maplibregl.Map): void {
  const dark = prefersDark();
  if (map.getLayer(RING)) map.setPaintProperty(RING, "line-color", pinColor(dark));
  if (map.getLayer(RISK)) {
    map.setPaintProperty(RISK, "icon-halo-color", haloColor(dark));
    map.setPaintProperty(RISK, "icon-color", riskColorExpression(dark));
  }
  paintMarks(map);
  legendFor(map).update({
    finds: shownFinds && shownGroup ? { ...shownFinds, color: algaeColor(shownGroup, dark) } : null,
    pin: pinShown ? pinColor(dark) : null,
    risk: riskLegend(dark),
  });
}

// --- reframing, ported from Svampekortet's observations.ts (0024b43) ---

export interface Framing {
  bounds: [[number, number], [number, number]];
  maxZoom: number;
}

interface MapView {
  center: [number, number];
  zoom: number;
  contains: (point: [number, number]) => boolean;
}

/**
 * Decide how to reframe the map when a species' finds load.
 *
 * Returns `null` to leave the camera where it is — a find is already on screen,
 * so the user keeps their zoom and their pin. Otherwise returns a bounds that
 * spans the current centre and the nearest find, with `maxZoom` pinned to the
 * current zoom: the map only ever zooms *out*, just far enough to bring a find
 * into view, and never jumps to the national extent.
 */
export function framingForNearest(view: MapView, points: [number, number][]): Framing | null {
  if (points.length === 0) return null;
  if (points.some(([lon, lat]) => view.contains([lon, lat]))) return null;

  const [cx, cy] = view.center;
  let nearest = points[0];
  let best = Infinity;
  for (const point of points) {
    const d = (point[0] - cx) ** 2 + (point[1] - cy) ** 2;
    if (d < best) {
      best = d;
      nearest = point;
    }
  }

  return {
    bounds: [
      [Math.min(cx, nearest[0]), Math.min(cy, nearest[1])],
      [Math.max(cx, nearest[0]), Math.max(cy, nearest[1])],
    ],
    maxZoom: view.zoom,
  };
}

/** Reframe for a species just opened, inside the part of the map the sheet or
 * sidebar leaves uncovered (camera.ts): a find under the sheet does not count
 * as in view, and the new frame keeps clear of it. */
export function frameToNearest(map: maplibregl.Map, points: [number, number][]): void {
  const pad = mapInsets(map);
  // A find right at the edge of the uncovered map is easily missed: it counts
  // as in view only some way inside it.
  const EDGE = 24;
  const inner = {
    top: pad.top + EDGE,
    right: pad.right + EDGE,
    bottom: pad.bottom + EDGE,
    left: pad.left + EDGE,
  };
  const framing = framingForNearest(
    { center: visibleCenter(map, pad), zoom: map.getZoom(), contains: visibleTest(map, inner) },
    points,
  );
  if (!framing) return;
  fitCamera(map, framing.bounds, { maxZoom: framing.maxZoom, padding: pad });
}

export function clearObservations(map: maplibregl.Map): void {
  if (map.getLayer(OBS)) map.removeLayer(OBS);
  if (map.getSource(OBS)) map.removeSource(OBS);
  shownGroup = null;
  shownFinds = null;
  legendFor(map).update({ finds: null });
}

function circlePolygon(center: [number, number], radiusM: number): GeoJSON.Feature {
  const coords: [number, number][] = [];
  const latScale = 111_320;
  const lonScale = latScale * Math.cos((center[1] * Math.PI) / 180);
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * 2 * Math.PI;
    coords.push([
      center[0] + (radiusM * Math.cos(t)) / lonScale,
      center[1] + (radiusM * Math.sin(t)) / latScale,
    ]);
  }
  return { type: "Feature", geometry: { type: "LineString", coordinates: coords }, properties: {} };
}

export function showRisk(
  map: maplibregl.Map,
  pin: [number, number],
  radiusM: number,
  items: RiskItem[],
): void {
  const inside = items.filter((i) => i.distanceM <= radiusM);
  const points: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: riskFeatures(inside),
  };
  const ring: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: [circlePolygon(pin, radiusM)],
  };
  const dark = prefersDark();
  if (setGeoJson(map, RING, ring)) {
    map.addLayer({
      id: RING_CASING,
      type: "line",
      source: RING,
      paint: { "line-color": haloColor(dark), "line-width": 5, "line-opacity": 0 },
    });
    map.addLayer({
      id: RING,
      type: "line",
      source: RING,
      paint: { "line-color": pinColor(dark), "line-width": 2, "line-dasharray": [2, 1.5] },
    });
  }
  ensureRiskIcon(map);
  if (setGeoJson(map, RISK, points)) {
    map.addLayer({
      id: RISK,
      type: "symbol",
      source: RISK,
      layout: {
        "icon-image": RISK_ICON,
        "icon-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          RISK_SIZE.minZoom,
          RISK_SIZE.min,
          RISK_SIZE.maxZoom,
          RISK_SIZE.max,
        ],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
        // One marker at a time, halo then fill, in the features' order.
        // Without it MapLibre draws every halo before any fill, and a tight
        // cluster of one group melts into a slab with no outlines inside.
        "symbol-sort-key": ["get", "i"],
      },
      paint: {
        "icon-color": riskColorExpression(dark),
        "icon-halo-width": riskHaloWidth(photoBase),
        "icon-halo-color": haloColor(dark),
      },
    });
  }
  paintMarks(map);
  const present = new Set(inside.map((i) => i.group));
  shownRisk = { radiusM, groups: [...present] as GroupKey[] };
  legendFor(map).update({ risk: riskLegend(dark) });
}

export function clearRisk(map: maplibregl.Map): void {
  for (const id of [RISK, RING_CASING, RING]) {
    if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(id)) map.removeSource(id);
  }
  shownRisk = null;
  legendFor(map).update({ risk: null });
}
