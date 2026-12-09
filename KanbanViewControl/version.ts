/**
 * Central version/build information for KanbanViewControl.
 *
 * IMPORTANT for every change that is to be deployed:
 *  1. Raise BUILD_NUMBER by 1 (monotonic; used to check the build in the browser console).
 *  2. Set BUILD_DESCRIPTION to the step just implemented.
 *  3. Align <control version="..."> in ControlManifest.Input.xml (cache busting in Dataverse).
 *
 * When the control loads, the line is logged once to the console, e.g.:
 *   🗂️ KanbanViewControl v1.7.2 (build 1) — build/version logging introduced
 */

/** Semantic version: must match ControlManifest.Input.xml. */
export const CONTROL_VERSION = "1.7.29";

/** Monotonic build number. Raise by 1 for every step implemented. */
export const BUILD_NUMBER = 27;

/** Short description of the step just implemented (shown in the console log). */
export const BUILD_DESCRIPTION = "Search box position, record limit notice, BPF stage cache, pt-PT strings";

/** Formatierte Build-Kennung, z. B. "v1.7.2 (build 1)". */
export const BUILD_LABEL = `v${CONTROL_VERSION} (build ${BUILD_NUMBER})`;

let alreadyLogged = false;

/**
 * Logs the current build information exactly once per page load to the browser console.
 * Repeated calls (e.g. on every updateView) are ignored.
 */
export function logBuildInfo(): void {
  if (alreadyLogged) return;
  alreadyLogged = true;
  // eslint-disable-next-line no-console
  console.info(
    `%c🗂️ KanbanViewControl ${BUILD_LABEL}%c — ${BUILD_DESCRIPTION}`,
    "font-weight:bold;color:#0b6a0b",
    "color:inherit"
  );
}
