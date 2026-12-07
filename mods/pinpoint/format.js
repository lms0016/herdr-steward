// Pure string helpers for pinpoint. No "herdr" or "gpui-*" imports, so Node can
// load this file directly in tests.

const two = (n) => String(n).padStart(2, "0");

// Local time, the clock the person sees: 2026-01-02-030405.png
export function shotName(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}-` +
    `${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}.png`;
}

// `herdr-app status` JSON -> what the locator needs. pinpoint is always open
// while status runs, so it is left out of the overlays.
export function parseStatus(stdout) {
  try {
    const s = JSON.parse(stdout);
    const overlays = Array.isArray(s.overlays) ? s.overlays.map(String).filter((o) => o !== "pinpoint") : [];
    return { layout: typeof s.layout === "string" ? s.layout : "unknown", overlays };
  } catch {
    return { layout: "unknown", overlays: [] };
  }
}

// Positions are window px (zoom applied); layout files are unzoomed px, hence zoom.
export function locatorText({ layout, x, y, width, height, zoom, overlays, shot }) {
  const list = overlays.length ? overlays.join(",") : "none";
  return `[pinpoint] layout=${layout} | at=(${Math.round(x)},${Math.round(y)}) | ` +
    `window=${Math.round(width)}x${Math.round(height)} | zoom=${Number(Number(zoom).toFixed(2))} | overlays=${list}\n` +
    `shot=${shot}`;
}

// Anything open besides toasts (pinpoint is already left out by parseStatus)
// means pinpoint must stack above it as a dialog, or clicks go to it instead.
export function needsDialog(overlays) {
  return overlays.some((o) => o !== "toast");
}
