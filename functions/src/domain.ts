import { z } from "zod";
import { createHash, timingSafeEqual } from "node:crypto";
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const short = z.string().trim().min(1).max(120);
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
        (s) =>
          Number.isFinite(Date.parse(s)) &&
          Date.parse(s) <= Date.now() + 300000,
      ),
    evidence: z.string().trim().min(1).max(1500),
    image: z.string().max(2900000).nullish(),
  })
  .strip();
export type Report = z.infer<typeof report>;
export const questions = z
  .object({
    questions: z
      .array(
        z
          .string()
          .trim()
          .min(6)
          .max(240)
          .refine(
            (s) =>
              !/(password|passcode|\bpin\b|unlock code|social security|credit card|bank account)/i.test(
                s,
              ),
          ),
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
export function similarity(a: number[], b: number[]) {
  const dot = (x: number[], y: number[]) =>
    x.reduce((v, n, i) => v + n * y[i], 0);
  return Math.max(
    0,
    Math.min(1, dot(a, b) / (Math.sqrt(dot(a, a) * dot(b, b)) || 1)),
  );
}
export const weights = { visual: 35, text: 30, geo: 15, time: 10, attrs: 10 };
export function rank(a: Report, b: Report, text: number, visual?: number) {
  let total = 0,
    used = 0;
  const reasons: string[] = [];
  function add(w: number, v: number, label: string) {
    used += w;
    total += w * Math.max(0, Math.min(1, v));
    if (v >= 0.7 && label) reasons.push(label);
  }
  if (visual !== undefined) add(weights.visual, visual, "Similar appearance");
  add(weights.text, text, "Similar descriptions");
  if (a.lat != null && a.lng != null && b.lat != null && b.lng != null) {
    const r = Math.PI / 180,
      d =
        Math.sin(((a.lat - b.lat) * r) / 2) ** 2 +
        Math.cos(a.lat * r) *
          Math.cos(b.lat * r) *
          Math.sin(((a.lng - b.lng) * r) / 2) ** 2;
    const km = 12742 * Math.asin(Math.sqrt(Math.min(1, d)));
    add(weights.geo, Math.exp(-km / 12), "Nearby locations");
  } else if (
    a.location &&
    b.location &&
    a.location.toLowerCase() === b.location.toLowerCase()
  )
    add(weights.geo, 1, "Same reported area");
  const hours = (Date.parse(b.date) - Date.parse(a.date)) / 3600000;
  add(
    weights.time,
    hours < -12 ? 0 : Math.exp(-Math.abs(hours) / 168),
    "Compatible dates",
  );
  const keys = (["category", "brand", "color", "model"] as const).filter(
    (k) => a[k] && b[k],
  );
  for (const k of keys)
    add(
      weights.attrs / keys.length,
      Number(a[k].toLowerCase() === b[k].toLowerCase()),
      "Matching " + k,
    );
  const score = Math.round((100 * total) / used);
  return {
    score,
    reasons,
    confidence: score >= 85 ? "high" : score >= 65 ? "potential" : "low",
  };
}
export function validCode(
  c: { expires: number; digest: string; attempts: number; status: string },
  code: string,
) {
  return (
    c.status === "handover scheduled" &&
    c.attempts < 5 &&
    c.expires > Date.now() &&
    timingSafeEqual(Buffer.from(c.digest), Buffer.from(hash(code)))
  );
}
