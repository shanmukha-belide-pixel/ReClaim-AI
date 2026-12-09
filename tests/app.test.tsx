import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../main";

describe("App UI & Accessibility", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    location.hash = "#home";
    window.scrollTo = vi.fn();
    HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders accessible landmarks without login or signup links", () => {
    const { container } = render(<App />);

    expect(screen.queryByRole("link", { name: /log in/i })).toBeNull();
    expect(screen.queryByRole("link", { name: /get started/i })).toBeNull();
    expect(
      screen.getAllByRole("link", { name: "Dashboard" }).length,
    ).toBeGreaterThanOrEqual(1);

    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toBeTruthy();
    expect(screen.getByRole("banner")).toBeTruthy();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeTruthy();
    expect(screen.getByRole("main")).toBeTruthy();
    expect(screen.getByRole("contentinfo")).toBeTruthy();

    const svgs = container.querySelectorAll("svg");
    expect(svgs.length).toBeGreaterThan(0);
    svgs.forEach((svg) => {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
    });

    const buttons = container.querySelectorAll("button");
    buttons.forEach((button) => {
      expect(button.getAttribute("type")).toMatch(/^(button|submit)$/);
    });
  });

  it("toggles theme and mobile navigation ARIA state", () => {
    render(<App />);
    const themeButton = screen.getByRole("button", {
      name: /switch to light theme/i,
    });
    expect(themeButton.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(themeButton);
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(themeButton.getAttribute("aria-pressed")).toBe("true");

    const menuButton = screen.getByRole("button", { name: /open menu/i });
    expect(menuButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menuButton);
    expect(menuButton.getAttribute("aria-expanded")).toBe("true");
  });

  it("routes #login and #signup directly to dashboard without an auth wall", async () => {
    location.hash = "#login";
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    });
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it("submits lost and found reports without login, computes matches, and browses redacted items", async () => {
    const pastDate = new Date(Date.now() - 3600_000).toISOString().slice(0, 16);
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /I lost something/i }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Report a lost item" }),
      ).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText(/Item name/i), {
      target: { value: "Black Backpack SN88811" },
    });
    fireEvent.change(screen.getByLabelText(/Category/i), {
      target: { value: "Bags" },
    });
    fireEvent.change(screen.getByLabelText(/Date and time lost/i), {
      target: { value: pastDate },
    });
    fireEvent.change(screen.getByLabelText(/Item description/i), {
      target: { value: "Black canvas bag email test@example.com" },
    });
    fireEvent.change(screen.getByLabelText(/Public place or neighborhood/i), {
      target: { value: "45 Main St, Downtown" },
    });
    fireEvent.change(screen.getByLabelText(/Private identifying details/i), {
      target: { value: "Blue keychain inside pocket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit report" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Report found" }));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Report a found item" }),
      ).toBeTruthy();
    });
    fireEvent.change(screen.getByLabelText(/Item name/i), {
      target: { value: "Black Backpack" },
    });
    fireEvent.change(screen.getByLabelText(/Category/i), {
      target: { value: "Bags" },
    });
    fireEvent.change(screen.getByLabelText(/Date and time found/i), {
      target: { value: pastDate },
    });
    fireEvent.change(screen.getByLabelText(/Item description/i), {
      target: { value: "Found black canvas bag" },
    });
    fireEvent.change(screen.getByLabelText(/Public place or neighborhood/i), {
      target: { value: "Downtown" },
    });
    fireEvent.change(screen.getByLabelText(/Private identifying details/i), {
      target: { value: "Blue keychain inside pocket" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit report" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Overview" })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole("button", { name: "Matches" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Verify ownership" }),
      ).toBeTruthy();
    });

    location.hash = "#browse";
    fireEvent(window, new HashChangeEvent("hashchange"));
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "Browse items" }),
      ).toBeTruthy();
    });
    expect(
      screen.getAllByRole("heading", { level: 2, name: /Backpack/ }),
    ).toHaveLength(2);
    expect(screen.queryByText(/SN88811/)).toBeNull();
  });
});
