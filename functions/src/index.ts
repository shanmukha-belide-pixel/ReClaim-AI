import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { db, ref, list, secret, check, file, photo, inspect } from "./services";
import { summary } from "./workflow";
import { claims, identifier } from "./claims";
import { hash, report } from "./domain";
export { analyzeReport, retryJobs, pushNotification } from "./workflow";
const collection = (name: string) => db.collection(name);
const count = async (q: FirebaseFirestore.Query) =>
  (await q.count().get()).data().count;
export const api = onCall(
  { secrets: [secret], memory: "512MiB", timeoutSeconds: 90, maxInstances: 10 },
  async (request) => {
    try {
      const d = z.record(z.unknown()).parse(request.data),
        a = z.string().parse(d.action);
      if (a === "browse") {
        let q = collection("items").orderBy("createdAt", "desc").limit(60);
        if (d.before) q = q.startAfter(z.number().parse(d.before));
        const docs = (await q.get()).docs.filter(
          (s) => s.get("status") !== "recovered" && !s.get("reserved"),
        );
        return docs.map((s) => ({
          ...summary(s.data() as Parameters<typeof summary>[0], s.id),
          createdAt: s.get("createdAt"),
        }));
      }
      const uid = request.auth?.uid,
        admin = request.auth?.token.admin === true;
      if (!uid) throw new HttpsError("unauthenticated", "Sign in first.");
      const user = ref("users", uid);
      await db.runTransaction(async (t) => {
        const old = await t.get(user),
          minute = Math.floor(Date.now() / 60000),
          expensive = ["analyze", "report", "claim", "answer"].includes(a);
        const calls = old.get("minute") === minute ? old.get("calls") || 0 : 0;
        const ai = old.get("minute") === minute ? old.get("ai") || 0 : 0;
        check(
          calls < 90 && (!expensive || ai < 6),
          "Too many requests. Try again in a minute.",
          "resource-exhausted",
        );
        t.set(
          user,
          { calls: calls + 1, ai: ai + Number(expensive), minute },
          { merge: true },
        );
      });
      if (a === "analyze") return inspect(await photo(d.image));
      if (a === "report") {
        const { image, ...data } = report.parse(d);
        const bytes = image ? await photo(image) : null;
        const id = hash(
          JSON.stringify([
            uid,
            data.type,
            data.name.trim().toLowerCase(),
            data.date,
            data.location,
          ]),
        );
        const item = ref("items", id);
        if ((await item.get()).exists) return { id };
        if (bytes)
          await file(id).save(bytes, {
            contentType: "image/jpeg",
            preconditionOpts: { ifGenerationMatch: 0 },
          });
        await db.runTransaction(async (t) => {
          if ((await t.get(item)).exists) return;
          t.create(item, {
            ...data,
            owner: uid,
            status: "analyzing",
            hasImage: !!bytes,
            createdAt: Date.now(),
          });
          t.create(ref("workflowJobs", id), {
            state: "queued",
            attempt: 0,
            due: Date.now(),
          });
          t.create(db.collection("auditLogs").doc(), {
            uid,
            itemId: id,
            action: "reported",
            createdAt: Date.now(),
          });
        });
        return { id };
      }
      if (a === "dashboard") {
        const mine = (
          name: string,
          key: string,
          op: "==" | "array-contains" = "==",
        ) =>
          list(
            collection(name)
              .where(key, op, uid)
              .orderBy("createdAt", "desc")
              .limit(100),
          );
        const [items, matches, claims, notifications] = await Promise.all([
          mine("items", "owner"),
          mine("matches", "users", "array-contains"),
          mine("claims", "users", "array-contains"),
          mine("notifications", "uid"),
        ]);
        return { items, matches, claims, notifications, admin };
      }
      if (a === "admin") {
        check(admin);
        const by = (c: string, key: string, value: unknown) =>
          count(collection(c).where(key, "==", value));
        const [
          lost,
          found,
          recovered,
          matches,
          pending,
          disputed,
          flagged,
          failed,
          ai,
          logs,
        ] = await Promise.all([
          by("items", "type", "lost"),
          by("items", "type", "found"),
          by("claims", "status", "recovered"),
          count(collection("matches")),
          by("claims", "status", "under review"),
          by("claims", "status", "disputed"),
          by("claims", "flagged", true),
          by("workflowJobs", "state", "failed"),
          ref("metrics", "ai").get(),
          list(collection("auditLogs").orderBy("createdAt", "desc").limit(60)),
        ]);
        return {
          lost,
          found,
          recovered,
          matches,
          pending,
          disputed,
          flagged,
          failed,
          aiRequests: ai.get("requests") || 0,
          logs,
        };
      }
      if (a === "read") {
        const n = ref("notifications", identifier.parse(d.id));
        check((await n.get()).get("uid") === uid);
        await n.update({ read: true });
        return { ok: true };
      }
      if (a === "push") {
        await user.set(
          { token: z.string().min(20).max(4096).parse(d.token) },
          { merge: true },
        );
        return { ok: true };
      }
      const result = await claims(uid, d, admin);
      if ("invalid" in result)
        throw new HttpsError(
          "failed-precondition",
          "Code invalid, expired or locked. Request a fresh code.",
        );
      return result;
    } catch (e) {
      if (e instanceof z.ZodError)
        throw new HttpsError(
          "invalid-argument",
          "Check your input: " +
            e.issues.map((i) => i.path.join(".") + " " + i.message).join(", "),
        );
      throw e;
    }
  },
);
