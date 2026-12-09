import { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { onAuthStateChanged, type User } from "firebase/auth";
import {
  ScanSearch,
  Sun,
  Moon,
  Search,
  PackagePlus,
  Sparkles,
  Camera,
  BrainCircuit,
  Handshake,
  Menu,
  X,
  ArrowRight,
  MapPin,
} from "lucide-react";
import "@fontsource-variable/manrope";
import Account from "./Account";
import { api, auth } from "./client";
import Report from "./Report";
import "./style.css";
const route = () => location.hash.slice(1) || "home";
function go(p: string) {
  location.hash = p;
}
const steps = [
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
      <section className="hero wrap">
        <div className="copy">
          <span className="badge">
            <Sparkles size={15} /> AI-powered lost &amp; found
          </span>
          <h1>
            Lost something?
            <br />
            <span>Let AI find it.</span>
          </h1>
          <p>
            ReClaim AI connects lost and found reports using smart image,
            description, and location matching.
          </p>
          <div className="actions">
            <button className="btn primary" onClick={() => go("lost")}>
              <Search />I lost something
            </button>
            <button className="btn" onClick={() => go("found")}>
              <PackagePlus />I found something
            </button>
          </div>
        </div>
        <img
          className="art"
          src={`${import.meta.env.BASE_URL}hero.webp`}
          alt="Purple backpack surrounded by keys, earbuds and a location pin"
        />
      </section>
      <section id="how">
        <div className="wrap">
          <h2>How it works</h2>
          <div className="steps">
            {steps.map(([Icon, title, detail], i) => (
              <article key={title}>
                <div>
                  <b>
                    <Icon size={26} />
                  </b>
                  <span>0{i + 1}</span>
                </div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </article>
            ))}
          </div>
          <button className="more" onClick={() => go("browse")}>
            Browse items <ArrowRight size={18} />
          </button>
        </div>
      </section>
    </>
  );
}
function Browse() {
  const [rows, set] = useState<any[]>([]),
    [msg, M] = useState("Loading reports…"),
    [q, Q] = useState(""),
    [type, T] = useState("");
  useEffect(() => {
    if (!auth)
      return M("Public listings are unavailable until Firebase is connected.");
    api({ action: "browse" })
      .then((r) => {
        set(r);
        M("");
      })
      .catch((e) => M(e.message));
  }, []);
  const filtered = rows.filter(
    (r) =>
      (!type || type === r.type) &&
      [r.name, r.category, r.location, r.description, r.brand, r.color]
        .join(" ")
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <section className="page wrap">
      <h1>Browse items</h1>
      <div className="actions">
        <input
          placeholder="Search items or places"
          aria-label="Search items or places"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
        <select aria-label="Report type" onChange={(e) => T(e.target.value)}>
          <option value="">All reports</option>
          <option value="lost">Lost</option>
          <option value="found">Found</option>
        </select>
      </div>
      {!filtered.length && <p role="status">{msg || "No matching reports."}</p>}
      <div className="steps">
        {filtered.map((r) => (
          <article key={r.id}>
            <strong>
              {r.type} · {new Date(r.date).toLocaleDateString()}
            </strong>
            <h3>{r.name}</h3>
            <p>{[r.color, r.brand, r.model].filter(Boolean).join(" · ")}</p>
            <a
              href={
                "https://maps.google.com/?q=" + encodeURIComponent(r.location)
              }
              target="_blank"
              rel="noreferrer"
            >
              <MapPin size={15} />
              {r.location}
            </a>
            <button
              className="btn"
              onClick={() => go(r.type === "lost" ? "found" : "lost")}
            >
              Report a possible match
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
function App() {
  const [page, P] = useState(route),
    [user, U] = useState<User | null>(null),
    [light, L] = useState(localStorage.theme === "light"),
    [open, O] = useState(false);
  useEffect(() => {
    const change = () => {
      P(route());
      O(false);
      requestAnimationFrame(() =>
        route() === "how"
          ? document.getElementById("how")?.scrollIntoView()
          : scrollTo(0, 0),
      );
    };
    window.onhashchange = change;
    change();
    if (auth)
      return onAuthStateChanged(auth, (u) => {
        U(u);
        if (u && ["login", "signup"].includes(route())) {
          go(sessionStorage.next || "dashboard");
          sessionStorage.removeItem("next");
        }
      });
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle("light", light);
    localStorage.theme = light ? "light" : "dark";
  }, [light]);
  return (
    <>
      <header>
        <div className="wrap bar">
          <a href="#home" className="logo">
            <ScanSearch size={35} strokeWidth={2.4} />
            ReClaim <span>AI</span>
          </a>
          <nav className={open ? "show" : ""}>
            {Object.entries({
              home: "Home",
              browse: "Browse items",
              how: "How it works",
            }).map(([k, v]) => (
              <a
                href={"#" + k}
                key={k}
                className={page === k ? "active" : ""}
                onClick={() => O(false)}
              >
                {v}
              </a>
            ))}
          </nav>
          <div className="right">
            <button
              className="theme"
              aria-label="Toggle theme"
              onClick={() => L(!light)}
            >
              {light ? <Moon /> : <Sun />}
            </button>
            {!user && <a href="#login">Log in</a>}
            <a className="btn primary" href={user ? "#dashboard" : "#signup"}>
              {user ? "Dashboard" : "Get started"}
            </a>
            <button
              className="mobile"
              aria-label="Menu"
              onClick={() => O(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </div>
      </header>
      <main>
        {["home", "how"].includes(page) ? (
          <Home />
        ) : page === "browse" ? (
          <Browse />
        ) : ["lost", "found"].includes(page) ? (
          <Report key={page} type={page} user={user} go={go} />
        ) : (
          <Account page={page} go={go} user={user} />
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
