import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpsError } from "firebase-functions/v2/https";

type StoreRecord = Record<string, Record<string, unknown>>;

const store: Record<string, StoreRecord> = {};

function makeSnap(collectionName: string, docId: string) {
  const data = store[collectionName]?.[docId];
  return {
    id: docId,
    exists: Boolean(data),
    data: () => data,
    get: (field: string) => data?.[field],
  };
}

function makeRef(collectionName: string, docId: string) {
  return {
    id: docId,
    collectionName,
    get: async () => makeSnap(collectionName, docId),
    collection: (subName: string) => ({
      orderBy: () => ({
        limit: () => ({
          get: async () => ({
            docs: Object.entries(
              store[`${collectionName}/${docId}/${subName}`] || {},
            ).map(([id, data]) => ({ id, data: () => data })),
          }),
        }),
      }),
      add: async (entry: Record<string, unknown>) => {
        const key = `${collectionName}/${docId}/${subName}`;
        store[key] ??= {};
        const id = String(Object.keys(store[key]).length + 1);
        store[key][id] = entry;
        return { id };
      },
    }),
  };
}

vi.mock("./src/services", () => {
  const mockTx = {
    get: async (r: ReturnType<typeof makeRef>) => r.get(),
    getAll: async (...refs: ReturnType<typeof makeRef>[]) =>
      Promise.all(refs.map((r) => r.get())),
    create: (r: ReturnType<typeof makeRef>, data: Record<string, unknown>) => {
      store[r.collectionName] ??= {};
      store[r.collectionName][r.id] = data;
    },
    update: (r: ReturnType<typeof makeRef>, patch: Record<string, unknown>) => {
      store[r.collectionName] ??= {};
      store[r.collectionName][r.id] = {
        ...(store[r.collectionName][r.id] || {}),
        ...patch,
      };
    },
    delete: (r: ReturnType<typeof makeRef>) => {
      if (store[r.collectionName]) delete store[r.collectionName][r.id];
    },
    set: (r: ReturnType<typeof makeRef>, data: Record<string, unknown>) => {
      store[r.collectionName] ??= {};
      store[r.collectionName][r.id] = data;
    },
  };

  return {
    db: {
      collection: (name: string) => ({
        doc: (id?: string) =>
          makeRef(name, id || String(Math.random()).slice(2, 10)),
      }),
      runTransaction: async <T>(fn: (tx: typeof mockTx) => Promise<T>) =>
        fn(mockTx),
    },
    ref: (collectionName: string, docId: string) =>
      makeRef(collectionName, docId),
    list: async (query: {
      get: () => Promise<{
        docs: Array<{ id: string; data: () => Record<string, unknown> }>;
      }>;
    }) => (await query.get()).docs.map((d) => ({ ...d.data(), id: d.id })),
    check: (
      value: unknown,
      message = "Access denied",
      code:
        | "permission-denied"
        | "failed-precondition"
        | "invalid-argument"
        | "resource-exhausted" = "permission-denied",
    ) => {
      if (!value) throw new HttpsError(code, message);
    },
    notify: (tx: typeof mockTx, key: string, uid: string, text: string) => {
      tx.set(makeRef("notifications", `${key}-${uid}`), {
        uid,
        text,
        read: false,
        createdAt: Date.now(),
      });
    },
    generate: async (instruction: string) => {
      if (instruction.includes("questions")) {
        return {
          questions: [
            "What color is the lining?",
            "Which pocket holds the tag?",
            "What sticker is inside?",
          ],
        };
      }
      return { assessment: "consistent" };
    },
  };
});

import { claims } from "./src/claims";

describe("claims state machine", () => {
  beforeEach(() => {
    for (const key of Object.keys(store)) delete store[key];
    store.items = {
      lost1: { owner: "owner1", status: "match found" },
      found1: {
        owner: "finder1",
        status: "match found",
        evidence: "Blue lining with sticker",
      },
    };
    store.vectors = {
      lost1: { category: "bags" },
      found1: { category: "bags" },
    };
    store.matches = {
      match1: {
        lostId: "lost1",
        foundId: "found1",
        claimant: "owner1",
        finder: "finder1",
        users: ["owner1", "finder1"],
        found: { name: "Backpack", category: "Bags" },
      },
    };
  });

  it("blocks unauthorized users from claiming another user's match", async () => {
    await expect(
      claims("stranger", { action: "claim", matchId: "match1" }, false),
    ).rejects.toThrow(/Access denied/);
  });

  it("completes claim, verification, review, messaging, handover, and recovery", async () => {
    const created = await claims(
      "owner1",
      { action: "claim", matchId: "match1" },
      false,
    );
    expect(created).toHaveProperty("questions");

    await claims(
      "owner1",
      {
        action: "answer",
        claimId: "match1",
        answers: ["Blue lining", "Top pocket", "Star sticker"],
      },
      false,
    );
    expect(store.claims.match1.status).toBe("under review");

    await claims(
      "finder1",
      { action: "review", claimId: "match1", decision: "approved" },
      false,
    );
    expect(store.items.found1.reserved).toBe("match1");

    await claims(
      "owner1",
      { action: "schedule", claimId: "match1", meeting: "Main station desk" },
      false,
    );
    await claims(
      "owner1",
      { action: "send", claimId: "match1", text: "See you at 5pm" },
      false,
    );
    const msgs = (await claims(
      "finder1",
      { action: "messages", claimId: "match1" },
      false,
    )) as Array<{ text: string }>;
    expect(msgs[0].text).toBe("See you at 5pm");

    const codeResp = (await claims(
      "owner1",
      { action: "code", claimId: "match1" },
      false,
    )) as { code: string };
    expect(codeResp.code).toMatch(/^\d{6}$/);

    const wrong = await claims(
      "finder1",
      { action: "recover", claimId: "match1", code: "000000" },
      false,
    );
    expect(wrong).toEqual({ invalid: true });

    const ok = await claims(
      "finder1",
      { action: "recover", claimId: "match1", code: codeResp.code },
      false,
    );
    expect(ok).toEqual({ ok: true });
    expect(store.items.lost1.status).toBe("recovered");
    expect(store.items.found1.status).toBe("recovered");
    expect(store.vectors.lost1).toBeUndefined();
    expect(store.verificationSessions.match1).toBeUndefined();
  });
});
