import { it, expect } from "vitest";
import {
  hash,
  questions,
  rank,
  redactIdentifiers,
  report,
  reportEdit,
  similarity,
  validCode,
  verdict,
} from "./src/domain";
import { check, photo } from "./src/services";
import { summary } from "./src/workflow";

const sampleData = {
  type: "lost" as const,
  name: "Bag",
  category: "Bags",
  description: "canvas",
  date: "2025-01-01T10:00:00.000Z",
  location: "23 Private Street, Pune, India",
  evidence: "blue lining",
};
const sampleItem = report.parse(sampleData);

it("accepts reports without optional attributes", () =>
  expect(sampleItem.brand).toBe(""));

it("rejects invalid coordinates", () =>
  expect(report.safeParse({ ...sampleData, lat: 91 }).success).toBe(false));

it("rejects future dates more than five minutes ahead", () => {
  const futureDate = new Date(Date.now() + 600_000).toISOString();
  expect(report.safeParse({ ...sampleData, date: futureDate }).success).toBe(
    false,
  );
});

it("rejects empty evidence", () =>
  expect(report.safeParse({ ...sampleData, evidence: "" }).success).toBe(
    false,
  ));

it("validates editable report payloads", () => {
  expect(
    reportEdit.safeParse({
      id: "item-123",
      name: "Bag",
      category: "Bags",
      description: "canvas bag",
      location: "Pune",
      date: "2025-01-01T10:00:00.000Z",
      evidence: "blue lining",
    }).success,
  ).toBe(true);
  expect(
    reportEdit.safeParse({
      id: "bad/id",
      name: "Bag",
      category: "Bags",
      description: "canvas bag",
      location: "Pune",
      date: "2025-01-01T10:00:00.000Z",
      evidence: "blue lining",
    }).success,
  ).toBe(false);
});

it("rejects invalid upload signatures", async () =>
  await expect(photo("data:image/jpeg;base64,YWJj")).rejects.toThrow());

it("rejects an unauthorized action", () =>
  expect(() => check(false)).toThrow());

it("removes private evidence, owner, street, phones, URLs, and serial numbers from summaries", () => {
  const output = JSON.stringify(
    summary(
      {
        ...sampleItem,
        name: "Bag SN99887",
        description:
          "canvas call +1 (555) 123-4567 or https://example.com or a@b.com",
        owner: "1234",
        status: "searching",
        hasImage: false,
      },
      "x",
    ),
  );
  expect(output).not.toMatch(
    /lining|1234|Private Street|SN99887|555|example\.com|a@b\.com/,
  );
  expect(redactIdentifiers("Call 9876543210")).toBe("Call [hidden]");
});

it("redistributes missing visual weight", () =>
  expect(rank(sampleItem, sampleItem, 1).score).toEqual(100));

it("weights a dissimilar photo", () =>
  expect(rank(sampleItem, sampleItem, 1, 0).score).toEqual(65));

it("scores nearby coordinates higher than distant ones", () => {
  const near = rank(
    { ...sampleItem, lat: 18.52, lng: 73.85 },
    { ...sampleItem, lat: 18.525, lng: 73.855 },
    1,
  );
  const far = rank(
    { ...sampleItem, lat: 18.52, lng: 73.85 },
    { ...sampleItem, lat: 28.61, lng: 77.2 },
    1,
  );
  expect(near.score).toBeGreaterThan(far.score);
  expect(near.reasons).toContain("Nearby locations");
});

it("penalizes found items reported more than 12 hours before lost time", () => {
  const earlierFound = { ...sampleItem, date: "2024-12-30T10:00:00.000Z" };
  const result = rank(sampleItem, earlierFound, 1);
  expect(result.reasons).not.toContain("Compatible dates");
});

it("scores matching attributes across brand, color, and model", () => {
  const branded = {
    ...sampleItem,
    brand: "Sony",
    color: "Black",
    model: "XM5",
  };
  const mismatch = {
    ...sampleItem,
    brand: "Bose",
    color: "White",
    model: "QC45",
  };
  expect(rank(branded, branded, 1).score).toBe(100);
  expect(rank(branded, mismatch, 1).score).toBeLessThan(90);
});

it("scores orthogonal descriptions as unrelated", () =>
  expect(similarity([1, 0], [0, 1])).toBe(0));

it("rejects requests for sensitive credentials", () => {
  expect(
    questions.safeParse({
      questions: ["What PIN?", "What color?", "Which mark?"],
    }).success,
  ).toBe(false);
  expect(
    questions.safeParse({
      questions: [
        "What is the credit card number?",
        "What color?",
        "Which mark?",
      ],
    }).success,
  ).toBe(false);
});

it("blocks AI approval decisions", () =>
  expect(verdict.safeParse({ assessment: "approved" }).success).toBe(false));

const validSession = {
  digest: hash("246801"),
  expires: Date.now() + 10000,
  attempts: 0,
  status: "handover scheduled",
};

it("accepts valid code", () =>
  expect(validCode(validSession, "246801")).toBe(true));

it("rejects expired code", () =>
  expect(validCode({ ...validSession, expires: 1 }, "246801")).toBe(false));

it("rejects reused code", () =>
  expect(validCode({ ...validSession, status: "recovered" }, "246801")).toBe(
    false,
  ));

it("locks after five attempts", () =>
  expect(validCode({ ...validSession, attempts: 5 }, "246801")).toBe(false));
