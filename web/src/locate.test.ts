import { describe, expect, it } from "vitest";

import {
  createLocateGate,
  locateErrorMessage,
  LOCATION_DENIED_MESSAGE,
  LOCATION_FAILED_MESSAGE,
  watchLocatePermission,
} from "./locate";

// From Svampekortet (624fb8b, web/src/locate.test.ts), plus the messages.
describe("createLocateGate", () => {
  it("lets the answer to a request set the pin, once", () => {
    const gate = createLocateGate();
    gate.asked();
    expect(gate.accept()).toBe(true);
    // a further position (a stray or repeated fix) does not move the pin
    expect(gate.accept()).toBe(false);
  });

  it("ignores a position nobody asked for", () => {
    expect(createLocateGate().accept()).toBe(false);
  });

  it("drops an answer still on its way when the user chose a spot meanwhile", () => {
    const gate = createLocateGate();
    gate.asked();
    gate.superseded(); // a tap on the map, an address, a shared link
    expect(gate.accept()).toBe(false);
  });

  it("answers again after a new request", () => {
    const gate = createLocateGate();
    gate.asked();
    gate.accept();
    gate.superseded();
    gate.asked();
    expect(gate.accept()).toBe(true);
  });
});

describe("locateErrorMessage", () => {
  it("tells a refusal from a failed fix", () => {
    expect(locateErrorMessage(1)).toBe(LOCATION_DENIED_MESSAGE);
    expect(locateErrorMessage(2)).toBe(LOCATION_FAILED_MESSAGE);
    expect(locateErrorMessage(3)).toBe(LOCATION_FAILED_MESSAGE);
    expect(LOCATION_DENIED_MESSAGE).toMatch(/indstillinger/);
    expect(LOCATION_DENIED_MESSAGE).toBe(
      "Placering er slået fra for siden. Slå den til i browserens eller enhedens indstillinger, eller zoom ind, og tryk på kysten for at sætte en nål.",
    );
  });
});

describe("watchLocatePermission", () => {
  type Query = (d: PermissionDescriptor) => Promise<PermissionStatus>;
  const status = (state: string): PermissionStatus =>
    ({ state, onchange: null }) as unknown as PermissionStatus;
  const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

  it("reports the state, asking for geolocation only", async () => {
    const seen: string[] = [];
    const names: string[] = [];
    const query: Query = (d) => {
      names.push(d.name);
      return Promise.resolve(status("denied"));
    };
    watchLocatePermission((s) => seen.push(s), { permissions: { query } });
    await flush();
    expect(names).toEqual(["geolocation"]);
    expect(seen).toEqual(["denied"]);
  });

  it("reports a change (the site is allowed again in the settings)", async () => {
    const seen: string[] = [];
    const st = status("denied") as { state: string; onchange: (() => void) | null };
    const query: Query = () => Promise.resolve(st as unknown as PermissionStatus);
    watchLocatePermission((s) => seen.push(s), { permissions: { query } });
    await flush();
    st.state = "granted";
    st.onchange?.();
    expect(seen).toEqual(["denied", "granted"]);
  });

  it("reports nothing without the Permissions API, or when it refuses the question", async () => {
    const seen: string[] = [];
    const report = (s: string): void => void seen.push(s);
    watchLocatePermission(report, {});
    watchLocatePermission(report, undefined);
    // older Safari: rejects, or throws, for a name it does not know
    watchLocatePermission(report, {
      permissions: { query: () => Promise.reject(new TypeError("unknown")) },
    });
    watchLocatePermission(report, {
      permissions: {
        query: () => {
          throw new TypeError("unknown");
        },
      },
    });
    await flush();
    expect(seen).toEqual([]);
  });
});
