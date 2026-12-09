// Explicit opt-in. Use a separate test project and two existing test users.
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { getFunctions, httpsCallable } from "firebase/functions";
import { readFileSync } from "node:fs";
const env = process.env;
if (
  !env.VITE_FIREBASE_PROJECT_ID ||
  env.SEED_PROJECT !== env.VITE_FIREBASE_PROJECT_ID
)
  throw Error("Set SEED_PROJECT to the test project ID to confirm writes.");
const app = initializeApp({
  projectId: env.SEED_PROJECT,
  apiKey: env.VITE_FIREBASE_API_KEY,
  appId: env.VITE_FIREBASE_APP_ID,
});
const auth = getAuth(app),
  call = httpsCallable(getFunctions(app), "api");
for (const [i, type] of ["lost", "found"].entries()) {
  const { user } = await signInWithEmailAndPassword(
    auth,
    env["EMAIL_" + i],
    env["PASSWORD_" + i],
  );
  try {
    const image =
      "data:image/jpeg;base64," +
      readFileSync(process.argv[i + 2]).toString("base64");
    const { data } = await call({ action: "analyze", image });
    console.log(type, data);
    if (env.CONFIRM_REPORTS === "yes") {
      const report = await call({
        ...data,
        action: "report",
        type,
        name: "Demo black backpack",
        category: "Bags",
        color: "Black",
        description: "Black backpack with zipped front pocket",
        image,
        location: "Cubbon Park, Bengaluru, India",
        lat: 12.976 + i * 0.001,
        lng: 77.592,
        date: new Date(Date.now() - (2 - i) * 3600000).toISOString(),
        evidence: env.DEMO_EVIDENCE,
      });
      console.log(user.uid, report.data);
    }
  } finally {
    await signOut(auth);
  }
}
