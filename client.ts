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
  "Firebase is not connected yet. The site owner needs to add the Firebase web configuration before accounts and shared reports are available.";
export async function api(data: Record<string, unknown>): Promise<any> {
  if (!call) throw new Error(setupMessage);
  return (await call(data)).data;
}

export async function enablePush() {
  if (!app || !env.VITE_FIREBASE_VAPID_KEY)
    throw new Error(
      "Push notifications need a Firebase web push key. In-app alerts remain available.",
    );
  if (!("Notification" in window) || !("serviceWorker" in navigator))
    throw new Error("This browser does not support web push.");
  if ((await Notification.requestPermission()) !== "granted")
    throw new Error(
      "Allow notifications in browser settings to turn on alerts.",
    );
  const { getMessaging, getToken, isSupported } =
    await import("firebase/messaging");
  if (!(await isSupported()))
    throw new Error("Web push is unavailable in this browser.");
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

export type LocalItem = {
  id: string;
  createdAt: number;
  type: string;
  name: string;
  category: string;
  brand: string;
  model: string;
  color: string;
  date: string;
  description: string;
  location: string;
  status: string;
};

const ITEMS_KEY = "reclaim-local-items";
const ALERTS_KEY = "reclaim-local-alerts";

function readStore<T>(key: string): T[] {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]") as T[];
  } catch {
    return [];
  }
}

function writeStore<T>(key: string, value: T[]) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function getLocalItems(): LocalItem[] {
  return readStore<LocalItem>(ITEMS_KEY);
}

export function addLocalItem(
  input: Omit<LocalItem, "id" | "createdAt" | "status">,
): LocalItem {
  const items = getLocalItems();
  const item: LocalItem = {
    ...input,
    id: crypto.randomUUID?.() || String(Date.now()),
    createdAt: Date.now(),
    status: "open",
  };
  writeStore(ITEMS_KEY, [item, ...items]);
  const alerts = readStore<{
    id: string;
    createdAt: number;
    text: string;
    read: boolean;
  }>(ALERTS_KEY);
  writeStore(ALERTS_KEY, [
    {
      id: "alert-" + item.id,
      createdAt: item.createdAt,
      text: `${item.type === "lost" ? "Lost" : "Found"} report saved: ${item.name}`,
      read: false,
    },
    ...alerts,
  ]);
  return item;
}

export function markLocalAlertRead(id: string) {
  const alerts = readStore<{
    id: string;
    createdAt: number;
    text: string;
    read: boolean;
  }>(ALERTS_KEY);
  writeStore(
    ALERTS_KEY,
    alerts.map((a) => (a.id === id ? { ...a, read: true } : a)),
  );
}

function tokens(item: LocalItem) {
  return new Set(
    [item.name, item.category, item.brand, item.model, item.color, item.location]
      .join(" ")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1),
  );
}

export function getLocalDashboard() {
  const items = getLocalItems();
  const lostItems = items.filter((i) => i.type === "lost");
  const foundItems = items.filter((i) => i.type === "found");
  const matches: Array<{
    id: string;
    createdAt: number;
    claimant: string;
    lostId: string;
    foundId: string;
    score: number;
    reasons: string[];
    lost: LocalItem;
    found: LocalItem;
  }> = [];

  for (const lost of lostItems) {
    const lt = tokens(lost);
    for (const found of foundItems) {
      const reasons: string[] = [];
      let score = 0;
      if (
        lost.category.trim().toLowerCase() ===
        found.category.trim().toLowerCase()
      ) {
        score += 45;
        reasons.push("Matching category");
      }
      const ft = tokens(found);
      const shared = [...lt].filter((w) => ft.has(w));
      if (shared.length) {
        score += Math.min(45, shared.length * 15);
        reasons.push("Shared details (" + shared.slice(0, 3).join(", ") + ")");
      }
      if (score >= 45) {
        matches.push({
          id: `${lost.id}_${found.id}`,
          createdAt: Math.max(lost.createdAt, found.createdAt),
          claimant: "guest",
          lostId: lost.id,
          foundId: found.id,
          score: Math.min(98, score),
          reasons,
          lost,
          found,
        });
      }
    }
  }

  return {
    items,
    matches,
    claims: [],
    notifications: readStore<{
      id: string;
      createdAt: number;
      text: string;
      read: boolean;
    }>(ALERTS_KEY),
    admin: false,
  };
}
