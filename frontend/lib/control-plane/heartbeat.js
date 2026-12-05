const HEARTBEAT_URL = "https://www.cinchpos.in/api/admin/heartbeat";
const DEVICE_ID_KEY = "cinchpos-control-plane-device-id";
const HEARTBEAT_INTERVAL_MS = 10 * 60 * 1000;

function getDeviceId() {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const next = `cpd_${crypto.randomUUID()}`;
    window.localStorage.setItem(DEVICE_ID_KEY, next);
    return next;
  } catch {
    return "";
  }
}

function sendHeartbeat(payload) {
  fetch(HEARTBEAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    cache: "no-store",
    keepalive: true
  }).catch(() => {
    // Monitoring must never interrupt local billing or offline work.
  });
}

export function startDeviceHeartbeat({ businessId, businessName, appVersion }) {
  if (typeof window === "undefined") return () => {};
  const deviceId = getDeviceId();
  if (!deviceId) return () => {};
  const payload = {
    deviceId,
    // A first check-in must work before account login so the owner can see a
    // newly installed, running desktop. Account sign-in later enriches it.
    businessId: businessId || "local-workspace",
    businessName: businessName || "Local CinchPOS workspace",
    appVersion: appVersion || "unknown",
    platform: navigator.userAgent || navigator.platform || "desktop"
  };
  sendHeartbeat(payload);
  const timer = window.setInterval(() => sendHeartbeat(payload), HEARTBEAT_INTERVAL_MS);
  return () => window.clearInterval(timer);
}
