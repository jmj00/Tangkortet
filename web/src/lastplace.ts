// "Seneste sted": the last pin, remembered on this device so the start screen
// can offer it again ("Se igen: …"). One place, never a history, and only the
// place: its coordinates, the name the pin's card showed, how it was chosen
// and when. No verdict, no risk data: those are worked out afresh every time
// the place is opened (riskpanel.ts), exactly as for any other pin.
//
// Everything here is pure, or takes the storage as an argument, so it can be
// tested (lastplace.test.ts). Storage may be missing or throw (private mode,
// blocked site data): every access is guarded, and the app then simply
// remembers nothing.

import { inDenmark } from "./hash";
import type { Place } from "./startstate";

export const LAST_PLACE_KEY = "tangkortet.lastplace";

/** The format's version: anything else stored under the key is ignored. */
export const LAST_PLACE_VERSION = 1;

/** How the pin was chosen. A shared link's pin is not remembered: it is
 * someone else's place until the user picks it themselves. */
export type LastPlaceKind = "search" | "locate" | "tap";

export interface LastPlace {
  lng: number;
  lat: number;
  /** The place as the pin's card called it; "" when it had only coordinates. */
  label: string;
  kind: LastPlaceKind;
  /** When it was stored (ms since 1970). */
  t: number;
}

/** A place not opened for a year is forgotten. */
export const MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
/** A clock set back since the place was stored is no reason to drop it. */
const CLOCK_SLACK_MS = 24 * 60 * 60 * 1000;
const MAX_LABEL = 80;

const KINDS: readonly string[] = ["search", "locate", "tap"];

/** Decimals kept: 5 (about a metre, as shared links have) for a spot the user
 * pointed at; 4 (about 10 m) for the device's own position, which need not be
 * stored more exactly than a spot on the beach is. */
export function coordDecimals(kind: LastPlaceKind): number {
  return kind === "locate" ? 4 : 5;
}

function round(value: number, decimals: number): number {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

/** The card's place line as a name worth storing: "Min placering" is true
 * only while standing there, so a located pin keeps just the place after it
 * ("Min placering · Ved Egå" → "Ved Egå"). */
export function storedLabel(label: string): string {
  return label
    .replace(/^Min placering(?:\s*·\s*)?/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_LABEL);
}

/** The record for a pin just set; null for a spot outside Denmark. */
export function makeLastPlace(
  lngLat: readonly [number, number],
  label: string,
  kind: LastPlaceKind,
  now: number,
): LastPlace | null {
  const d = coordDecimals(kind);
  const lng = round(lngLat[0], d);
  const lat = round(lngLat[1], d);
  if (!inDenmark(lng, lat)) return null;
  return { lng, lat, label: storedLabel(label), kind, t: now };
}

/** What is stored, as a place; null for anything that is not one (which
 * readLastPlace then removes): no value,
 * corrupt JSON, another version, coordinates outside Denmark, an unknown
 * kind, or a record older than MAX_AGE_MS (or dated in the future). */
export function parseLastPlace(raw: string | null | undefined, now: number): LastPlace | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.v !== LAST_PLACE_VERSION) return null;
  const { lng, lat, label, kind, t } = v;
  if (typeof lng !== "number" || typeof lat !== "number" || !inDenmark(lng, lat)) return null;
  if (typeof kind !== "string" || !KINDS.includes(kind)) return null;
  if (typeof t !== "number" || !Number.isFinite(t)) return null;
  if (now - t > MAX_AGE_MS || t - now > CLOCK_SLACK_MS) return null;
  return {
    lng,
    lat,
    label: typeof label === "string" ? storedLabel(label) : "",
    kind: kind as LastPlaceKind,
    t,
  };
}

export function serializeLastPlace(place: LastPlace): string {
  const { lng, lat, label, kind, t } = place;
  return JSON.stringify({ v: LAST_PLACE_VERSION, lng, lat, label, kind, t });
}

// --- the storage itself -------------------------------------------------------

type PlaceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** Where to store; reading `localStorage` can itself throw, hence a function. */
export type StorageSource = () => PlaceStorage | null | undefined;

const browserStorage: StorageSource = () => globalThis.localStorage;

export function readLastPlace(
  source: StorageSource = browserStorage,
  now: number = Date.now(),
): LastPlace | null {
  try {
    const storage = source();
    const raw = storage?.getItem(LAST_PLACE_KEY);
    const place = parseLastPlace(raw, now);
    // Something is stored but is not a place any more (corrupt, another
    // version, outside Denmark, older than a year): it is removed, so nothing
    // unreadable lingers on the device and "Glem" has nothing left to forget.
    if (!place && raw != null) storage?.removeItem(LAST_PLACE_KEY);
    return place;
  } catch {
    return null; // private mode / blocked storage: nothing is remembered
  }
}

/** Whether it was stored. */
export function writeLastPlace(
  place: LastPlace | null,
  source: StorageSource = browserStorage,
): boolean {
  if (!place) return false;
  try {
    const storage = source();
    if (!storage) return false;
    storage.setItem(LAST_PLACE_KEY, serializeLastPlace(place));
    return true;
  } catch {
    return false;
  }
}

/** "Glem". */
export function forgetLastPlace(source: StorageSource = browserStorage): void {
  try {
    source()?.removeItem(LAST_PLACE_KEY);
  } catch {
    // nothing could be stored there either
  }
}

// --- the start screen's card ---------------------------------------------------

export const LAST_PLACE_FALLBACK_NAME = "dit seneste sted";

/** "Se igen: Kalø Vig" */
export function lastPlaceTitle(place: Pick<LastPlace, "label">): string {
  return `Se igen: ${place.label || LAST_PLACE_FALLBACK_NAME}`;
}

/** The stored place as the start screen hands it to main.ts. A searched
 * place keeps its name; a tapped or located spot is looked up again, like any
 * tap on the map (so it is never called "Min placering" from somewhere else). */
export function lastPlaceAsPlace(place: LastPlace): Place {
  return {
    lngLat: [place.lng, place.lat],
    label: place.label,
    zoom: 13,
    ...(place.kind === "search" && place.label ? {} : { lookup: true }),
  };
}
