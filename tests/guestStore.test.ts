import { beforeEach, describe, expect, it } from "vitest";
import {
  addLocalItem,
  answerLocalClaim,
  computeLocalMatches,
  createLocalClaim,
  deleteLocalItem,
  generateLocalCode,
  getLocalBrowseItems,
  getLocalDashboard,
  getLocalItems,
  markLocalAlertRead,
  redactPublicText,
  redeemLocalCode,
  reviewLocalClaim,
  scheduleLocalHandover,
  sendLocalMessage,
  updateLocalItem,
  validateReportInput,
} from "../guestStore";

const pastIso = new Date(Date.now() - 3600_000).toISOString();

describe("guestStore", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("redacts emails, URLs, phones, and serial codes from public text", () => {
    const raw =
      "Call +1 (555) 123-4567 or email owner@example.com or visit https://site.test SN998812";
    const redacted = redactPublicText(raw);
    expect(redacted).not.toMatch(
      /555|example\.com|https:\/\/site\.test|SN998812/,
    );
    expect(redacted).toContain("[hidden]");
  });

  it("rejects empty fields, future dates, and sensitive tokens", () => {
    expect(() =>
      validateReportInput({
        type: "lost",
        name: "",
        category: "Bags",
        brand: "",
        model: "",
        color: "",
        date: pastIso,
        description: "Backpack",
        location: "Library",
        evidence: "Sticker",
      }),
    ).toThrow(/required/i);

    const futureIso = new Date(Date.now() + 86400_000).toISOString();
    expect(() =>
      validateReportInput({
        type: "lost",
        name: "Phone",
        category: "Electronics",
        brand: "",
        model: "",
        color: "",
        date: futureIso,
        description: "Black phone",
        location: "Station",
        evidence: "Case",
      }),
    ).toThrow(/future/i);

    expect(() =>
      validateReportInput({
        type: "lost",
        name: "Phone",
        category: "Electronics",
        brand: "",
        model: "",
        color: "",
        date: pastIso,
        description: "PIN 1234",
        location: "Station",
        evidence: "Case",
      }),
    ).toThrow(/passwords, PINs/i);
  });

  it("stores reports, redacts public browse listings, and computes matches", () => {
    const lost = addLocalItem({
      type: "lost",
      name: "Black Backpack SN12345",
      category: "Bags",
      brand: "Peak",
      model: "Everyday",
      color: "Black",
      date: pastIso,
      description: "Canvas backpack lost near mail@test.org",
      location: "123 Elm St, Central Park, NY",
      evidence: "Blue lining inside pocket",
    });

    const browse = getLocalBrowseItems();
    expect(browse).toHaveLength(1);
    expect(JSON.stringify(browse[0])).not.toMatch(
      /Blue lining|SN12345|mail@test\.org|123/,
    );

    const found = addLocalItem({
      type: "found",
      name: "Black Backpack",
      category: "Bags",
      brand: "Peak",
      model: "Everyday",
      color: "Black",
      date: pastIso,
      description: "Found black canvas backpack",
      location: "Central Park, NY",
      evidence: "Blue lining inside top pocket",
    });

    const matches = computeLocalMatches(getLocalItems());
    expect(matches).toHaveLength(1);
    expect(matches[0].lostId).toBe(lost.id);
    expect(matches[0].foundId).toBe(found.id);
    expect(matches[0].score).toBeGreaterThanOrEqual(75);
  });

  it("supports editing, rematching, and deleting open reports", () => {
    const item = addLocalItem({
      type: "lost",
      name: "Silver Keys",
      category: "Keys",
      brand: "",
      model: "",
      color: "Silver",
      date: pastIso,
      description: "Keyring with two keys",
      location: "North Gate",
      evidence: "Red tag",
    });

    const updated = updateLocalItem(item.id, {
      name: "Brass Keys",
      category: "Keys",
      brand: "Yale",
      model: "",
      color: "Gold",
      date: pastIso,
      description: "Brass keyring with two keys",
      location: "North Gate",
      evidence: "Red tag",
    });
    expect(updated.name).toBe("Brass Keys");

    deleteLocalItem(item.id);
    expect(getLocalItems()).toHaveLength(0);
  });

  it("executes full local claim, verification, messaging, and recovery flow", () => {
    addLocalItem({
      type: "lost",
      name: "Wireless Earbuds",
      category: "Electronics",
      brand: "Sony",
      model: "WF1000",
      color: "Black",
      date: pastIso,
      description: "Matte black charging case",
      location: "Campus Cafe",
      evidence: "Scratch on hinge",
    });
    addLocalItem({
      type: "found",
      name: "Sony Earbuds Case",
      category: "Electronics",
      brand: "Sony",
      model: "WF1000",
      color: "Black",
      date: pastIso,
      description: "Matte black earbuds found at cafe",
      location: "Campus Cafe",
      evidence: "Scratch on hinge and sticker",
    });

    const dash = getLocalDashboard();
    expect(dash.matches).toHaveLength(1);
    const matchId = dash.matches[0].id;

    const claim = createLocalClaim(matchId);
    expect(claim.status).toBe("verification pending");

    answerLocalClaim(claim.id, [
      "Scratch on hinge",
      "Black Sony",
      "Sticker on case",
    ]);
    expect(getLocalDashboard().claims[0].result?.assessment).toBe("consistent");

    reviewLocalClaim(claim.id, "approved");
    expect(getLocalBrowseItems()).toHaveLength(0);

    scheduleLocalHandover(claim.id, "Main Library front desk at 4pm");
    sendLocalMessage(claim.id, "I am wearing a green jacket.");
    expect(getLocalDashboard().claims[0].messages).toHaveLength(1);

    const code = generateLocalCode(claim.id);
    expect(code).toMatch(/^\d{6}$/);

    expect(() => redeemLocalCode(claim.id, "000000")).toThrow(/invalid/i);
    redeemLocalCode(claim.id, code);

    const finalDash = getLocalDashboard();
    expect(finalDash.claims[0].status).toBe("recovered");
    expect(finalDash.items.every((i) => i.status === "recovered")).toBe(true);

    const firstAlert = finalDash.notifications[0];
    markLocalAlertRead(firstAlert.id);
    expect(getLocalDashboard().notifications[0].read).toBe(true);
  });

  it("locks recovery code after 5 failed attempts", () => {
    addLocalItem({
      type: "lost",
      name: "Blue Wallet",
      category: "Wallet",
      brand: "",
      model: "",
      color: "Blue",
      date: pastIso,
      description: "Blue leather wallet",
      location: "Train Station",
      evidence: "Transit pass",
    });
    addLocalItem({
      type: "found",
      name: "Blue Wallet",
      category: "Wallet",
      brand: "",
      model: "",
      color: "Blue",
      date: pastIso,
      description: "Blue leather wallet at platform",
      location: "Train Station",
      evidence: "Transit pass inside",
    });
    const matchId = getLocalDashboard().matches[0].id;
    createLocalClaim(matchId);
    answerLocalClaim(matchId, ["Transit pass", "Blue", "Pass"]);
    reviewLocalClaim(matchId, "approved");
    scheduleLocalHandover(matchId, "Station security desk");
    generateLocalCode(matchId);

    for (let i = 0; i < 5; i++) {
      expect(() => redeemLocalCode(matchId, "111111")).toThrow(/invalid/i);
    }
    expect(() => redeemLocalCode(matchId, "111111")).toThrow(/locked/i);
  });
});
