import { describe, expect, it } from "vitest";

import type { RiskItem } from "./risk";
import { STREAM_RADIUS_M } from "./live";
import {
  evaluate,
  GREEN_INCOMPLETE_TEXT,
  LEVEL_TEXT,
  RULES,
  UNKNOWN_UNCHECKED_TEXT,
  verdictWords,
} from "./verdict";

const NONE = { names: [], unnamed: 0 };

function item(group: RiskItem["group"], distanceM: number, kind?: string): RiskItem {
  return { group, distanceM, kind, lon: 0, lat: 0, title: `${group}-${distanceM}`, detail: "" };
}

const ids = (v: ReturnType<typeof evaluate>) => v.reasons.map((r) => r.rule.id);

describe("traffic light", () => {
  it("is green when nothing matches, and says what it could not check", () => {
    const v = evaluate({ items: [item("overloeb", 5000)], rain48: 2, soilV2: 0, streams: NONE });
    expect(v.level).toBe("green");
    expect(v.reasons).toEqual([]);
    expect(v.unchecked).toEqual([]);
  });

  it("is red for an overflow at 300 m after heavy rain, listed once", () => {
    const v = evaluate({ items: [item("overloeb", 300)], rain48: 13.6, soilV2: 0, streams: NONE });
    expect(v.level).toBe("red");
    expect(ids(v)).toEqual(["overloeb_regn", "regn"]);
    expect(v.reasons[0].evidence).toBe("nærmeste: overloeb-300, 300 m");
  });

  it("is only yellow for the same overflow in dry weather", () => {
    const v = evaluate({ items: [item("overloeb", 300)], rain48: 1, soilV2: 0, streams: NONE });
    expect(v.level).toBe("yellow");
    expect(ids(v)).toEqual(["overloeb"]);
  });

  it("tells commercial harbours from marinas", () => {
    const marina = evaluate({
      items: [item("havne", 400, "Lystbådehavn")],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
    });
    expect(marina.level).toBe("yellow");
    const port = evaluate({
      items: [item("havne", 400, "Erhvervshavn og lystbådehavn")],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
    });
    expect(port.level).toBe("red");
    expect(ids(port)).toEqual(["erhvervshavn_naer"]);
  });

  it("matches bathing water by EU class and dumping sites by status", () => {
    const v = evaluate({
      items: [
        item("badevand", 800, "1"),
        item("badevand", 900, "4"),
        item("klapplads", 0, "nedlagt"),
      ],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
    });
    expect(v.level).toBe("yellow");
    expect(ids(v)).toEqual(["klapplads", "badevand_daarlig"]);
  });

  it("counts V2 soil sites and reports missing live data as unchecked", () => {
    const v = evaluate({ items: [], rain48: null, soilV2: 2, streams: NONE });
    expect(v.level).toBe("yellow");
    expect(v.reasons[0].evidence).toBe("2 grunde");
    expect(v.unchecked.map((r) => r.id)).toEqual(["overloeb_regn", "vandloeb_regn", "regn"]);
  });

  it("cannot judge without the mapped sources", () => {
    expect(evaluate({ items: null, rain48: 0, soilV2: 0, streams: NONE }).level).toBe("unknown");
  });

  it("has a unique id and a Danish text for every rule", () => {
    const all = RULES.rules.map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
    for (const r of RULES.rules) expect(r.text.length).toBeGreaterThan(10);
  });

  it("follows the expert's stream-mouth rule: yellow, red after rain, shown once", () => {
    const aa = { names: ["Århus Å"], unnamed: 0 };
    const dry = evaluate({ items: [], rain48: 2, soilV2: 0, streams: aa });
    expect(dry.level).toBe("yellow");
    expect(ids(dry)).toEqual(["vandloeb"]);
    expect(dry.reasons[0].evidence).toBe("Århus Å");
    const wet = evaluate({ items: [], rain48: 12, soilV2: 0, streams: aa });
    expect(wet.level).toBe("red");
    expect(ids(wet)).toEqual(["vandloeb_regn", "regn"]);
  });

  it("names an unnamed small watercourse and reports a failed stream query", () => {
    const small = evaluate({ items: [], rain48: 0, soilV2: 0, streams: { names: [], unnamed: 1 } });
    expect(small.reasons[0].evidence).toBe("et mindre beskyttet vandløb");
    const failed = evaluate({ items: [], rain48: 0, soilV2: 0, streams: null });
    expect(failed.level).toBe("green");
    // Dry weather: the after-rain rule cannot match anyway, so only this one is open.
    expect(failed.unchecked.map((r) => r.id)).toEqual(["vandloeb"]);
  });

  it("uses the expert's round-2 distances", () => {
    const byId = Object.fromEntries(RULES.rules.map((r) => [r.id, r]));
    expect(byId.overloeb.within_m).toBe(2000);
    expect(byId.klapplads_aktiv.within_m).toBe(500);
    for (const r of RULES.rules.filter((r) => r.type === "stream")) {
      expect(r.within_m).toBe(STREAM_RADIUS_M);
    }
  });
});

describe("the traffic light with missing data", () => {
  const unchecked = (v: ReturnType<typeof evaluate>) => v.unchecked.map((r) => r.id);
  const pending = (v: ReturnType<typeof evaluate>) => v.pending.map((r) => r.id);

  it("is not green while a red rule is unchecked: it cannot be judged", () => {
    // the rain did not come (DMI failed, offline, no station): both after-rain
    // red rules are open
    const v = evaluate({ items: [], rain48: null, soilV2: 0, streams: NONE });
    expect(v.level).toBe("unknown");
    expect(v.unknownBecause).toBe("unchecked");
    expect(v.incomplete).toBe(false);
    expect(unchecked(v)).toEqual(["overloeb_regn", "vandloeb_regn", "regn"]);
    expect(v.unchecked.some((r) => r.level === "red")).toBe(true);
    const words = verdictWords(v);
    expect(words.title).toBe("Kan ikke vurderes – ikke alle kilder kunne tjekkes");
    expect(words).toMatchObject({ ...UNKNOWN_UNCHECKED_TEXT, provisional: true });
  });

  it("is the same when every live source failed", () => {
    const v = evaluate({ items: [], rain48: null, soilV2: null, streams: null });
    expect(v.level).toBe("unknown");
    expect(unchecked(v)).toEqual(["overloeb_regn", "vandloeb_regn", "vandloeb", "jord_v2", "regn"]);
  });

  it("keeps the old words when the mapped sources themselves are missing", () => {
    const v = evaluate({ items: null, rain48: 0, soilV2: 0, streams: NONE });
    expect(v.level).toBe("unknown");
    expect(v.unknownBecause).toBe("sources");
    expect(verdictWords(v)).toEqual({ ...LEVEL_TEXT.unknown, provisional: false });
  });

  it("stays green with only yellow rules unchecked, and says so", () => {
    for (const input of [
      { items: [], rain48: 0, soilV2: null, streams: NONE }, // the soil query failed
      { items: [], rain48: 0, soilV2: 0, streams: null }, // the named-stream query failed
    ]) {
      const v = evaluate(input);
      expect(v.level).toBe("green");
      expect(v.incomplete).toBe(true);
      expect(v.unchecked.length).toBeGreaterThan(0);
      expect(v.unchecked.every((r) => r.level === "yellow")).toBe(true);
      const words = verdictWords(v);
      expect(words).toMatchObject({ ...GREEN_INCOMPLETE_TEXT, provisional: true });
      expect(words.text).toBe(
        "Ingen af de tjekkede regler slår ud – nogle kunne ikke tjekkes. Det er ingen garanti.",
      );
      // never the unqualified claim
      expect(words.text).not.toContain("Ingen af reglerne slår ud");
    }
  });

  it("is a plain green only when every rule was checked", () => {
    const v = evaluate({ items: [], rain48: 0, soilV2: 0, streams: NONE });
    expect(v).toMatchObject({ level: "green", incomplete: false, unchecked: [], pending: [] });
    expect(verdictWords(v)).toEqual({ ...LEVEL_TEXT.green, provisional: false });
  });

  it("keeps red and yellow as they are with rules unchecked", () => {
    const red = evaluate({
      items: [item("havne", 400, "Erhvervshavn")],
      rain48: null,
      soilV2: null,
      streams: null,
    });
    expect(red.level).toBe("red");
    expect(red.incomplete).toBe(false);
    expect(ids(red)).toEqual(["erhvervshavn_naer"]);
    expect(unchecked(red)).toContain("overloeb_regn");
    expect(verdictWords(red)).toEqual({ ...LEVEL_TEXT.red, provisional: false });

    const yellow = evaluate({ items: [], rain48: null, soilV2: 2, streams: null });
    expect(yellow.level).toBe("yellow");
    expect(yellow.incomplete).toBe(false);
    expect(unchecked(yellow)).toEqual(["overloeb_regn", "vandloeb_regn", "vandloeb", "regn"]);
    expect(verdictWords(yellow)).toEqual({ ...LEVEL_TEXT.yellow, provisional: false });
  });

  it("counts a failed small-stream query as unchecked, not as none found", () => {
    const dry = evaluate({
      items: [],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
      smallStreams: "failed",
    });
    expect(dry.level).toBe("green");
    expect(dry.incomplete).toBe(true);
    // dry weather: the after-rain rule cannot match anyway
    expect(unchecked(dry)).toEqual(["vandloeb"]);
    // after rain both stream rules are open (the rain rule itself makes it yellow)
    const wet = evaluate({
      items: [],
      rain48: 12,
      soilV2: 0,
      streams: NONE,
      smallStreams: "failed",
    });
    expect(wet.level).toBe("yellow");
    expect(unchecked(wet)).toEqual(["vandloeb_regn", "vandloeb"]);
    // with the rain unknown too, a red rule is open: no green
    const noRain = evaluate({
      items: [],
      rain48: null,
      soilV2: 0,
      streams: NONE,
      smallStreams: "failed",
    });
    expect(noRain.level).toBe("unknown");
    expect(unchecked(noRain)).toContain("vandloeb");
  });

  it("does not need the small streams once a named watercourse is found", () => {
    const v = evaluate({
      items: [],
      rain48: 0,
      soilV2: 0,
      streams: { names: ["Århus Å"], unnamed: 0 },
      smallStreams: "failed",
    });
    expect(v.level).toBe("yellow");
    expect(ids(v)).toEqual(["vandloeb"]);
    expect(v.unchecked).toEqual([]);
  });

  it("never calls a source that is still loading unchecked", () => {
    const loading = evaluate({
      items: [],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
      smallStreams: "pending",
    });
    // as before the slow query answers: green, with the rule listed as pending
    expect(loading.level).toBe("green");
    expect(loading.incomplete).toBe(false);
    expect(loading.unchecked).toEqual([]);
    expect(pending(loading)).toEqual(["vandloeb"]);
    expect(verdictWords(loading)).toEqual({ ...LEVEL_TEXT.green, provisional: false });

    const failed = evaluate({
      items: [],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
      smallStreams: "failed",
    });
    expect(failed.pending).toEqual([]);
    expect(unchecked(failed)).toEqual(["vandloeb"]);

    const answered = evaluate({
      items: [],
      rain48: 0,
      soilV2: 0,
      streams: NONE,
      smallStreams: "ok",
    });
    expect(answered).toMatchObject({
      level: "green",
      incomplete: false,
      unchecked: [],
      pending: [],
    });
  });

  it("never shows green while a red rule is still loading", () => {
    // the only rule that can be pending and red needs rain, and rain is yellow itself
    const v = evaluate({
      items: [],
      rain48: 12,
      soilV2: 0,
      streams: NONE,
      smallStreams: "pending",
    });
    expect(v.level).toBe("yellow");
    expect(pending(v)).toEqual(["vandloeb_regn", "vandloeb"]);
    expect(v.unchecked).toEqual([]);
  });
});
