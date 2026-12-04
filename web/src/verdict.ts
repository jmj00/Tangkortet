// The combined traffic light (ADR-0005): a supplement to the list of factors,
// asked for by the expert so inexperienced foragers get a summary while
// experienced ones can see exactly why. Rules are data (verdict-rules.json),
// shown in the app and on the expert review page. The expert reviewed them in
// round 2 (status "gennemgaaet"); his stream-mouth rule uses live watercourse data.
//
// Green never means "safe": it means none of the rules matched the mapped data.
//
// A rule whose data is missing is one of two things, never mixed up:
// - unchecked: its source failed or is unavailable (an error, a timeout,
//   offline, no station). Green is not said while a red rule is unchecked
//   ("Kan ikke vurderes" instead), and a green that stands with a yellow rule
//   unchecked says so on the light itself ("data mangler").
// - pending: its source is still out (the slow small-stream query, which the
//   light does not wait for). Counted as not matched so far, said under the
//   light ("Tjekker også mindre vandløb…"), and never called unchecked.

import { formatDistance } from "./geo";
import type { GroupKey, RiskItem } from "./risk";
import rulesFile from "./verdict-rules.json";

export type Level = "red" | "yellow" | "green" | "unknown";

export interface Rule {
  id: string;
  level: "red" | "yellow";
  type: "nearby" | "soil_v2" | "rain" | "stream";
  text: string;
  groups?: string[];
  within_m?: number;
  kind_contains?: string;
  kinds?: string[];
  needs_rain?: boolean;
}

export interface RulesFile {
  status: string;
  version: string;
  rain_mm_48h: number;
  rules: Rule[];
}

export const RULES = rulesFile as RulesFile;

export interface VerdictInput {
  /** null = the grid cells failed to load. */
  items: RiskItem[] | null;
  /** mm in the last 48 h; null = unknown (DMI failed or no station). */
  rain48: number | null;
  /** V2 sites within 1 km; null = unknown. */
  soilV2: number | null;
  /** Watercourses within 200 m found so far (live.ts); null = the named
   * query failed, so nothing is known. */
  streams: { names: string[]; unnamed: number } | null;
  /** The small-stream query (live.ts querySmallStreams), which `streams`
   * includes only once it has answered: "pending" while it is out, "failed"
   * when it gave no answer. Without one of those, "none found" is not known
   * for the small watercourses. Default "ok". */
  smallStreams?: "ok" | "pending" | "failed";
}

export interface Reason {
  rule: Rule;
  /** e.g. "nærmeste: BK34U, 300 m" */
  evidence: string;
}

export interface Verdict {
  level: Level;
  reasons: Reason[];
  /** Rules that could not be checked because their data failed or is
   * unavailable. Never a rule whose data is still loading (see `pending`). */
  unchecked: Rule[];
  /** Rules whose data is still loading: not matched so far, may still match. */
  pending: Rule[];
  /** A green that stands although some (yellow) rules are unchecked: shown
   * as green with "data mangler", never as a plain green. */
  incomplete: boolean;
  /** Why the level is "unknown": the mapped sources did not load, or a red
   * rule is unchecked and nothing else matched. */
  unknownBecause?: "sources" | "unchecked";
}

function matches(rule: Rule, item: RiskItem): boolean {
  if (!rule.groups?.includes(item.group as GroupKey)) return false;
  if (item.distanceM > (rule.within_m ?? 0)) return false;
  if (rule.kind_contains && !(item.kind ?? "").includes(rule.kind_contains)) return false;
  if (rule.kinds && !rule.kinds.includes(item.kind ?? "")) return false;
  return true;
}

function streamEvidence(s: { names: string[]; unnamed: number }): string {
  const parts = [...s.names];
  if (s.unnamed) parts.push("et mindre beskyttet vandløb");
  return parts.join(", ");
}

const mm = (v: number) => `${String(Math.round(v * 10) / 10).replace(".", ",")} mm`;

export function evaluate(input: VerdictInput, file: RulesFile = RULES): Verdict {
  if (input.items === null)
    return {
      level: "unknown",
      reasons: [],
      unchecked: file.rules,
      pending: [],
      incomplete: false,
      unknownBecause: "sources",
    };
  const reasons: Reason[] = [];
  const unchecked: Rule[] = [];
  const pending: Rule[] = [];
  const small = input.smallStreams ?? "ok";
  const rainy = input.rain48 !== null && input.rain48 >= file.rain_mm_48h;

  for (const rule of file.rules) {
    if (rule.type === "rain" || rule.needs_rain) {
      if (input.rain48 === null) {
        unchecked.push(rule);
        continue;
      }
      if (!rainy) continue;
    }
    if (rule.type === "rain") {
      reasons.push({ rule, evidence: `${mm(input.rain48 as number)} de seneste 48 timer` });
    } else if (rule.type === "stream") {
      if (input.streams === null) unchecked.push(rule);
      else if (input.streams.names.length + input.streams.unnamed > 0)
        reasons.push({ rule, evidence: streamEvidence(input.streams) });
      // none found, but the small watercourses are not known: a failed query
      // is not "none", and one still out is not "failed"
      else if (small === "failed") unchecked.push(rule);
      else if (small === "pending") pending.push(rule);
    } else if (rule.type === "soil_v2") {
      if (input.soilV2 === null) unchecked.push(rule);
      else if (input.soilV2 > 0)
        reasons.push({ rule, evidence: `${input.soilV2} grund${input.soilV2 > 1 ? "e" : ""}` });
    } else {
      const hits = input.items
        .filter((i) => matches(rule, i))
        .sort((a, b) => a.distanceM - b.distanceM);
      if (hits.length) {
        const n = hits[0];
        const more = hits.length > 1 ? ` (+${hits.length - 1} flere)` : "";
        reasons.push({
          rule,
          evidence: `nærmeste: ${n.title}, ${formatDistance(n.distanceM)}${more}`,
        });
      }
    }
  }

  // A rule satisfied at red also satisfies its yellow sibling (e.g. an overflow
  // at 300 m, or a stream mouth after rain); show each finding once, at its most
  // severe level.
  const red = reasons.filter((r) => r.rule.level === "red").map((r) => r.rule);
  const redGroups = new Set(red.flatMap((r) => r.groups ?? []));
  const redStream = red.some((r) => r.type === "stream");
  const shown = reasons.filter((r) => {
    if (r.rule.level === "red") return true;
    if (r.rule.type === "stream") return !redStream;
    if (r.rule.type !== "nearby") return true;
    return !(r.rule.groups ?? []).every((g) => redGroups.has(g));
  });

  const matched: Level = shown.some((r) => r.rule.level === "red")
    ? "red"
    : shown.length
      ? "yellow"
      : "green";
  // Red and yellow stand as they are: what matched is known, and the note
  // lists what could not be checked. Green is only "nothing matched", so it
  // is not said while a rule that could make the place red is unchecked.
  if (matched === "green" && unchecked.some((r) => r.level === "red"))
    return {
      level: "unknown",
      reasons: shown,
      unchecked,
      pending,
      incomplete: false,
      unknownBecause: "unchecked",
    };
  return {
    level: matched,
    reasons: shown,
    unchecked,
    pending,
    incomplete: matched === "green" && unchecked.length > 0,
  };
}

export const LEVEL_TEXT: Record<Level, { title: string; text: string }> = {
  red: {
    title: "Rød – høj risiko",
    text: "Vi fraråder at sanke her.",
  },
  yellow: {
    title: "Gul – vær opmærksom",
    text: "Der er kendte risikokilder i nærheden. Se hvorfor, og vurder selv.",
  },
  green: {
    title: "Grøn – få kendte risikokilder",
    text: "Ingen af reglerne slår ud på de kortlagte data. Det er ingen garanti.",
  },
  unknown: {
    title: "Kan ikke vurderes",
    text: "De kortlagte kilder kunne ikke hentes.",
  },
};

/** Green with some rules unchecked: the same light, never the plain claim
 * that no rule matches. New wording, shown as "Foreløbig" (riskpanel.ts). */
export const GREEN_INCOMPLETE_TEXT = {
  title: LEVEL_TEXT.green.title,
  text: "Ingen af de tjekkede regler slår ud – nogle kunne ikke tjekkes. Det er ingen garanti.",
};

/** No verdict because a red rule is unchecked. New wording, "Foreløbig". */
export const UNKNOWN_UNCHECKED_TEXT = {
  title: "Kan ikke vurderes – ikke alle kilder kunne tjekkes",
  text: "Mindst én regel, der kan give rød, kunne ikke tjekkes.",
};

/** What the pill adds to a green that stands with rules unchecked. */
export const DATA_MISSING = "· data mangler";

/** The card's heading and line for a verdict; `provisional`: wording the
 * expert has not seen yet, shown with the "Foreløbig" badge. */
export function verdictWords(v: Verdict): { title: string; text: string; provisional: boolean } {
  if (v.level === "green" && v.incomplete) return { ...GREEN_INCOMPLETE_TEXT, provisional: true };
  if (v.level === "unknown" && v.unknownBecause === "unchecked")
    return { ...UNKNOWN_UNCHECKED_TEXT, provisional: true };
  return { ...LEVEL_TEXT[v.level], provisional: false };
}
