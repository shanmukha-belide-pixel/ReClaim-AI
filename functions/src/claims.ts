import { z } from "zod";
import { randomInt } from "node:crypto";
import { hash, questions, verdict, validCode } from "./domain";
import { db, ref, list, check, notify, generate } from "./services";
export const identifier = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export async function claims(
  uid: string,
  d: Record<string, unknown>,
  admin: boolean,
) {
  const a = d.action,
    id = identifier.parse(a === "claim" ? d.matchId : d.claimId),
    claim = ref("claims", id);
  if (a === "claim") {
    const match = ref("matches", id),
      m = (await match.get()).data();
    check(m && m.claimant === uid);
    const found = ref("items", m.foundId),
      lost = ref("items", m.lostId);
    const evidence = (await found.get()).get("evidence");
    const result = await generate(
      'Return {"questions":[3 to 5 short ownership questions]}. Ask open-ended questions about categories of hidden evidence. Never include evidence values, hints, options, passwords, PINs or contact information.',
      { item: m.found.category, evidence },
      questions,
    );
    await db.runTransaction(async (t) => {
      const [prior, f, l] = await t.getAll(claim, found, lost);
      check(
        !prior.exists &&
          ![f, l].some(
            (r) => r.get("reserved") || r.get("status") === "recovered",
          ),
        "Claim already exists or item unavailable",
        "failed-precondition",
      );
      t.create(claim, {
        matchId: id,
        claimant: uid,
        finder: m.finder,
        users: m.users,
        foundId: m.foundId,
        lostId: m.lostId,
        name: m.found.name,
        status: "verification pending",
        ...result,
        createdAt: Date.now(),
      });
      t.create(ref("verificationSessions", id), {
        attempts: 0,
        expires: Date.now() + 86400000,
      });
      notify(
        t,
        id + "verify",
        uid,
        "Answer the ownership questions to continue.",
      );
    });
    return { id, ...result };
  }
  const c = (await claim.get()).data();
  check(c && (c.users.includes(uid) || (admin && a === "review")));
  const finder = c.finder === uid,
    other = finder ? c.claimant : c.finder;
  const messages = ref("conversations", id).collection("messages");
  if (a === "messages")
    return (
      await list(messages.orderBy("createdAt", "desc").limit(100))
    ).reverse();
  if (a === "send") {
    check(["approved", "handover scheduled"].includes(c.status));
    await messages.add({
      sender: uid,
      text: z.string().trim().min(1).max(1200).parse(d.text),
      createdAt: Date.now(),
    });
    return { ok: true };
  }
  const found = ref("items", c.foundId),
    lost = ref("items", c.lostId),
    session = ref("verificationSessions", id);
  let answers: string[] | undefined,
    result: z.infer<typeof verdict> | undefined;
  if (a === "answer") {
    check(!finder && c.status === "verification pending");
    answers = z
      .array(z.string().trim().min(1).max(500))
      .length(c.questions.length)
      .parse(d.answers);
    await db.runTransaction(async (t) => {
      const s = await t.get(session);
      check(
        s.get("attempts") < 3 && s.get("expires") > Date.now(),
        "Verification expired or attempt limit reached",
        "failed-precondition",
      );
      t.update(session, { attempts: s.get("attempts") + 1 });
    });
    result = await generate(
      'Compare the supplied answers against private item evidence. Return only {"assessment":"consistent"|"inconclusive"|"inconsistent"}. Use inconclusive if insufficient evidence. Never decide ownership.',
      {
        answers,
        questions: c.questions,
        evidence: (await found.get()).get("evidence"),
      },
      verdict,
    );
  }
  return db.runTransaction(async (t) => {
    const [current, f, l, s] = await t.getAll(claim, found, lost, session);
    const status = current.get("status");
    check(
      ![f, l].some(
        (x) =>
          x.get("status") === "recovered" ||
          (x.get("reserved") && x.get("reserved") !== id),
      ),
      "Item unavailable",
      "failed-precondition",
    );
    const change = (next: string, extra: Record<string, unknown> = {}) => {
      t.update(claim, { status: next, ...extra });
      t.create(db.collection("auditLogs").doc(), {
        uid,
        claimId: id,
        action: next,
        createdAt: Date.now(),
      });
      notify(t, id + next, other, "Your claim is now " + next + ".");
    };
    if (a === "answer" && result) {
      check(status === "verification pending" && s.get("expires") > Date.now());
      change("under review", {
        answers,
        result,
        flagged: result.assessment === "inconsistent",
      });
    } else if (a === "review") {
      check((finder || admin) && ["under review", "disputed"].includes(status));
      const decision = z
        .enum(["approved", "rejected", "disputed"])
        .parse(d.decision);
      if (decision === "approved")
        for (const item of [found, lost]) t.update(item, { reserved: id });
      change(decision);
    } else if (a === "schedule") {
      check(status === "approved");
      change("handover scheduled", {
        meeting: z.string().trim().min(3).max(350).parse(d.meeting),
      });
    } else if (a === "code") {
      check(!finder && status === "handover scheduled");
      const code = String(randomInt(100000, 1000000));
      t.update(session, {
        digest: hash(code),
        expires: Date.now() + 600000,
        attempts: 0,
      });
      return { code };
    } else if (a === "recover") {
      check(finder && status === "handover scheduled");
      const code = z
        .string()
        .regex(/^\d{6}$/)
        .parse(d.code);
      if (
        !s.get("digest") ||
        !validCode(
          {
            status,
            digest: s.get("digest"),
            expires: s.get("expires"),
            attempts: s.get("attempts"),
          },
          code,
        )
      ) {
        t.update(session, { attempts: s.get("attempts") + 1 });
        return { invalid: true };
      }
      for (const item of [found, lost]) {
        t.update(item, { status: "recovered" });
        t.delete(ref("vectors", item.id));
      }
      t.delete(session);
      change("recovered");
      notify(t, id + "confirmed", uid, "Handover confirmed. Item recovered.");
    } else check(false, "Invalid action or claim state", "failed-precondition");
    return { ok: true };
  });
}
