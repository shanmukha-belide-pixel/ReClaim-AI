import { z } from "zod";
import { createHash, timingSafeEqual } from "node:crypto";

/** Computes a SHA-256 hex digest for deterministic IDs and verification codes. */
export const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

export const short = z.string().trim().min(1).max(120);

export const sensitiveTokenPattern =
  /(password|passcode|\bpin\b|unlock code|social security|credit card|bank account)/i;

/** Redacts personal identifiers, URLs, emails, phone numbers, and serial codes from public text. */
export function redactIdentifiers(value: string): string {
  return value
    .replace(/https?:\/\/\S+|www\.\S+/gi, "[hidden]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[hidden]")
    .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, "[hidden]")
    .replace(/\b[a-zA-Z0-9-]*[0-9][a-zA-Z0-9-]{4,}\b/g, "[hidden]");
}

export const attributes = z
  .object({
    category: short,
    color: z.string().max(100),
    brand: z.string().max(100),
    model: z.string().max(100),
    description: z.string().max(1500),
  })
  .strict();

export const report = attributes
  .extend({
    brand: attributes.shape.brand.default(""),
    model: attributes.shape.model.default(""),
    color: attributes.shape.color.default(""),
    type: z.enum(["lost", "found"]),
    name: short,
    category: short,
    description: z.string().trim().min(1).max(1500),
    location: z.string().trim().min(1).max(300),
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    date: z
      .string()
      .refine(
        (rawDate) =>
          Number.isFinite(Date.parse(rawDate)) &&
          Date.parse(rawDate) <= Date.now() + 300000,
      ),
    evidence: z.string().trim().min(1).max(1500),
    image: z.string().max(2900000).nullish(),
  })
  .strip();

export type Report = z.infer<typeof report>;

export const reportEdit = z
  .object({
    id: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    name: short,
    category: short,
    brand: z.string().max(100).default(""),
    model: z.string().max(100).default(""),
    color: z.string().max(100).default(""),
    description: z.string().trim().min(1).max(1500),
    location: z.string().trim().min(1).max(300),
    lat: z.number().min(-90).max(90).nullish(),
    lng: z.number().min(-180).max(180).nullish(),
    date: z
      .string()
      .refine(
        (rawDate) =>
          Number.isFinite(Date.parse(rawDate)) &&
          Date.parse(rawDate) <= Date.now() + 300000,
      ),
    evidence: z.string().trim().min(1).max(1500),
  })
  .strip();

export const questions = z
  .object({
    questions: z
      .array(
        z
          .string()
          .trim()
          .min(6)
          .max(240)
          .refine((questionText) => !sensitiveTokenPattern.test(questionText)),
      )
      .min(3)
      .max(5),
  })
  .strict();

export const verdict = z
  .object({
    assessment: z.enum(["consistent", "inconclusive", "inconsistent"]),
  })
  .strict();

/** Computes clamped cosine similarity between two embedding vectors. */
export function similarity(vectorA: number[], vectorB: number[]) {
  const dot = (left: number[], right: number[]) =>
    left.reduce((acc, value, index) => acc + value * right[index], 0);
  const denom = Math.sqrt(dot(vectorA, vectorA) * dot(vectorB, vectorB)) || 1;
  return Math.max(0, Math.min(1, dot(vectorA, vectorB) / denom));
}

export const weights = { visual: 35, text: 30, geo: 15, time: 10, attrs: 10 };

/** Scores how strongly a lost report and found report match across visual, text, geo, time, and attribute signals. */
export function rank(
  itemA: Report,
  itemB: Report,
  textScore: number,
  visualScore?: number,
) {
  let weightedTotal = 0;
  let usedWeight = 0;
  const reasons: string[] = [];

  function addSignal(weight: number, score: number, label: string) {
    usedWeight += weight;
    const clamped = Math.max(0, Math.min(1, score));
    weightedTotal += weight * clamped;
    if (score >= 0.7 && label) reasons.push(label);
  }

  if (visualScore !== undefined) {
    addSignal(weights.visual, visualScore, "Similar appearance");
  }
  addSignal(weights.text, textScore, "Similar descriptions");

  if (
    itemA.lat != null &&
    itemA.lng != null &&
    itemB.lat != null &&
    itemB.lng != null
  ) {
    const radians = Math.PI / 180;
    const haversine =
      Math.sin(((itemA.lat - itemB.lat) * radians) / 2) ** 2 +
      Math.cos(itemA.lat * radians) *
        Math.cos(itemB.lat * radians) *
        Math.sin(((itemA.lng - itemB.lng) * radians) / 2) ** 2;
    const distanceKm = 12742 * Math.asin(Math.sqrt(Math.min(1, haversine)));
    addSignal(weights.geo, Math.exp(-distanceKm / 12), "Nearby locations");
  } else if (
    itemA.location &&
    itemB.location &&
    itemA.location.toLowerCase() === itemB.location.toLowerCase()
  ) {
    addSignal(weights.geo, 1, "Same reported area");
  }

  const hoursApart =
    (Date.parse(itemB.date) - Date.parse(itemA.date)) / 3600000;
  addSignal(
    weights.time,
    hoursApart < -12 ? 0 : Math.exp(-Math.abs(hoursApart) / 168),
    "Compatible dates",
  );

  const presentAttrs = (
    ["category", "brand", "color", "model"] as const
  ).filter((attrKey) => itemA[attrKey] && itemB[attrKey]);
  for (const attrKey of presentAttrs) {
    addSignal(
      weights.attrs / presentAttrs.length,
      Number(itemA[attrKey].toLowerCase() === itemB[attrKey].toLowerCase()),
      "Matching " + attrKey,
    );
  }

  const score = Math.round((100 * weightedTotal) / usedWeight);
  return {
    score,
    reasons,
    confidence: score >= 85 ? "high" : score >= 65 ? "potential" : "low",
  };
}

/** Validates a 6-digit recovery code using constant-time digest comparison and attempt/expiry guards. */
export function validCode(
  session: {
    expires: number;
    digest: string;
    attempts: number;
    status: string;
  },
  code: string,
) {
  return (
    session.status === "handover scheduled" &&
    session.attempts < 5 &&
    session.expires > Date.now() &&
    timingSafeEqual(Buffer.from(session.digest), Buffer.from(hash(code)))
  );
}
