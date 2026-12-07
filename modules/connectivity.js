// Browser connectivity describes the network interface, not Internet reachability.
export const CONNECTIVITY_TIMEOUT_MS = 4000;
let unreachable = false;
let initialized = false;
/** @type {Promise<void> | undefined} */
let pendingCheck;
export function isAppOnline() {
  return navigator.onLine && !unreachable;
}
export function reportConnectivity(reachable) {
  const previous = isAppOnline();
  unreachable = !reachable;
  if (previous !== isAppOnline())
    window.dispatchEvent(new Event("boxthislap:connectivity"));
}
export function isConnectionFailure(error) {
  return (
    !error?.status &&
    (error instanceof TypeError ||
      error?.name === "TimeoutError" ||
      error?.name === "NetworkError")
  );
}
export async function withConnectionDeadline(loader) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(loader),
      new Promise((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new DOMException(
                "Connection too slow. Using offline mode.",
                "TimeoutError",
              ),
            ),
          CONNECTIVITY_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
// One failing data endpoint does not establish that the site is unreachable.
export async function checkConnectivity() {
  if (!navigator.onLine) {
    // The app may have opened offline without receiving an offline event.
    // Keep it offline until the site responds so recovery refreshes cached data.
    reportConnectivity(false);
    return;
  }
  if (document.visibilityState === "hidden") return;
  if (pendingCheck) return pendingCheck;

  pendingCheck = probeConnectivity().finally(() => {
    pendingCheck = undefined;
  });
  return pendingCheck;
}
async function probeConnectivity() {
  const controller = new AbortController();
  try {
    // This URL is not handled by the service worker's cache fallback.
    const url = new URL("manifest.webmanifest", document.baseURI);
    url.searchParams.set("connectivity", String(Date.now()));
    await withConnectionDeadline(async () => {
      const response = await fetch(url, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) return; // HTTP errors do not establish a network outage.
      const manifest = await response.json();
      if (manifest.name) reportConnectivity(true);
    });
  } catch (error) {
    if (isConnectionFailure(error)) reportConnectivity(false);
  } finally {
    controller.abort();
  }
}
export function initializeConnectivity() {
  if (initialized) return;
  initialized = true;
  window.addEventListener("online", checkConnectivity);
  window.addEventListener("offline", () => reportConnectivity(false));
  document.addEventListener("visibilitychange", checkConnectivity);
  navigator.connection?.addEventListener("change", checkConnectivity);
  setInterval(checkConnectivity, 15000);
  void checkConnectivity();
}
