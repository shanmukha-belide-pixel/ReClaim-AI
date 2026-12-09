import { onCall, HttpsError } from "firebase-functions/v2/https";
import { z } from "zod";
import { db, ref, list, secret, check, file, photo, inspect } from "./services";
import { summary } from "./workflow";
import { claims, identifier } from "./claims";
import { hash, report, reportEdit } from "./domain";

export { analyzeReport, retryJobs, pushNotification } from "./workflow";

const collection = (name: string) => db.collection(name);
const count = async (query: FirebaseFirestore.Query) =>
  (await query.count().get()).data().count;

export const api = onCall(
  { secrets: [secret], memory: "512MiB", timeoutSeconds: 90, maxInstances: 10 },
  async (request) => {
    try {
      const payload = z.record(z.unknown()).parse(request.data);
      const action = z.string().parse(payload.action);

      if (action === "browse") {
        let query = collection("items").orderBy("createdAt", "desc").limit(60);
        if (payload.before) {
          query = query.startAfter(z.number().parse(payload.before));
        }
        const docs = (await query.get()).docs.filter(
          (snap) => snap.get("status") !== "recovered" && !snap.get("reserved"),
        );
        return docs.map((snap) => ({
          ...summary(snap.data() as Parameters<typeof summary>[0], snap.id),
          createdAt: snap.get("createdAt"),
        }));
      }

      const userId = request.auth?.uid;
      const isAdmin = request.auth?.token.admin === true;
      if (!userId) throw new HttpsError("unauthenticated", "Sign in first.");

      const userRef = ref("users", userId);
      await db.runTransaction(async (transaction) => {
        const previous = await transaction.get(userRef);
        const minute = Math.floor(Date.now() / 60000);
        const isExpensive = [
          "analyze",
          "report",
          "edit",
          "claim",
          "answer",
        ].includes(action);
        const calls =
          previous.get("minute") === minute ? previous.get("calls") || 0 : 0;
        const aiCalls =
          previous.get("minute") === minute ? previous.get("ai") || 0 : 0;
        check(
          calls < 90 && (!isExpensive || aiCalls < 6),
          "Too many requests. Try again in a minute.",
          "resource-exhausted",
        );
        transaction.set(
          userRef,
          { calls: calls + 1, ai: aiCalls + Number(isExpensive), minute },
          { merge: true },
        );
      });

      if (action === "analyze") return inspect(await photo(payload.image));

      if (action === "report") {
        const { image, ...data } = report.parse(payload);
        const bytes = image ? await photo(image) : null;
        const itemId = hash(
          JSON.stringify([
            userId,
            data.type,
            data.name.trim().toLowerCase(),
            data.date,
            data.location,
          ]),
        );
        const itemRef = ref("items", itemId);
        if ((await itemRef.get()).exists) return { id: itemId };
        if (bytes) {
          await file(itemId).save(bytes, {
            contentType: "image/jpeg",
            preconditionOpts: { ifGenerationMatch: 0 },
          });
        }
        await db.runTransaction(async (transaction) => {
          if ((await transaction.get(itemRef)).exists) return;
          transaction.create(itemRef, {
            ...data,
            owner: userId,
            status: "analyzing",
            hasImage: !!bytes,
            createdAt: Date.now(),
          });
          transaction.create(ref("workflowJobs", itemId), {
            state: "queued",
            attempt: 0,
            due: Date.now(),
          });
          transaction.create(db.collection("auditLogs").doc(), {
            uid: userId,
            itemId,
            action: "reported",
            createdAt: Date.now(),
          });
        });
        return { id: itemId };
      }

      if (action === "edit") {
        const { id: itemId, ...updatedFields } = reportEdit.parse(payload);
        const itemRef = ref("items", itemId);
        await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(itemRef);
          check(snap.exists && snap.get("owner") === userId);
          check(
            snap.get("status") !== "recovered" && !snap.get("reserved"),
            "Recovered or reserved items cannot be edited",
            "failed-precondition",
          );
          transaction.update(itemRef, {
            ...updatedFields,
            status: "analyzing",
          });
          transaction.delete(ref("vectors", itemId));
          transaction.set(ref("workflowJobs", itemId), {
            state: "queued",
            attempt: 0,
            due: Date.now(),
          });
          transaction.create(db.collection("auditLogs").doc(), {
            uid: userId,
            itemId,
            action: "edited",
            createdAt: Date.now(),
          });
        });
        return { id: itemId };
      }

      if (action === "dashboard") {
        const listOwned = (
          collectionName: string,
          field: string,
          operator: "==" | "array-contains" = "==",
        ) =>
          list(
            collection(collectionName)
              .where(field, operator, userId)
              .orderBy("createdAt", "desc")
              .limit(100),
          );
        const [items, matches, claimsList, notifications] = await Promise.all([
          listOwned("items", "owner"),
          listOwned("matches", "users", "array-contains"),
          listOwned("claims", "users", "array-contains"),
          listOwned("notifications", "uid"),
        ]);
        return {
          items,
          matches,
          claims: claimsList,
          notifications,
          admin: isAdmin,
        };
      }

      if (action === "admin") {
        check(isAdmin);
        const countWhere = (
          collectionName: string,
          field: string,
          value: unknown,
        ) => count(collection(collectionName).where(field, "==", value));
        const [
          lost,
          found,
          recovered,
          matches,
          pending,
          disputed,
          flagged,
          failed,
          aiMetric,
          logs,
        ] = await Promise.all([
          countWhere("items", "type", "lost"),
          countWhere("items", "type", "found"),
          countWhere("claims", "status", "recovered"),
          count(collection("matches")),
          countWhere("claims", "status", "under review"),
          countWhere("claims", "status", "disputed"),
          countWhere("claims", "flagged", true),
          countWhere("workflowJobs", "state", "failed"),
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
          aiRequests: aiMetric.get("requests") || 0,
          logs,
        };
      }

      if (action === "read") {
        const notificationRef = ref(
          "notifications",
          identifier.parse(payload.id),
        );
        check((await notificationRef.get()).get("uid") === userId);
        await notificationRef.update({ read: true });
        return { ok: true };
      }

      if (action === "push") {
        await userRef.set(
          { token: z.string().min(20).max(4096).parse(payload.token) },
          { merge: true },
        );
        return { ok: true };
      }

      const result = await claims(userId, payload, isAdmin);
      if ("invalid" in result) {
        throw new HttpsError(
          "failed-precondition",
          "Code invalid, expired or locked. Request a fresh code.",
        );
      }
      return result;
    } catch (error) {
      if (error instanceof z.ZodError) {
        throw new HttpsError(
          "invalid-argument",
          "Check your input: " +
            error.issues
              .map((issue) => issue.path.join(".") + " " + issue.message)
              .join(", "),
        );
      }
      throw error;
    }
  },
);
