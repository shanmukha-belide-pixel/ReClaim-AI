import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  ArrowRight,
  BrainCircuit,
  Camera,
  Handshake,
  MapPin,
  Menu,
  Moon,
  PackagePlus,
  ScanSearch,
  Search,
  Sparkles,
  Sun,
  X,
} from "lucide-react";
import "@fontsource-variable/manrope";
import Account from "./Account";
import { api, auth } from "./client";
import {
  LOCAL_CHANGE_EVENT,
  getLocalBrowseItems,
  type ItemSummary,
} from "./guestStore";
import Report from "./Report";
import "./style.css";

const currentRoute = () => location.hash.slice(1) || "home";

function navigate(page: string) {
  location.hash = page;
}

const PAGE_TITLES: Record<string, string> = {
  home: "ReClaim AI — Lost & Found",
  how: "How it works — ReClaim AI",
  browse: "Browse items — ReClaim AI",
  lost: "Report a lost item — ReClaim AI",
  found: "Report a found item — ReClaim AI",
  dashboard: "Dashboard — ReClaim AI",
  matches: "Matches — ReClaim AI",
  claims: "Claims — ReClaim AI",
  notifications: "Notifications — ReClaim AI",
  profile: "Profile — ReClaim AI",
  admin: "Admin — ReClaim AI",
};

const WORKFLOW_STEPS = [
  [
    Camera,
    "Report an item",
    "Add a photo, a description, and where you lost or found it.",
  ],
  [
    BrainCircuit,
    "AI finds matches",
    "AI compares photos, details, locations, and dates across reports.",
  ],
  [
    Handshake,
    "Verify & recover",
    "Confirm ownership privately and arrange a safe handover.",
  ],
] as const;

function Home() {
  return (
    <>
      <section className="hero wrap" aria-labelledby="hero-heading">
        <div className="copy">
          <span className="badge">
            <Sparkles size={15} aria-hidden="true" /> AI-powered lost &amp;
            found
          </span>
          <h1 id="hero-heading">
            Lost something?
            <br />
            <span>Let AI find it.</span>
          </h1>
          <p>
            ReClaim AI connects lost and found reports using smart image,
            description, and location matching.
          </p>
          <div className="actions">
            <button
              type="button"
              className="btn primary"
              onClick={() => navigate("lost")}
            >
              <Search aria-hidden="true" />I lost something
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => navigate("found")}
            >
              <PackagePlus aria-hidden="true" />I found something
            </button>
          </div>
        </div>
        <img
          className="art"
          src={`${import.meta.env.BASE_URL}hero.webp`}
          alt="Purple backpack surrounded by keys, earbuds, and a location pin"
        />
      </section>

      <section id="how" aria-labelledby="how-heading">
        <div className="wrap">
          <h2 id="how-heading">How it works</h2>
          <div className="steps">
            {WORKFLOW_STEPS.map(([Icon, title, detail], index) => (
              <article key={title}>
                <div>
                  <b>
                    <Icon size={26} aria-hidden="true" />
                  </b>
                  <span aria-hidden="true">0{index + 1}</span>
                </div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </article>
            ))}
          </div>
          <button
            type="button"
            className="more"
            onClick={() => navigate("browse")}
          >
            Browse items <ArrowRight size={18} aria-hidden="true" />
          </button>
        </div>
      </section>
    </>
  );
}

function Browse() {
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [statusMessage, setStatusMessage] = useState("Loading reports…");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedType, setSelectedType] = useState("");

  useEffect(() => {
    if (!auth) {
      const loadLocal = () => {
        setItems(getLocalBrowseItems());
        setStatusMessage("");
      };
      loadLocal();
      window.addEventListener(LOCAL_CHANGE_EVENT, loadLocal);
      window.addEventListener("storage", loadLocal);
      return () => {
        window.removeEventListener(LOCAL_CHANGE_EVENT, loadLocal);
        window.removeEventListener("storage", loadLocal);
      };
    }

    api<ItemSummary[]>({ action: "browse" })
      .then((rows) => {
        setItems(rows);
        setStatusMessage("");
      })
      .catch((error: Error) => setStatusMessage(error.message));
  }, []);

  const filtered = items.filter(
    (item) =>
      (!selectedType || selectedType === item.type) &&
      [
        item.name,
        item.category,
        item.location,
        item.description,
        item.brand,
        item.color,
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchQuery.toLowerCase()),
  );

  return (
    <section className="page wrap" aria-labelledby="browse-heading">
      <h1 id="browse-heading">Browse items</h1>
      <div className="actions">
        <label htmlFor="browse-search" className="sr-only">
          Search items or places
        </label>
        <input
          id="browse-search"
          placeholder="Search items or places"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
        />
        <label htmlFor="browse-type" className="sr-only">
          Report type
        </label>
        <select
          id="browse-type"
          value={selectedType}
          onChange={(event) => setSelectedType(event.target.value)}
        >
          <option value="">All reports</option>
          <option value="lost">Lost</option>
          <option value="found">Found</option>
        </select>
      </div>

      {!filtered.length && (
        <p role="status" aria-live="polite">
          {statusMessage ||
            "No reports yet. Submit a lost or found report to see it here."}
        </p>
      )}

      <div className="steps">
        {filtered.map((item) => (
          <article key={item.id}>
            <strong>
              {item.type} · {new Date(item.date).toLocaleDateString()}
            </strong>
            <h2>{item.name}</h2>
            {[item.color, item.brand, item.model].filter(Boolean).length >
              0 && (
              <p>
                {[item.color, item.brand, item.model]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            <a
              href={
                "https://www.google.com/maps/search/?api=1&query=" +
                encodeURIComponent(item.location)
              }
              target="_blank"
              rel="noopener noreferrer"
            >
              <MapPin size={15} aria-hidden="true" />
              {item.location}
            </a>
            <button
              type="button"
              className="btn"
              onClick={() => navigate(item.type === "lost" ? "found" : "lost")}
            >
              Report a possible match
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

/** Top-level application shell with accessible landmarks, theme persistence, and hash routing. */
export function App() {
  const [page, setPage] = useState(currentRoute);
  const [user, setUser] = useState<User | null>(null);
  const [light, setLight] = useState(localStorage.theme === "light");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const syncRoute = () => {
      const next = currentRoute();
      setPage(next);
      setMenuOpen(false);
      document.title = PAGE_TITLES[next] || "ReClaim AI — Lost & Found";
      requestAnimationFrame(() =>
        next === "how"
          ? document.getElementById("how")?.scrollIntoView()
          : window.scrollTo(0, 0),
      );
    };
    window.addEventListener("hashchange", syncRoute);
    syncRoute();
    const unsubscribe = auth
      ? onAuthStateChanged(auth, (signedInUser) => setUser(signedInUser))
      : undefined;
    return () => {
      window.removeEventListener("hashchange", syncRoute);
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
    localStorage.theme = light ? "light" : "dark";
  }, [light]);

  const accountPage =
    ["login", "signup"].includes(page) || (!user && page === "profile")
      ? "dashboard"
      : page;

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <header>
        <div className="wrap bar">
          <a href="#home" className="logo">
            <ScanSearch size={35} strokeWidth={2.4} aria-hidden="true" />
            ReClaim <span>AI</span>
          </a>
          <nav
            id="primary-navigation"
            aria-label="Primary"
            className={menuOpen ? "show" : ""}
          >
            {Object.entries({
              home: "Home",
              browse: "Browse items",
              how: "How it works",
            }).map(([routeKey, label]) => (
              <a
                href={"#" + routeKey}
                key={routeKey}
                aria-current={page === routeKey ? "page" : undefined}
                className={page === routeKey ? "active" : ""}
                onClick={() => setMenuOpen(false)}
              >
                {label}
              </a>
            ))}
          </nav>
          <div className="right">
            <button
              type="button"
              className="theme"
              aria-pressed={light}
              aria-label={
                light ? "Switch to dark theme" : "Switch to light theme"
              }
              onClick={() => setLight(!light)}
            >
              {light ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            </button>
            <a className="btn primary" href="#dashboard">
              Dashboard
            </a>
            <button
              type="button"
              className="mobile"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="primary-navigation"
              onClick={() => setMenuOpen(!menuOpen)}
            >
              {menuOpen ? (
                <X aria-hidden="true" />
              ) : (
                <Menu aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1}>
        {["home", "how"].includes(page) ? (
          <Home />
        ) : page === "browse" ? (
          <Browse />
        ) : page === "lost" || page === "found" ? (
          <Report key={page} type={page} user={user} go={navigate} />
        ) : (
          <Account page={accountPage} go={navigate} user={user} />
        )}
      </main>

      <footer className="footer">
        <div className="wrap footer-bar">
          <p>ReClaim AI · Privacy-first lost and found recovery</p>
          <div className="footer-links">
            <a href="#home">Home</a>
            <a href="#browse">Browse items</a>
            <a href="#lost">Report lost</a>
            <a href="#found">Report found</a>
            <a href="#dashboard">Dashboard</a>
          </div>
        </div>
      </footer>
    </>
  );
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(<App />);
}
