// "My location" as a single answer, not a mode. Ported from Svampekortet
// (624fb8b, web/src/locate.ts; the fix was its PR #5).
//
// MapLibre's GeolocateControl with `trackUserLocation: true` keeps a GPS
// watch running and re-fires "geolocate" on every update. Any camera move it
// did not make itself puts it in a "background" state in which the watch goes
// on, so a pin the user tapped elsewhere was put straight back on their own
// position by the next GPS update.
//
// The button is now one of our own (locatecontrol.ts): each press asks for one
// position with getCurrentPosition, never a watch, shows it as a dot and moves
// nothing. This module decides what that one answer may do: set the pin and
// frame it, unless the user has chosen a spot of their own since asking (a
// slow cold-start fix must neither undo a tap nor take the view away from it).

export interface LocateGate {
  /** A position was asked for (the button). */
  asked(): void;
  /** The user chose a spot themselves (a tap, an address, a shared link): an
   * answer still on its way no longer sets the pin. */
  superseded(): void;
  /** A position arrived: whether it should set the pin. Only the first
   * answer to a request does. */
  accept(): boolean;
}

export function createLocateGate(): LocateGate {
  let waiting = false;
  return {
    asked() {
      waiting = true;
    },
    superseded() {
      waiting = false;
    },
    accept() {
      if (!waiting) return false;
      waiting = false;
      return true;
    },
  };
}

/** How to get the position back after a refusal; the start screen says it too
 * (startstate.ts locateMessage). */
export const LOCATION_DENIED_LEAD = "Placering er slået fra for siden.";
export const LOCATION_ENABLE_HINT = "Slå den til i browserens eller enhedens indstillinger";

/** Said when the browser refuses (permission denied): otherwise the button
 * would just do nothing. */
export const LOCATION_DENIED_MESSAGE = `${LOCATION_DENIED_LEAD} ${LOCATION_ENABLE_HINT}, eller zoom ind, og tryk på kysten for at sætte en nål.`;

/** Said when the position could not be found (no fix, or it took too long). */
export const LOCATION_FAILED_MESSAGE =
  "Kunne ikke finde din placering. Prøv igen, eller zoom ind, og tryk på kysten for at sætte en nål.";

/** Said when the browser has no geolocation at all. */
export const LOCATION_UNSUPPORTED_MESSAGE =
  "Din browser kan ikke oplyse din placering. Zoom ind, og tryk på kysten for at sætte en nål.";

/** The message for a failed request, by GeolocationPositionError code. */
export function locateErrorMessage(code: number): string {
  return code === 1 ? LOCATION_DENIED_MESSAGE : LOCATION_FAILED_MESSAGE;
}

/** The Permissions API's word on geolocation, now and whenever it changes
 * (the user allows or blocks the site in the browser's settings). Asking this
 * never shows the permission prompt. Where the API is missing or does not
 * know "geolocation" (older Safari), nothing is reported and the app behaves
 * as if it had not asked. */
export function watchLocatePermission(
  report: (state: string) => void,
  nav: { permissions?: Pick<Permissions, "query"> } | undefined = globalThis.navigator,
): void {
  try {
    const asked = nav?.permissions?.query({ name: "geolocation" });
    if (!asked) return;
    asked.then(
      (status) => {
        report(status.state);
        status.onchange = () => report(status.state);
      },
      () => {},
    );
  } catch {
    // an old browser that throws on an unknown permission name
  }
}
