export type ItemType = "lost" | "found";

export type ItemSummary = {
  id: string;
  createdAt: number;
  type: ItemType;
  name: string;
  category: string;
  brand: string;
  model: string;
  color: string;
  date: string;
  description: string;
  location: string;
  status: string;
  reserved?: string;
};

export type StoredGuestItem = ItemSummary & {
  evidence: string;
};

export type MatchRecord = {
  id: string;
  createdAt: number;
  claimant: string;
  finder: string;
  lostId: string;
  foundId: string;
  score: number;
  reasons: string[];
  lost: ItemSummary;
  found: ItemSummary;
};

export type ClaimMessage = {
  id: string;
  createdAt: number;
  sender: string;
  text: string;
};

export type ClaimRecord = {
  id: string;
  createdAt: number;
  matchId: string;
  lostId: string;
  foundId: string;
  claimant: string;
  finder: string;
  status: string;
  questions: string[];
  answers?: string[];
  result?: { assessment: string };
  meeting?: string;
  name: string;
  attempts: number;
  recoveryCode?: string;
  codeAttempts: number;
  messages: ClaimMessage[];
};

export type AlertRecord = {
  id: string;
  createdAt: number;
  text: string;
  read: boolean;
};

export type DashboardData = {
  items: ItemSummary[];
  matches: MatchRecord[];
  claims: ClaimRecord[];
  notifications: AlertRecord[];
  admin: boolean;
};

export type ReportInput = {
  type: ItemType;
  name: string;
  category: string;
  brand: string;
  model: string;
  color: string;
  date: string;
  description: string;
  location: string;
  evidence: string;
};

export const LOCAL_CHANGE_EVENT = "reclaim:local-change";
const ITEMS_KEY = "reclaim-local-items";
const CLAIMS_KEY = "reclaim-local-claims";
const ALERTS_KEY = "reclaim-local-alerts";
const SENSITIVE_PATTERN =
  /(password|passcode|\bpin\b|unlock code|social security|credit card|bank account)/i;

/** Strips emails, URLs, phone numbers, and serial identifiers from public text. */
export function redactPublicText(value: string): string {
  return value
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[hidden]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[hidden]")
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, "[hidden]")
    .replace(/\b[a-zA-Z0-9-]*[0-9][a-zA-Z0-9-]{4,}\b/g, "[hidden]");
}

function readStore<T>(key: string): T[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStore<T>(key: string, value: T[]) {
  localStorage.setItem(key, JSON.stringify(value));
  window.dispatchEvent(new Event(LOCAL_CHANGE_EVENT));
}

function pushAlert(text: string, idPrefix = "alert") {
  const alerts = readStore<AlertRecord>(ALERTS_KEY);
  writeStore(ALERTS_KEY, [
    {
      id: `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: Date.now(),
      text,
      read: false,
    },
    ...alerts.slice(0, 99),
  ]);
}

function toPublicSummary(item: StoredGuestItem): ItemSummary {
  return {
    id: item.id,
    createdAt: item.createdAt,
    type: item.type,
    name: redactPublicText(item.name),
    category: item.category,
    brand: redactPublicText(item.brand),
    model: redactPublicText(item.model),
    color: redactPublicText(item.color),
    date: item.date,
    description: redactPublicText(item.description),
    location: item.location
      .split(",")
      .slice(-2)
      .join(",")
      .replace(/\d+/g, "")
      .trim(),
    status: item.status,
    reserved: item.reserved,
  };
}

/** Validates and normalizes client report inputs before saving. */
export function validateReportInput(input: ReportInput): ReportInput {
  const name = input.name.trim().slice(0, 120);
  const category = input.category.trim().slice(0, 120);
  const description = input.description.trim().slice(0, 1500);
  const location = input.location.trim().slice(0, 300);
  const evidence = input.evidence.trim().slice(0, 1500);
  const parsedDate = Date.parse(input.date);

  if (!name || !category || !description || !location || !evidence) {
    throw new Error("Please complete all required report fields.");
  }
  if (!Number.isFinite(parsedDate) || parsedDate > Date.now() + 300000) {
    throw new Error("Enter a valid date and time that is not in the future.");
  }
  if (
    SENSITIVE_PATTERN.test([name, description, location, evidence].join(" "))
  ) {
    throw new Error(
      "Do not include passwords, PINs, card numbers, or government IDs.",
    );
  }
  return {
    type: input.type === "found" ? "found" : "lost",
    name,
    category,
    brand: input.brand.trim().slice(0, 100),
    model: input.model.trim().slice(0, 100),
    color: input.color.trim().slice(0, 100),
    date: new Date(parsedDate).toISOString(),
    description,
    location,
    evidence,
  };
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((token) => token.length > 1),
  );
}

function scoreLocalPair(
  lost: StoredGuestItem,
  found: StoredGuestItem,
): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let weightedTotal = 0;
  let totalWeight = 0;

  const addSignal = (weight: number, ratio: number, label: string) => {
    totalWeight += weight;
    weightedTotal += weight * Math.max(0, Math.min(1, ratio));
    if (ratio >= 0.65 && label) reasons.push(label);
  };

  const lostText = tokenize(
    [
      lost.name,
      lost.brand,
      lost.model,
      lost.color,
      lost.category,
      lost.description,
    ].join(" "),
  );
  const foundText = tokenize(
    [
      found.name,
      found.brand,
      found.model,
      found.color,
      found.category,
      found.description,
    ].join(" "),
  );
  const overlap = [...lostText].filter((word) => foundText.has(word)).length;
  const union = new Set([...lostText, ...foundText]).size || 1;
  addSignal(40, Math.min(1, (overlap * 2) / union), "Similar descriptions");

  const lostLoc = tokenize(lost.location);
  const foundLoc = tokenize(found.location);
  const locOverlap = [...lostLoc].filter((word) => foundLoc.has(word)).length;
  addSignal(
    20,
    lost.location.toLowerCase() === found.location.toLowerCase()
      ? 1
      : locOverlap > 0
        ? Math.min(
            1,
            locOverlap / Math.max(1, Math.min(lostLoc.size, foundLoc.size)),
          )
        : 0,
    "Same reported area",
  );

  const hoursApart = (Date.parse(found.date) - Date.parse(lost.date)) / 3600000;
  addSignal(
    15,
    hoursApart < -12 ? 0 : Math.exp(-Math.abs(hoursApart) / 168),
    "Compatible dates",
  );

  const attrKeys = (["category", "brand", "color", "model"] as const).filter(
    (key) => lost[key] && found[key],
  );
  for (const key of attrKeys) {
    addSignal(
      25 / attrKeys.length,
      Number(lost[key].toLowerCase() === found[key].toLowerCase()),
      "Matching " + key,
    );
  }

  return {
    score: Math.round((100 * weightedTotal) / (totalWeight || 1)),
    reasons,
  };
}

/** Computes candidate matches across locally stored lost and found reports. */
export function computeLocalMatches(items: StoredGuestItem[]): MatchRecord[] {
  const lostItems = items.filter(
    (item) => item.type === "lost" && item.status !== "recovered",
  );
  const foundItems = items.filter(
    (item) => item.type === "found" && item.status !== "recovered",
  );
  const matches: MatchRecord[] = [];

  for (const lost of lostItems) {
    for (const found of foundItems) {
      if (
        lost.category.trim().toLowerCase() !==
        found.category.trim().toLowerCase()
      ) {
        continue;
      }
      const { score, reasons } = scoreLocalPair(lost, found);
      if (score < 50) continue;
      matches.push({
        id: `${lost.id}_${found.id}`,
        createdAt: Math.max(lost.createdAt, found.createdAt),
        claimant: "guest",
        finder: "guest",
        lostId: lost.id,
        foundId: found.id,
        score,
        reasons,
        lost: toPublicSummary(lost),
        found: toPublicSummary(found),
      });
    }
  }
  return matches.sort((a, b) => b.score - a.score);
}

export function getLocalItems(): StoredGuestItem[] {
  return readStore<StoredGuestItem>(ITEMS_KEY);
}

export function getLocalBrowseItems(): ItemSummary[] {
  return getLocalItems()
    .filter((item) => item.status !== "recovered" && !item.reserved)
    .map(toPublicSummary);
}

/** Saves a new local report and creates a match-check alert if candidates exist. */
export function addLocalItem(rawInput: ReportInput): StoredGuestItem {
  const clean = validateReportInput(rawInput);
  const items = getLocalItems();
  const created: StoredGuestItem = {
    ...clean,
    id: crypto.randomUUID?.() || String(Date.now()),
    createdAt: Date.now(),
    status: "searching",
  };
  const nextItems = [created, ...items];
  const matches = computeLocalMatches(nextItems);
  const matchedIds = new Set(
    matches.flatMap((match) => [match.lostId, match.foundId]),
  );
  const syncedItems = nextItems.map((item) =>
    item.status !== "recovered" && matchedIds.has(item.id)
      ? { ...item, status: "match found" }
      : item,
  );
  writeStore(ITEMS_KEY, syncedItems);
  pushAlert(
    matchedIds.has(created.id)
      ? `Match found for your ${created.type} report: ${created.name}`
      : `${created.type === "lost" ? "Lost" : "Found"} report saved: ${created.name}`,
  );
  return created;
}

/** Updates an editable local report and recomputes local matches. */
export function updateLocalItem(
  itemId: string,
  updates: Omit<ReportInput, "type">,
): StoredGuestItem {
  const items = getLocalItems();
  const existing = items.find((item) => item.id === itemId);
  if (!existing) throw new Error("Report not found.");
  if (existing.status === "recovered" || existing.reserved) {
    throw new Error("Recovered or reserved reports cannot be edited.");
  }
  const clean = validateReportInput({ ...updates, type: existing.type });
  const nextItems = items.map((item) =>
    item.id === itemId ? { ...item, ...clean, status: "searching" } : item,
  );
  const matches = computeLocalMatches(nextItems);
  const matchedIds = new Set(
    matches.flatMap((match) => [match.lostId, match.foundId]),
  );
  const synced = nextItems.map((item) =>
    item.status === "recovered"
      ? item
      : {
          ...item,
          status: matchedIds.has(item.id) ? "match found" : "searching",
        },
  );
  writeStore(ITEMS_KEY, synced);
  pushAlert(`Updated report and refreshed matches: ${clean.name}`);
  return synced.find((item) => item.id === itemId)!;
}

/** Deletes an unrecovered local report and cleans up dependent claims. */
export function deleteLocalItem(itemId: string) {
  const items = getLocalItems();
  const existing = items.find((item) => item.id === itemId);
  if (!existing) return;
  if (existing.status === "recovered" || existing.reserved) {
    throw new Error("Recovered or reserved reports cannot be deleted.");
  }
  const remaining = items.filter((item) => item.id !== itemId);
  writeStore(ITEMS_KEY, remaining);
  const claims = readStore<ClaimRecord>(CLAIMS_KEY).filter(
    (claim) => claim.lostId !== itemId && claim.foundId !== itemId,
  );
  writeStore(CLAIMS_KEY, claims);
  pushAlert(`Removed report: ${existing.name}`);
}

export function markLocalAlertRead(id: string) {
  const alerts = readStore<AlertRecord>(ALERTS_KEY);
  writeStore(
    ALERTS_KEY,
    alerts.map((alert) => (alert.id === id ? { ...alert, read: true } : alert)),
  );
}

export function createLocalClaim(matchId: string): ClaimRecord {
  const items = getLocalItems();
  const match = computeLocalMatches(items).find((m) => m.id === matchId);
  if (!match) throw new Error("Match no longer available.");
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  const existing = claims.find((c) => c.matchId === matchId);
  if (existing) return existing;

  const newClaim: ClaimRecord = {
    id: matchId,
    createdAt: Date.now(),
    matchId,
    lostId: match.lostId,
    foundId: match.foundId,
    claimant: "guest",
    finder: "guest",
    status: "verification pending",
    questions: [
      `What distinct mark or detail inside the ${match.found.category} identifies it?`,
      "Which color or brand detail confirms this item is yours?",
      "What contents or accessory accompanied the item?",
    ],
    name: match.found.name,
    attempts: 0,
    codeAttempts: 0,
    messages: [],
  };
  writeStore(CLAIMS_KEY, [newClaim, ...claims]);
  pushAlert("Answer the ownership questions to verify your local claim.");
  return newClaim;
}

export function answerLocalClaim(claimId: string, answers: string[]) {
  const items = getLocalItems();
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  const claim = claims.find((c) => c.id === claimId);
  if (!claim || claim.status !== "verification pending") {
    throw new Error("Claim is not awaiting verification.");
  }
  if (claim.attempts >= 3) {
    throw new Error("Verification attempt limit reached.");
  }
  const foundItem = items.find((i) => i.id === claim.foundId);
  const evidenceTokens = tokenize(
    [
      foundItem?.evidence || "",
      foundItem?.color || "",
      foundItem?.brand || "",
      foundItem?.description || "",
    ].join(" "),
  );
  const answerTokens = tokenize(answers.join(" "));
  const hits = [...answerTokens].filter((t) => evidenceTokens.has(t)).length;
  const assessment =
    hits >= 2 ? "consistent" : hits === 1 ? "inconclusive" : "inconsistent";

  writeStore(
    CLAIMS_KEY,
    claims.map((c) =>
      c.id === claimId
        ? {
            ...c,
            status: "under review",
            answers,
            attempts: c.attempts + 1,
            result: { assessment },
          }
        : c,
    ),
  );
  pushAlert(`Verification answers submitted (${assessment}).`);
}

export function reviewLocalClaim(
  claimId: string,
  decision: "approved" | "rejected" | "disputed",
) {
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  const claim = claims.find((c) => c.id === claimId);
  if (!claim || !["under review", "disputed"].includes(claim.status)) {
    throw new Error("Claim is not ready for review.");
  }
  if (decision === "approved") {
    const items = getLocalItems().map((item) =>
      item.id === claim.foundId || item.id === claim.lostId
        ? { ...item, reserved: claimId }
        : item,
    );
    writeStore(ITEMS_KEY, items);
  }
  writeStore(
    CLAIMS_KEY,
    claims.map((c) => (c.id === claimId ? { ...c, status: decision } : c)),
  );
  pushAlert(`Claim marked ${decision}.`);
}

export function scheduleLocalHandover(claimId: string, meeting: string) {
  const cleanMeeting = meeting.trim().slice(0, 350);
  if (cleanMeeting.length < 3) throw new Error("Enter a valid meeting place.");
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  writeStore(
    CLAIMS_KEY,
    claims.map((c) =>
      c.id === claimId && c.status === "approved"
        ? { ...c, status: "handover scheduled", meeting: cleanMeeting }
        : c,
    ),
  );
  pushAlert("Handover meeting scheduled.");
}

export function sendLocalMessage(claimId: string, text: string) {
  const cleanText = text.trim().slice(0, 1200);
  if (!cleanText) throw new Error("Enter a message.");
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  writeStore(
    CLAIMS_KEY,
    claims.map((c) =>
      c.id === claimId
        ? {
            ...c,
            messages: [
              ...c.messages,
              {
                id: String(Date.now()),
                createdAt: Date.now(),
                sender: "guest",
                text: cleanText,
              },
            ],
          }
        : c,
    ),
  );
}

export function generateLocalCode(claimId: string): string {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  writeStore(
    CLAIMS_KEY,
    claims.map((c) =>
      c.id === claimId && c.status === "handover scheduled"
        ? { ...c, recoveryCode: code, codeAttempts: 0 }
        : c,
    ),
  );
  return code;
}

export function redeemLocalCode(claimId: string, code: string) {
  const claims = readStore<ClaimRecord>(CLAIMS_KEY);
  const claim = claims.find((c) => c.id === claimId);
  if (!claim || claim.status !== "handover scheduled") {
    throw new Error("Handover must be scheduled first.");
  }
  if (claim.codeAttempts >= 5) {
    throw new Error(
      "Code locked after 5 failed attempts. Generate a new code.",
    );
  }
  if (!claim.recoveryCode || claim.recoveryCode !== code.trim()) {
    writeStore(
      CLAIMS_KEY,
      claims.map((c) =>
        c.id === claimId ? { ...c, codeAttempts: c.codeAttempts + 1 } : c,
      ),
    );
    throw new Error("Code invalid. Check the 6-digit code and try again.");
  }
  const items = getLocalItems().map((item) =>
    item.id === claim.foundId || item.id === claim.lostId
      ? { ...item, status: "recovered", reserved: undefined }
      : item,
  );
  writeStore(ITEMS_KEY, items);
  writeStore(
    CLAIMS_KEY,
    claims.map((c) =>
      c.id === claimId
        ? { ...c, status: "recovered", recoveryCode: undefined }
        : c,
    ),
  );
  pushAlert("Handover confirmed. Item marked as recovered.");
}

export function getLocalDashboard(): DashboardData {
  const items = getLocalItems();
  return {
    items: items.map(toPublicSummary),
    matches: computeLocalMatches(items),
    claims: readStore<ClaimRecord>(CLAIMS_KEY),
    notifications: readStore<AlertRecord>(ALERTS_KEY),
    admin: false,
  };
}
