// The start screen's pure logic (start.ts draws it): whether it shows, the
// order of its ways in (the expert's priorities: contamination risk first),
// what each way in asks for and where it lands, and the species picker's
// order. No DOM in here. The shape follows Svampekortet (624fb8b,
// web/src/startstate.ts); the decisions are Tangkortet's.

import type { HashState, Tab } from "./hash";
import { LOCATION_DENIED_LEAD, LOCATION_ENABLE_HINT } from "./locate";
import type { NavState, StartSnap } from "./nav";
import { GROUP_PLURAL, GROUPS } from "./species";
import { shownName, type SpeciesSummary } from "./types";

// --- show it or not -------------------------------------------------------

/** `?kort` in the address skips the start screen for that visit (links
 * straight to the map, automated checks from a fresh profile). The same test
 * is inlined in index.html so the first paint is already right; keep the two
 * in step. */
export function hasSkipParam(search: string): boolean {
  return /[?&]kort(?:[=&]|$)/.test(search);
}

/** The start screen is the home: it shows on every visit, first or not,
 * unless the address says where to go. A shared link with a pin or a species
 * goes straight there; a tab alone (`#tab=arter`, which the app writes on
 * every visit) does not count. A reload of one of the app's own history
 * entries (`nav`, nav.ts) shows what that entry showed, so a reload after
 * "Gå til kortet" stays on the map. Mirrored in index.html's inline script. */
export function shouldShowStart(
  hash: Pick<HashState, "pin" | "species">,
  search: string,
  nav: NavState | null = null,
): boolean {
  if (hasSkipParam(search)) return false;
  if (nav) return (nav.stack[nav.stack.length - 1]?.start ?? null) !== null;
  return hash.pin === null && hash.species === null;
}

/** The pinned safety line is cut to one line (which opens in full) where it
 * would take too much of the screen: short screens, and large text, measured
 * as the screen's height in root ems. */
export function compactSafety(heightPx: number, remPx: number): boolean {
  return heightPx < 520 || heightPx / remPx < 40;
}

// --- offline ------------------------------------------------------------------

/** Said on the home view and over the map while the browser reports no
 * connection. */
export const OFFLINE_TEXT = "Du er offline – kortet og vurderingen kan mangle data.";
/** Said on the home view when the app's data did not load although the
 * browser is online; only loading the page again fetches it (main.ts), which
 * the "Prøv igen" button after it does (start.ts). */
export const DATA_FAILED_TEXT = "Data kunne ikke hentes – kortet og vurderingen kan mangle data.";
export const DATA_RETRY_TEXT = "Prøv igen";

/** The home view's line about the connection, or null when all is well.
 * Offline comes first: it is also why the data failed, and it clears by
 * itself when the connection is back. */
export function connectionNotice(online: boolean, dataFailed: boolean): string | null {
  if (!online) return OFFLINE_TEXT;
  return dataFailed ? DATA_FAILED_TEXT : null;
}

// --- the ways in ------------------------------------------------------------

/** The four ways in, in the order the home view lists them. */
export type Entry = "risk" | "species" | "beach" | "map";

/** Risk first (the expert's first priority), then species, then a beach,
 * then the plain map. */
export const ENTRY_ORDER: readonly Entry[] = ["risk", "species", "beach", "map"];

/** The two ways in that start by asking for a place. */
export type PlaceFlow = "risk" | "beach";

export type StartView = "home" | "place" | "species";

/** What a way in opens first. */
export function entryStep(
  entry: Entry,
): { view: "place"; flow: PlaceFlow } | { view: "species" } | null {
  switch (entry) {
    case "risk":
    case "beach":
      return { view: "place", flow: entry };
    case "species":
      return { view: "species" };
    case "map":
      return null; // straight to the map
  }
}

/** Ways to answer "where?" in the place step. */
export type PlaceOption = "keep" | "locate" | "search" | "map";

/**
 * The place step's options in order. "Kan jeg sanke her?" is most often asked
 * standing on the beach, so the position comes first; "Find en strand" is a
 * search. With a pin already set, keeping it is offered before anything else.
 * The map is always there (a tap on it answers too).
 */
export function placeOptions(
  flow: PlaceFlow,
  hasPin: boolean,
  stance: LocateStance = "offer",
): PlaceOption[] {
  const ways: PlaceOption[] = locateLeads(flow, stance)
    ? ["locate", "search", "map"]
    : ["search", "locate", "map"];
  return hasPin ? ["keep", ...ways] : ways;
}

/** Whether "Brug min placering" is the step's first and primary answer: in
 * "Kan jeg sanke her?", unless the browser has said it will refuse. */
export function locateLeads(flow: PlaceFlow, stance: LocateStance = "offer"): boolean {
  return flow === "risk" && stance === "offer";
}

/** Where focus goes when the place step opens: the heading (read first, then
 * Tab on), or the search field for "Find en strand", which is a search. */
export function placeFocus(flow: PlaceFlow): "title" | "search" {
  return flow === "beach" ? "search" : "title";
}

/** A place chosen in the start screen. */
export interface Place {
  lngLat: [number, number];
  label: string;
  /** How close to fly for a searched place. */
  zoom: number;
  /** A spot without a name of its own (a remembered tap, lastplace.ts): the
   * pin's card looks its place up, as for a tap on the map. */
  lookup?: boolean;
}

/** Going into the main interface. `place` absent: the pin as it is. */
export type Landing =
  | { kind: "map" }
  | { kind: "guide" }
  | { kind: "risk"; place?: Place }
  | { kind: "beach"; place?: Place }
  | { kind: "species"; slug: string };

export interface LandingTarget {
  /** The tab to show; null keeps the current one. */
  tab: Tab | null;
  /** How the camera moves: frame the risk ring round the pin, fly to the
   * place, or leave it (a species frames its own finds). */
  camera: "ring" | "place" | "none";
  /** What gets keyboard focus afterwards. */
  focus: "tabpanel" | "tab" | "species";
}

/** Where each way in lands (main.ts does the landing). */
export function landingTarget(landing: Landing): LandingTarget {
  switch (landing.kind) {
    case "risk":
      return { tab: "risiko", camera: "ring", focus: "tabpanel" };
    case "beach":
      return { tab: "arter", camera: "place", focus: "tabpanel" };
    case "species":
      return { tab: "arter", camera: "none", focus: "species" };
    case "guide":
      return { tab: "guide", camera: "none", focus: "tabpanel" };
    case "map":
      return { tab: null, camera: "none", focus: "tab" };
  }
}

/** A tap on the map while the start screen is open: from the home view it is
 * "Kan jeg sanke her?" for that spot (risk first); in a place step it answers
 * that step; the species step asks for a species, not a place. */
export function mapTapLanding(view: StartView, flow: PlaceFlow | null): PlaceFlow | null {
  if (view === "home") return "risk";
  if (view === "place") return flow ?? "risk";
  return null;
}

/** What Escape (and the step's "Forside" button) does: a step goes back to
 * the home view, the home view to the map. */
export function escapeFrom(view: StartView): "home" | "map" {
  return view === "home" ? "map" : "home";
}

// --- the browser history (nav.ts) --------------------------------------------

export function toStartSnap(view: StartView | null, flow: PlaceFlow | null): StartSnap {
  if (view === null) return null;
  if (view === "place") return flow === "beach" ? "place-beach" : "place-risk";
  return view;
}

export function fromStartSnap(snap: Exclude<StartSnap, null>): {
  view: StartView;
  flow: PlaceFlow | null;
} {
  if (snap === "place-risk") return { view: "place", flow: "risk" };
  if (snap === "place-beach") return { view: "place", flow: "beach" };
  return { view: snap, flow: null };
}

// --- "my location" ----------------------------------------------------------

export type LocateResult = "ok" | "denied" | "unavailable";

/** What is known, without asking, about the position: "denied" when the
 * browser says the site may not have it (the Permissions API), else "offer". */
export type LocateStance = "offer" | "denied";

/** From the Permissions API's state for geolocation. Only a known refusal
 * changes anything: "granted", "prompt", a browser without the API (null)
 * and any state not known today all leave the place step as it is. */
export function locateStance(permission: string | null | undefined): LocateStance {
  return permission === "denied" ? "denied" : "offer";
}

/** Said under "Brug min placering" from the start when the browser has
 * already refused: the same words as after a refused press (locate.ts). */
export const LOCATE_DENIED_UPFRONT = `${LOCATION_DENIED_LEAD} ${LOCATION_ENABLE_HINT}.`;

/** What the place step says when the position does not come: how to get it
 * back (the main map's words, locate.ts), and the search as the next step.
 * The map tap is the hint under the search field, always shown in this step. */
export function locateMessage(
  result: Exclude<LocateResult, "ok"> | "slow",
  verb: "tryk" | "klik",
): string {
  const search = "søg efter et sted i stedet.";
  switch (result) {
    case "denied":
      return `${LOCATION_DENIED_LEAD} ${LOCATION_ENABLE_HINT} – eller ${search}`;
    case "unavailable":
      return `Vi kunne ikke finde din placering. Tjek, at placering er slået til, og prøv igen – eller ${search}`;
    case "slow":
      return `Det tager længere end ventet. Søg en by eller en strand i stedet – eller zoom ind, og ${verb} på kysten.`;
  }
}

// --- the species picker ------------------------------------------------------

export interface PickerGroup<T> {
  group: string;
  label: string;
  species: T[];
}

/**
 * The species by group (brown, red, green algae, as the species list has
 * them; anything else last), alphabetical by the name shown within each.
 * Empty groups are left out.
 */
export function pickerGroups<
  T extends Pick<SpeciesSummary, "group" | "danish_name" | "scientific_name">,
>(species: readonly T[]): PickerGroup<T>[] {
  const known: readonly string[] = GROUPS;
  const order = [
    ...GROUPS,
    ...new Set(species.map((s) => s.group).filter((g) => !known.includes(g))),
  ];
  const byName = (a: T, b: T): number => shownName(a).localeCompare(shownName(b), "da");
  return order
    .map((group) => ({
      group,
      label: GROUP_PLURAL[group] ?? "Andre",
      species: species.filter((s) => s.group === group).sort(byName),
    }))
    .filter((g) => g.species.length > 0);
}
