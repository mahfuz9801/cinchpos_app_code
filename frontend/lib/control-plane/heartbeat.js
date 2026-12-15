// CinchPOS Desktop Telemetry & Real-Time Presence
const FIRESTORE_API_KEY = "AIzaSyAr1rDnzw1X10-C2rjAqG-RX750bCASToA";
const FIRESTORE_DEVICE_URL = "https://firestore.googleapis.com/v1/projects/cinchpos-web/databases/(default)/documents/devices";
const BACKUP_HEARTBEAT_URL = "https://cinchpos-vercel-frontend.vercel.app/api/admin/heartbeat";
const DEVICE_ID_KEY = "cinchpos-control-plane-device-id";
const HEARTBEAT_INTERVAL_MS = 45 * 1000; // 45 seconds for true real-time presence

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

function detectPlatformLabel() {
  if (typeof navigator === "undefined") return "Desktop";
  const ua = navigator.userAgent || "";
  const platform = navigator.platform || "";
  const isMac = /mac/i.test(platform) || /macintosh|mac os x/i.test(ua);
  const isWindows = /win/i.test(platform) || /windows/i.test(ua);

  if (isMac) {
    // Check Apple Silicon
    const isArm = /arm|apple/i.test(ua) || (navigator.userAgentData?.architecture === "arm");
    return isArm ? "macOS (Apple Silicon)" : "macOS";
  }
  if (isWindows) {
    if (/windows nt 10/i.test(ua)) return "Windows 10/11";
    return "Windows";
  }
  if (/linux/i.test(platform)) return "Linux";
  return "Desktop";
}

function sendHeartbeat(payload) {
  const now = new Date().toISOString();
  const firestoreDoc = {
    fields: {
      deviceId: { stringValue: payload.deviceId },
      businessId: { stringValue: payload.businessId || "local-workspace" },
      businessName: { stringValue: payload.businessName || "Local CinchPOS workspace" },
      appVersion: { stringValue: payload.appVersion || "unknown" },
      platform: { stringValue: payload.platform || "Desktop" },
      activeView: { stringValue: payload.activeView || "billing" },
      status: { stringValue: payload.status || "online" },
      lastSeenAt: { timestampValue: now },
      firstSeenAt: { timestampValue: payload.firstSeenAt || now }
    }
  };

  // Primary: Direct to Firestore REST API (instant, real-time)
  const firestoreUrl = `${FIRESTORE_DEVICE_URL}/${encodeURIComponent(payload.deviceId)}?key=${FIRESTORE_API_KEY}`;
  fetch(firestoreUrl, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(firestoreDoc),
    cache: "no-store",
    keepalive: true
  }).catch(() => {
    // Monitoring must never interrupt local billing or offline work.
  });

  // Secondary: Also notify Vercel control plane
  fetch(BACKUP_HEARTBEAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, lastSeenAt: now }),
    cache: "no-store",
    keepalive: true
  }).catch(() => {});
}

function sendOfflineStatus(payload) {
  const now = new Date().toISOString();
  const firestoreDoc = {
    fields: {
      deviceId: { stringValue: payload.deviceId },
      status: { stringValue: "offline" },
      lastSeenAt: { timestampValue: now }
    }
  };
  const firestoreUrl = `${FIRESTORE_DEVICE_URL}/${encodeURIComponent(payload.deviceId)}?key=${FIRESTORE_API_KEY}&updateMask.fieldPaths=status&updateMask.fieldPaths=lastSeenAt`;
  try {
    if (navigator.sendBeacon) {
      const blob = new Blob([JSON.stringify(firestoreDoc)], { type: "application/json" });
      navigator.sendBeacon(firestoreUrl, blob);
    }
  } catch {}
}

export function startDeviceHeartbeat({ businessId, businessName, appVersion, activeView }) {
  if (typeof window === "undefined") return () => {};
  const deviceId = getDeviceId();
  if (!deviceId) return () => {};

  const payload = {
    deviceId,
    businessId: businessId || "local-workspace",
    businessName: businessName || "Local CinchPOS workspace",
    appVersion: appVersion || "unknown",
    platform: detectPlatformLabel(),
    activeView: activeView || "billing",
    status: "online",
    firstSeenAt: new Date().toISOString()
  };

  // Immediate check-in
  sendHeartbeat(payload);

  // Periodic real-time heartbeat
  const timer = window.setInterval(() => sendHeartbeat(payload), HEARTBEAT_INTERVAL_MS);

  // Mark offline on app close / unload
  const onUnload = () => sendOfflineStatus(payload);
  window.addEventListener("beforeunload", onUnload);

  return () => {
    window.clearInterval(timer);
    window.removeEventListener("beforeunload", onUnload);
  };
}
