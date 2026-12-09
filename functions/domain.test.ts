import { it, expect } from "vitest";
import {
  report,
  hash,
  rank,
  similarity,
  questions,
  verdict,
  validCode,
} from "./src/domain";
import { photo, check } from "./src/services";
import { summary } from "./src/workflow";
const data = {
  type: "lost",
  name: "Bag",
  category: "Bags",
  description: "canvas",
  date: "2025-01-01",
  location: "23 Private Street, Pune, India",
  evidence: "blue lining",
};
const item = report.parse(data);
it("accepts reports without optional attributes", () =>
  expect(item.brand).toBe(""));
it("rejects invalid coordinates", () =>
  expect(report.safeParse({ ...data, lat: 91 }).success).toBe(false));
it("rejects empty evidence", () =>
  expect(report.safeParse({ ...data, evidence: "" }).success).toBe(false));
it("rejects invalid upload signatures", async () =>
  await expect(photo("data:image/jpeg;base64,YWJj")).rejects.toThrow());
it("rejects an unauthorized action", () =>
  expect(() => check(false)).toThrow());
it("removes private evidence, owner and street from summaries", () =>
  expect(
    JSON.stringify(
      summary(
        { ...item, owner: "1234", status: "searching", hasImage: false },
        "x",
      ),
    ),
  ).not.toMatch(/lining|1234|Private Street/));
it("redistributes missing visual weight", () =>
  expect(rank(item, item, 1).score).toEqual(100));
it("weights a dissimilar photo", () =>
  expect(rank(item, item, 1, 0).score).toEqual(65));
it("scores orthogonal descriptions as unrelated", () =>
  expect(similarity([1, 0], [0, 1])).toBe(0));
it("rejects requests for a PIN", () =>
  expect(
    questions.safeParse({
      questions: ["What PIN?", "What color?", "Which mark?"],
    }).success,
  ).toBe(false));
it("blocks AI approval decisions", () =>
  expect(verdict.safeParse({ assessment: "approved" }).success).toBe(false));
const c = {
  digest: hash("246801"),
  expires: Date.now() + 10000,
  attempts: 0,
  status: "handover scheduled",
};
it("accepts valid code", () => expect(validCode(c, "246801")).toBe(true));
it("rejects expired code", () =>
  expect(validCode({ ...c, expires: 1 }, "246801")).toBe(false));
it("rejects reused code", () =>
  expect(validCode({ ...c, status: "recovered" }, "246801")).toBe(false));
it("locks after five attempts", () =>
  expect(validCode({ ...c, attempts: 5 }, "246801")).toBe(false));
