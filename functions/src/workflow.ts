import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getMessaging } from "firebase-admin/messaging";
import { FieldValue } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { z } from "zod";
import { hash, rank, redactIdentifiers, Report, similarity } from "./domain";
import {
  db,
  ref,
  file,
  embed,
  secret,
  inspect,
  generate,
  notify,
} from "./services";

type StoredItem = Report & { owner: string; hasImage: boolean; status: string };

/** Produces a redacted public summary safe for browsing and match previews. */
export function summary(item: StoredItem, itemId: string) {
  return {
    id: itemId,
    description: redactIdentifiers(item.description),
    name: redactIdentifiers(item.name),
    type: item.type,
    category: item.category,
    color: redactIdentifiers(item.color),
    brand: redactIdentifiers(item.brand),
    model: redactIdentifiers(item.model),
    date: item.date.slice(0, 10),
    status: item.status,
    location: item.location
      .split(",")
      .slice(-2)
      .join(",")
      .replace(/\d+/g, "")
      .trim(),
  };
}

async function processItem(itemId: string) {
  const itemRef = ref("items", itemId);
  const currentItem = (await itemRef.get()).data() as StoredItem | undefined;
  if (!currentItem || currentItem.status === "recovered") return;

  const primaryImage = currentItem.hasImage
    ? (await file(itemId).download())[0]
    : undefined;
  const inspectedAttrs = primaryImage ? await inspect(primaryImage) : null;
  const vectorRef = ref("vectors", itemId);
  let vector: number[] | undefined = (
    (await vectorRef.get()).get("embedding") as
      { toArray(): number[] } | undefined
  )?.toArray();

  if (!vector) {
    vector = await embed(
      [
        currentItem.name,
        currentItem.brand,
        currentItem.model,
        currentItem.color,
        currentItem.category,
        currentItem.description,
        inspectedAttrs?.description,
      ]
        .filter(Boolean)
        .join(" "),
    );
    await vectorRef.set({
      type: currentItem.type,
      category: currentItem.category.toLowerCase(),
      embedding: FieldValue.vector(vector),
      auto: inspectedAttrs,
    });
  }

  const candidates = await db
    .collection("vectors")
    .where("type", "==", currentItem.type === "lost" ? "found" : "lost")
    .where("category", "==", currentItem.category.toLowerCase())
    .findNearest({
      vectorField: "embedding",
      queryVector: vector,
      limit: 12,
      distanceMeasure: "COSINE",
    })
    .get();

  for (const candidateDoc of candidates.docs) {
    const otherRef = ref("items", candidateDoc.id);
    const otherItem = (await otherRef.get()).data() as StoredItem | undefined;
    if (
      !otherItem ||
      otherItem.owner === currentItem.owner ||
      otherItem.status === "recovered"
    ) {
      continue;
    }

    const [lostItem, foundItem, lostId, foundId] =
      currentItem.type === "lost"
        ? [currentItem, otherItem, itemId, candidateDoc.id]
        : [otherItem, currentItem, candidateDoc.id, itemId];
    const matchId = hash(lostId + foundId);
    const matchRef = ref("matches", matchId);
    if ((await matchRef.get()).exists) continue;

    const textScore = similarity(
      vector,
      candidateDoc.get("embedding").toArray(),
    );
    if (
      rank(
        lostItem,
        foundItem,
        textScore,
        primaryImage && otherItem.hasImage ? 1 : undefined,
      ).score < 65
    ) {
      continue;
    }

    const visualScore =
      primaryImage && otherItem.hasImage
        ? (
            await generate(
              'Compare the visible items. Return {"similarity": number} from 0 (unrelated) to 1 (visually identical).',
              {},
              z.object({ similarity: z.number().min(0).max(1) }).strict(),
              [primaryImage, (await file(candidateDoc.id).download())[0]],
            )
          ).similarity
        : undefined;

    const matchResult = rank(lostItem, foundItem, textScore, visualScore);
    if (matchResult.score < 65) continue;

    await db.runTransaction(async (transaction) => {
      const [existingMatch, primarySnap, otherSnap] = await transaction.getAll(
        matchRef,
        itemRef,
        otherRef,
      );
      if (
        existingMatch.exists ||
        [primarySnap, otherSnap].some(
          (snap) => snap.get("status") === "recovered" || snap.get("reserved"),
        )
      ) {
        return;
      }
      transaction.create(matchRef, {
        ...matchResult,
        lostId,
        foundId,
        lost: summary(lostItem, lostId),
        found: summary(foundItem, foundId),
        claimant: lostItem.owner,
        finder: foundItem.owner,
        users: [lostItem.owner, foundItem.owner],
        createdAt: Date.now(),
      });
      for (const targetRef of [itemRef, otherRef]) {
        transaction.update(targetRef, { status: "match found" });
      }
      for (const recipientUid of [lostItem.owner, foundItem.owner]) {
        notify(
          transaction,
          matchId,
          recipientUid,
          "A new item match is ready to review.",
        );
      }
    });
  }

  await db.runTransaction(async (transaction) => {
    const doc = await transaction.get(itemRef);
    if (
      ["analyzing", "reported", "retry queued", "analysis failed"].includes(
        doc.get("status"),
      )
    ) {
      transaction.update(itemRef, { status: "searching" });
    }
  });
}

async function runWorkflowJob(jobId: string) {
  const jobRef = ref("workflowJobs", jobId);
  const attempt = await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(jobRef);
    if (
      !snap.exists ||
      snap.get("due") > Date.now() ||
      snap.get("attempt") >= 4
    ) {
      return 0;
    }
    const nextAttempt = snap.get("attempt") + 1;
    transaction.update(jobRef, {
      attempt: nextAttempt,
      due: Date.now() + 600000,
    });
    return nextAttempt;
  });
  if (!attempt) return;

  try {
    await processItem(jobId);
    await jobRef.update({ state: "done", due: FieldValue.delete() });
    logger.info("Report processed", { id: jobId, attempt });
  } catch (error) {
    logger.error("Processing failed", {
      id: jobId,
      attempt,
      reason: error instanceof Error ? error.name : "unknown",
    });
    await jobRef.update({
      state: attempt >= 4 ? "failed" : "queued",
      due:
        attempt >= 4 ? FieldValue.delete() : Date.now() + 60000 * 2 ** attempt,
    });
    await db.runTransaction(async (transaction) => {
      const itemRef = ref("items", jobId);
      if (
        ["analyzing", "reported", "retry queued"].includes(
          (await transaction.get(itemRef)).get("status"),
        )
      ) {
        transaction.update(itemRef, {
          status: attempt >= 4 ? "analysis failed" : "retry queued",
        });
      }
    });
  }
}

const options = {
  secrets: [secret],
  timeoutSeconds: 540,
  memory: "512MiB" as const,
  maxInstances: 6,
};

export const analyzeReport = onDocumentCreated(
  { ...options, document: "workflowJobs/{id}" },
  (event) => runWorkflowJob(event.params.id),
);

export const retryJobs = onSchedule(
  { ...options, schedule: "every 5 minutes" },
  async () => {
    const dueJobs = await db
      .collection("workflowJobs")
      .where("due", "<=", Date.now())
      .limit(4)
      .get();
    await Promise.all(dueJobs.docs.map((doc) => runWorkflowJob(doc.id)));
  },
);

export const pushNotification = onDocumentCreated(
  { document: "notifications/{id}", retry: true },
  async (event) => {
    const data = event.data?.data();
    if (!data || Date.now() - data.createdAt > 3600000) return;
    const token = (await ref("users", data.uid).get()).get("token");
    if (!token) return;
    try {
      await getMessaging().send({
        token,
        notification: { title: "ReClaim AI", body: data.text },
        webpush: { notification: { tag: event.params.id } },
      });
    } catch (error) {
      await event.data?.ref.update({ pushFailed: true });
      throw error;
    }
  },
);
