import { z } from "zod";
import { randomInt } from "node:crypto";
import { hash, questions, validCode, verdict } from "./domain";
import { check, db, generate, list, notify, ref } from "./services";

export const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

/** Handles ownership claim creation, Q&A verification, review, messaging, handover scheduling, and recovery codes. */
export async function claims(
  userId: string,
  payload: Record<string, unknown>,
  isAdmin: boolean,
) {
  const action = payload.action;
  const targetId = identifier.parse(
    action === "claim" ? payload.matchId : payload.claimId,
  );
  const claimRef = ref("claims", targetId);

  if (action === "claim") {
    const matchRef = ref("matches", targetId);
    const matchData = (await matchRef.get()).data();
    check(matchData && matchData.claimant === userId);
    const foundRef = ref("items", matchData.foundId);
    const lostRef = ref("items", matchData.lostId);
    const evidence = (await foundRef.get()).get("evidence");
    const generated = await generate(
      'Return {"questions":[3 to 5 short ownership questions]}. Ask open-ended questions about categories of hidden evidence. Never include evidence values, hints, options, passwords, PINs or contact information.',
      { item: matchData.found.category, evidence },
      questions,
    );
    await db.runTransaction(async (transaction) => {
      const [priorClaim, foundSnap, lostSnap] = await transaction.getAll(
        claimRef,
        foundRef,
        lostRef,
      );
      check(
        !priorClaim.exists &&
          ![foundSnap, lostSnap].some(
            (snap) =>
              snap.get("reserved") || snap.get("status") === "recovered",
          ),
        "Claim already exists or item unavailable",
        "failed-precondition",
      );
      transaction.create(claimRef, {
        matchId: targetId,
        claimant: userId,
        finder: matchData.finder,
        users: matchData.users,
        foundId: matchData.foundId,
        lostId: matchData.lostId,
        name: matchData.found.name,
        status: "verification pending",
        ...generated,
        createdAt: Date.now(),
      });
      transaction.create(ref("verificationSessions", targetId), {
        attempts: 0,
        expires: Date.now() + 86400000,
      });
      notify(
        transaction,
        targetId + "verify",
        userId,
        "Answer the ownership questions to continue.",
      );
    });
    return { id: targetId, ...generated };
  }

  const claimData = (await claimRef.get()).data();
  check(
    claimData &&
      (claimData.users.includes(userId) || (isAdmin && action === "review")),
  );
  const isFinder = claimData.finder === userId;
  const otherUserId = isFinder ? claimData.claimant : claimData.finder;
  const messagesRef = ref("conversations", targetId).collection("messages");

  if (action === "messages") {
    return (
      await list(messagesRef.orderBy("createdAt", "desc").limit(100))
    ).reverse();
  }
  if (action === "send") {
    check(["approved", "handover scheduled"].includes(claimData.status));
    await messagesRef.add({
      sender: userId,
      text: z.string().trim().min(1).max(1200).parse(payload.text),
      createdAt: Date.now(),
    });
    return { ok: true };
  }

  const foundRef = ref("items", claimData.foundId);
  const lostRef = ref("items", claimData.lostId);
  const sessionRef = ref("verificationSessions", targetId);
  let answers: string[] | undefined;
  let assessmentResult: z.infer<typeof verdict> | undefined;

  if (action === "answer") {
    check(!isFinder && claimData.status === "verification pending");
    answers = z
      .array(z.string().trim().min(1).max(500))
      .length(claimData.questions.length)
      .parse(payload.answers);
    await db.runTransaction(async (transaction) => {
      const sessionSnap = await transaction.get(sessionRef);
      check(
        sessionSnap.get("attempts") < 3 &&
          sessionSnap.get("expires") > Date.now(),
        "Verification expired or attempt limit reached",
        "failed-precondition",
      );
      transaction.update(sessionRef, {
        attempts: sessionSnap.get("attempts") + 1,
      });
    });
    assessmentResult = await generate(
      'Compare the supplied answers against private item evidence. Return only {"assessment":"consistent"|"inconclusive"|"inconsistent"}. Use inconclusive if insufficient evidence. Never decide ownership.',
      {
        answers,
        questions: claimData.questions,
        evidence: (await foundRef.get()).get("evidence"),
      },
      verdict,
    );
  }

  return db.runTransaction(async (transaction) => {
    const [currentClaim, foundSnap, lostSnap, sessionSnap] =
      await transaction.getAll(claimRef, foundRef, lostRef, sessionRef);
    const status = currentClaim.get("status");
    check(
      ![foundSnap, lostSnap].some(
        (snap) =>
          snap.get("status") === "recovered" ||
          (snap.get("reserved") && snap.get("reserved") !== targetId),
      ),
      "Item unavailable",
      "failed-precondition",
    );

    const transitionStatus = (
      nextStatus: string,
      extra: Record<string, unknown> = {},
    ) => {
      transaction.update(claimRef, { status: nextStatus, ...extra });
      transaction.create(db.collection("auditLogs").doc(), {
        uid: userId,
        claimId: targetId,
        action: nextStatus,
        createdAt: Date.now(),
      });
      notify(
        transaction,
        targetId + nextStatus,
        otherUserId,
        "Your claim is now " + nextStatus + ".",
      );
    };

    if (action === "answer" && assessmentResult) {
      check(
        status === "verification pending" &&
          sessionSnap.get("expires") > Date.now(),
      );
      transitionStatus("under review", {
        answers,
        result: assessmentResult,
        flagged: assessmentResult.assessment === "inconsistent",
      });
    } else if (action === "review") {
      check(
        (isFinder || isAdmin) && ["under review", "disputed"].includes(status),
      );
      const decision = z
        .enum(["approved", "rejected", "disputed"])
        .parse(payload.decision);
      if (decision === "approved") {
        for (const itemRef of [foundRef, lostRef]) {
          transaction.update(itemRef, { reserved: targetId });
        }
      }
      transitionStatus(decision);
    } else if (action === "schedule") {
      check(status === "approved");
      transitionStatus("handover scheduled", {
        meeting: z.string().trim().min(3).max(350).parse(payload.meeting),
      });
    } else if (action === "code") {
      check(!isFinder && status === "handover scheduled");
      const code = String(randomInt(100000, 1000000));
      transaction.update(sessionRef, {
        digest: hash(code),
        expires: Date.now() + 600000,
        attempts: 0,
      });
      return { code };
    } else if (action === "recover") {
      check(isFinder && status === "handover scheduled");
      const code = z
        .string()
        .regex(/^\d{6}$/)
        .parse(payload.code);
      if (
        !sessionSnap.get("digest") ||
        !validCode(
          {
            status,
            digest: sessionSnap.get("digest"),
            expires: sessionSnap.get("expires"),
            attempts: sessionSnap.get("attempts"),
          },
          code,
        )
      ) {
        transaction.update(sessionRef, {
          attempts: sessionSnap.get("attempts") + 1,
        });
        return { invalid: true };
      }
      for (const itemRef of [foundRef, lostRef]) {
        transaction.update(itemRef, { status: "recovered" });
        transaction.delete(ref("vectors", itemRef.id));
      }
      transaction.delete(sessionRef);
      transitionStatus("recovered");
      notify(
        transaction,
        targetId + "confirmed",
        userId,
        "Handover confirmed. Item recovered.",
      );
    } else {
      check(false, "Invalid action or claim state", "failed-precondition");
    }
    return { ok: true };
  });
}
