import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { getMessaging } from "firebase-admin/messaging";
import { FieldValue } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { z } from "zod";
import { hash, rank, Report, similarity } from "./domain";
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
type Item = Report & { owner: string; hasImage: boolean; status: string };
export function summary(i: Item, id: string) {
  return {
    id,
    description: i.description.replace(
      /[a-zA-Z0-9-]*[0-9][a-zA-Z0-9-]{4,}\b|[^\s]+@[^\s]+/g,
      "[hidden]",
    ),
    name: i.name,
    type: i.type,
    category: i.category,
    color: i.color,
    brand: i.brand,
    model: i.model,
    date: i.date.slice(0, 10),
    status: i.status,
    location: i.location
      .split(",")
      .slice(-2)
      .join(",")
      .replace(/\d+/g, "")
      .trim(),
  };
}
async function processItem(id: string) {
  const item = ref("items", id),
    i = (await item.get()).data() as Item;
  if (i.status === "recovered") return;
  const img = i.hasImage ? (await file(id).download())[0] : undefined;
  const auto = img ? await inspect(img) : null;
  const index = ref("vectors", id);
  let vector: number[] | undefined = (
    (await index.get()).get("embedding") as { toArray(): number[] } | undefined
  )?.toArray();
  if (!vector) {
    vector = await embed(
      [
        i.name,
        i.brand,
        i.model,
        i.color,
        i.category,
        i.description,
        auto?.description,
      ]
        .filter(Boolean)
        .join(" "),
    );
    await index.set({
      type: i.type,
      category: i.category.toLowerCase(),
      embedding: FieldValue.vector(vector),
      auto,
    });
  }
  const candidates = await db
    .collection("vectors")
    .where("type", "==", i.type === "lost" ? "found" : "lost")
    .where("category", "==", i.category.toLowerCase())
    .findNearest({
      vectorField: "embedding",
      queryVector: vector,
      limit: 12,
      distanceMeasure: "COSINE",
    })
    .get();
  for (const candidate of candidates.docs) {
    const other = ref("items", candidate.id),
      j = (await other.get()).data() as Item;
    if (!j || j.owner === i.owner || j.status === "recovered") continue;
    const [lost, found, lostId, foundId] =
      i.type === "lost" ? [i, j, id, candidate.id] : [j, i, candidate.id, id];
    const matchId = hash(lostId + foundId),
      match = ref("matches", matchId);
    if ((await match.get()).exists) continue;
    const text = similarity(vector, candidate.get("embedding").toArray());
    if (rank(lost, found, text, img && j.hasImage ? 1 : undefined).score < 65)
      continue;
    const visual =
      img && j.hasImage
        ? (
            await generate(
              'Compare the visible items. Return {"similarity": number} from 0 (unrelated) to 1 (visually identical).',
              {},
              z.object({ similarity: z.number().min(0).max(1) }).strict(),
              [img, (await file(candidate.id).download())[0]],
            )
          ).similarity
        : undefined;
    const result = rank(lost, found, text, visual);
    if (result.score < 65) continue;
    await db.runTransaction(async (t) => {
      const [old, a, b] = await t.getAll(match, item, other);
      if (
        old.exists ||
        [a, b].some((x) => x.get("status") === "recovered" || x.get("reserved"))
      )
        return;
      t.create(match, {
        ...result,
        lostId,
        foundId,
        lost: summary(lost, lostId),
        found: summary(found, foundId),
        claimant: lost.owner,
        finder: found.owner,
        users: [lost.owner, found.owner],
        createdAt: Date.now(),
      });
      for (const r of [item, other]) t.update(r, { status: "match found" });
      for (const u of [lost.owner, found.owner])
        notify(t, matchId, u, "A new item match is ready to review.");
    });
  }
  await db.runTransaction(async (t) => {
    const doc = await t.get(item);
    if (
      ["analyzing", "reported", "retry queued", "analysis failed"].includes(
        doc.get("status"),
      )
    )
      t.update(item, { status: "searching" });
  });
}
async function work(id: string) {
  const job = ref("workflowJobs", id);
  const attempt = await db.runTransaction(async (t) => {
    const snap = await t.get(job);
    if (
      !snap.exists ||
      snap.get("due") > Date.now() ||
      snap.get("attempt") >= 4
    )
      return 0;
    const n = snap.get("attempt") + 1;
    t.update(job, { attempt: n, due: Date.now() + 600000 });
    return n;
  });
  if (!attempt) return;
  try {
    await processItem(id);
    await job.update({ state: "done", due: FieldValue.delete() });
    logger.info("Report processed", { id, attempt });
  } catch (e) {
    logger.error("Processing failed", {
      id,
      attempt,
      reason: e instanceof Error ? e.name : "unknown",
    });
    await job.update({
      state: attempt >= 4 ? "failed" : "queued",
      due:
        attempt >= 4 ? FieldValue.delete() : Date.now() + 60000 * 2 ** attempt,
    });
    await db.runTransaction(async (t) => {
      const item = ref("items", id);
      if (
        ["analyzing", "reported", "retry queued"].includes(
          (await t.get(item)).get("status"),
        )
      )
        t.update(item, {
          status: attempt >= 4 ? "analysis failed" : "retry queued",
        });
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
  (e) => work(e.params.id),
);
export const retryJobs = onSchedule(
  { ...options, schedule: "every 5 minutes" },
  async () => {
    const due = await db
      .collection("workflowJobs")
      .where("due", "<=", Date.now())
      .limit(4)
      .get();
    await Promise.all(due.docs.map((d) => work(d.id)));
  },
);
export const pushNotification = onDocumentCreated(
  { document: "notifications/{id}", retry: true },
  async (e) => {
    const data = e.data?.data();
    if (!data || Date.now() - data.createdAt > 3600000) return;
    const token = (await ref("users", data.uid).get()).get("token");
    if (!token) return;
    try {
      await getMessaging().send({
        token,
        notification: { title: "ReClaim AI", body: data.text },
        webpush: { notification: { tag: e.params.id } },
      });
    } catch (error) {
      await e.data?.ref.update({ pushFailed: true });
      throw error;
    }
  },
);
