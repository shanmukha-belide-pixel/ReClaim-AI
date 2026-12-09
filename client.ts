import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getStorage } from "firebase/storage";

const env = import.meta.env;
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
};

export const app =
  config.apiKey && config.projectId && config.appId
    ? initializeApp(config)
    : null;
export const auth = app ? getAuth(app) : null;
export const storage = app && config.storageBucket ? getStorage(app) : null;

const call = app
  ? httpsCallable(getFunctions(app, "us-central1"), "api", { timeout: 120000 })
  : null;

export const setupMessage =
  "Firebase is not connected yet. Reports and matches are saved locally in this browser.";

/** Calls the Firebase Cloud Functions API callable when configured. */
export async function api<T = unknown>(
  data: Record<string, unknown>,
): Promise<T> {
  if (!call) throw new Error(setupMessage);
  return (await call(data)).data as T;
}

/** Registers the service worker and saves an FCM token for push alerts. */
export async function enablePush() {
  if (!app || !env.VITE_FIREBASE_VAPID_KEY) {
    throw new Error(
      "Push notifications need a Firebase web push key. In-app alerts remain available.",
    );
  }
  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error("This browser does not support web push.");
  }
  if ((await Notification.requestPermission()) !== "granted") {
    throw new Error(
      "Allow notifications in browser settings to turn on alerts.",
    );
  }
  const { getMessaging, getToken, isSupported } =
    await import("firebase/messaging");
  if (!(await isSupported())) {
    throw new Error("Web push is unavailable in this browser.");
  }
  const registration = await navigator.serviceWorker.register(
    `${import.meta.env.BASE_URL}firebase-messaging-sw.js`,
  );
  await navigator.serviceWorker.ready;
  const token = await getToken(getMessaging(app), {
    vapidKey: env.VITE_FIREBASE_VAPID_KEY,
    serviceWorkerRegistration: registration,
  });
  await api({ action: "push", token });
}
