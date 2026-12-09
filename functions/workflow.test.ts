import { describe, expect, it, vi } from "vitest";

vi.mock("./src/services", () => ({
  db: {},
  ref: vi.fn(),
  file: vi.fn(),
  embed: vi.fn(),
  secret: {},
  inspect: vi.fn(),
  generate: vi.fn(),
  notify: vi.fn(),
}));

import { summary } from "./src/workflow";

describe("workflow summary redaction", () => {
  it("strips private identifiers and street numbers across all public fields", () => {
    const result = summary(
      {
        type: "found",
        name: "Phone SN12345",
        category: "Electronics",
        brand: "Apple",
        model: "A265099",
        color: "Black",
        date: "2026-04-02T09:00:00.000Z",
        description:
          "Found near https://maps.example.org contact +44 7700 900077 or help@domain.org",
        location: "99 Secret Lane, Pune, India",
        evidence: "Crack near speaker",
        owner: "secret-uid-1",
        hasImage: true,
        status: "searching",
      },
      "item-1",
    );

    expect(result.name).toBe("Phone [hidden]");
    expect(result.model).toBe("[hidden]");
    expect(result.description).not.toMatch(/example\.org|7700|help@domain/);
    expect(result.location).toBe("Pune, India");
    expect(JSON.stringify(result)).not.toMatch(
      /secret-uid-1|Crack near speaker/,
    );
  });
});
