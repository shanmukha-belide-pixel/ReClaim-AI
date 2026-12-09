import { useEffect, useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from "firebase/auth";
import {
  ArrowRight,
  Bell,
  CircleUserRound,
  ClipboardList,
  Handshake,
  LayoutDashboard,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { api, auth, enablePush, setupMessage } from "./client";
import "./account.css";

type Props = { go: (page: string) => void; user: User | null; page: string };
type RecordBase = { id: string; createdAt: number };
type Item = RecordBase & {
  color: string;
  brand: string;
  model: string;
  name: string;
  location: string;
  date: string;
  status: string;
  type: string;
  description: string;
};
type Match = RecordBase & {
  claimant: string;
  lostId: string;
  foundId: string;
  score: number;
  reasons: string[];
  lost: Item;
  found: Item;
};
type Claim = RecordBase & {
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
};
type Alert = RecordBase & { text: string; read: boolean };
type Message = RecordBase & { sender: string; text: string };
type Dashboard = {
  items: Item[];
  matches: Match[];
  claims: Claim[];
  notifications: Alert[];
  admin: boolean;
};
type Metrics = {
  lost: number;
  found: number;
  recovered: number;
  matches: number;
  pending: number;
  disputed: number;
  flagged: number;
  failed: number;
  aiRequests: number;
  logs: (RecordBase & {
    action: string;
    uid: string;
    itemId?: string;
    claimId?: string;
  })[];
};
function failure(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (code === "auth/invalid-credential")
    return "Check your email address and password and try again.";
  if (code === "auth/popup-closed-by-user")
    return "Google sign-in was cancelled.";
  return e instanceof Error ? e.message : "Unable to finish. Please try again.";
}
function Login({ go, page }: Props) {
  const [reset, setReset] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = page === "signup";
  async function submit(form?: FormData) {
    if (!auth) {
      setNotice(setupMessage);
      return;
    }
    setNotice("");
    setBusy(true);
    try {
      if (!form) await signInWithPopup(auth, new GoogleAuthProvider());
      else {
        const email = String(form.get("email")).trim(),
          password = String(form.get("password"));
        if (reset) {
          await sendPasswordResetEmail(auth, email);
          setNotice("If an account exists, check your inbox for a reset link.");
          return;
        }
        if (signup) await createUserWithEmailAndPassword(auth, email, password);
        else await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (e) {
      setNotice(failure(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="rc-account rc-login">
      <div className="rc-card">
        <LockKeyhole size={28} />
        <h1>
          {reset
            ? "Reset password"
            : signup
              ? "Create an account"
              : "Welcome back"}
        </h1>
        <p>
          {reset
            ? "Enter your account email to get a reset link."
            : signup
              ? "Keep track of reports, matches and handovers."
              : "Sign in to manage your reports and matches."}
        </p>
        {!auth && <p className="rc-info">{setupMessage}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <fieldset disabled={!auth || busy}>
            {!reset && (
              <>
                <button
                  className="btn"
                  type="button"
                  onClick={() => void submit()}
                >
                  Continue with Google
                </button>
                <div className="rc-or">or use email</div>
              </>
            )}
            <label>
              Email address
              <input type="email" required autoComplete="email" name="email" />
            </label>
            {!reset && (
              <label>
                Password
                <input
                  type="password"
                  required
                  minLength={6}
                  name="password"
                  autoComplete={signup ? "new-password" : "current-password"}
                />
              </label>
            )}
            {!signup && !reset && (
              <button
                type="button"
                className="rc-link"
                onClick={() => {
                  setReset(true);
                  setNotice("");
                }}
              >
                Forgot password?
              </button>
            )}
            <button className="btn primary">
              {busy
                ? "Please wait…"
                : reset
                  ? "Send reset link"
                  : signup
                    ? "Create account"
                    : "Sign in"}{" "}
              <ArrowRight size={17} />
            </button>
          </fieldset>
        </form>
        <span role="status">{notice}</span>
        <button
          className="rc-link"
          onClick={() => {
            setReset(false);
            setNotice("");
            go(reset || signup ? "login" : "signup");
          }}
        >
          {reset
            ? "Back to sign in"
            : signup
              ? "Already registered? Sign in"
              : "New here? Create an account"}
        </button>
      </div>
    </section>
  );
}

function Conversation({ id, uid }: { id: string; uid: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    try {
      setMessages(await api({ action: "messages", claimId: id }));
      setNotice("");
    } catch (e) {
      setNotice(failure(e));
    }
  }
  useEffect(() => {
    void load();
  }, [id]);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    try {
      await api({
        action: "send",
        claimId: id,
        text: new FormData(form).get("text"),
      });
      form.reset();
      await load();
    } catch (error) {
      setNotice(failure(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rc-chat">
      <div className="rc-between">
        <strong>Private messages</strong>
        <button className="rc-link" onClick={() => void load()}>
          Refresh messages
        </button>
      </div>
      <p>
        Agree on a busy public meeting place. Keep your code private until you
        receive your item.
      </p>
      {messages.map((m) => (
        <p key={m.id}>
          <b>
            {m.sender === uid ? "You" : "Other participant"} ·{" "}
            {new Date(m.createdAt).toLocaleString()}
          </b>
          <br />
          {m.text}
        </p>
      ))}
      <form onSubmit={send}>
        <label>
          Message
          <input name="text" maxLength={500} required />
        </label>
        <button disabled={busy} className="btn">
          Send message
        </button>
      </form>
      <span role="status">{notice}</span>
    </div>
  );
}

function Stats({ values }: { values: Record<string, string | number> }) {
  return (
    <dl className="rc-stats">
      {Object.entries(values).map(([label, value]) => (
        <div className="rc-card" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Account(props: Props) {
  const { page, go, user } = props;
  const [data, setData] = useState<Dashboard>();
  const [metrics, setMetrics] = useState<Metrics>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState<{ id: string; value: string }>();
  const [chat, setChat] = useState("");
  async function refresh() {
    if (!user) return;
    const next: Dashboard = await api({ action: "dashboard" });
    if (auth?.currentUser?.uid !== user.uid) return;
    setData(next);
    if (page === "admin" && next.admin)
      setMetrics(await api({ action: "admin" }));
  }
  async function run(fn: () => Promise<unknown>, success = "") {
    setBusy(true);
    setNotice("");
    try {
      await fn();
      setNotice(success);
    } catch (e) {
      setNotice(failure(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    setData(undefined);
    setMetrics(undefined);
    setCode(undefined);
    setChat("");
    void run(refresh);
  }, [page, user?.uid]);
  if (!user) return <Login {...props} />;
  function act(
    action: string,
    payload: Record<string, unknown>,
    success: string,
  ) {
    void run(async () => {
      const result = await api({ action, ...payload });
      if (action === "code")
        setCode({ id: String(payload.claimId), value: result.code });
      if (action === "claim") {
        go("claims");
        return;
      }
      await refresh();
    }, success);
  }
  const unread = data?.notifications.filter((n) => !n.read).length || 0;
  const navigation = [
    ["dashboard", "Overview", LayoutDashboard],
    ["matches", "Matches", Sparkles],
    ["claims", "Claims", Handshake],
    [
      "notifications",
      "Notifications" + (unread ? " (" + unread + ")" : ""),
      Bell,
    ],
    ["profile", "Profile", CircleUserRound],
    ...(data?.admin ? [["admin", "Admin", ShieldCheck] as const] : []),
  ] as const;
  return (
    <section className="rc-account">
      <div className="rc-nav">
        {navigation.map(([key, title, Icon]) => (
          <button
            key={key}
            aria-current={page === key ? "page" : undefined}
            onClick={() => go(key)}
          >
            <Icon size={17} />
            {title}
          </button>
        ))}
      </div>
      <div className="rc-between">
        <h1>{navigation.find((n) => n[0] === page)?.[1] || "My account"}</h1>
        <button
          className="btn"
          disabled={busy}
          onClick={() => void run(refresh)}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <div role="status" className="rc-status">
        {busy ? "Working…" : notice}
      </div>
      {page === "profile" && (
        <div className="rc-card">
          <h2>{user.displayName || "Your profile"}</h2>
          <p>{user.email}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(
                new FormData(e.currentTarget).get("name"),
              ).trim();
              void run(
                () => updateProfile(user, { displayName: name }),
                "Profile updated.",
              );
            }}
          >
            <label>
              Display name
              <input
                name="name"
                required
                maxLength={60}
                defaultValue={user.displayName || ""}
              />
            </label>
            <div className="rc-actions">
              <button className="btn primary" disabled={busy}>
                Save profile
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void run(async () => {
                    if (auth) await signOut(auth);
                    sessionStorage.removeItem("draft-lost");
                    sessionStorage.removeItem("draft-found");
                    sessionStorage.removeItem("next");
                    go("home");
                  })
                }
              >
                Sign out
              </button>
            </div>
          </form>
        </div>
      )}
      {data && (
        <fieldset disabled={busy}>
          {page === "dashboard" && (
            <>
              <Stats
                values={{
                  "My reports": data.items.length,
                  Matches: data.matches.length,
                  "Active claims": data.claims.filter(
                    (c) => !["recovered", "rejected"].includes(c.status),
                  ).length,
                  Recovered: data.items.filter((i) => i.status === "recovered")
                    .length,
                }}
              />
              <div className="rc-between">
                <h2>Recent reports</h2>
                <div className="rc-actions">
                  <button className="btn primary" onClick={() => go("lost")}>
                    Report lost
                  </button>
                  <button className="btn" onClick={() => go("found")}>
                    Report found
                  </button>
                </div>
              </div>
              {!data.items.length && (
                <div className="rc-card">
                  <ClipboardList />
                  <h3>No reports yet</h3>
                  <p>Report an item to start searching for a match.</p>
                </div>
              )}
              {data.items.map((i) => (
                <article key={i.id} className="rc-card">
                  <div className="rc-between">
                    <h3>{i.name}</h3>
                    <span>
                      {i.type} · {i.status}
                    </span>
                  </div>
                  <p>
                    {i.location} · {new Date(i.date).toLocaleDateString()}
                  </p>
                </article>
              ))}
            </>
          )}
          {page === "matches" && (
            <>
              <p>
                Scores rank possible matches. Ownership still needs to be
                verified.
              </p>
              {!data.matches.length && (
                <div className="rc-card">
                  No matches yet. New candidates will appear here.
                </div>
              )}
              {[...data.matches]
                .sort((a, b) => b.score - a.score)
                .map((m) => {
                  const mine = m.claimant === user.uid,
                    item = mine ? m.found : m.lost,
                    existing = data.claims.find((c) => c.matchId === m.id);
                  return (
                    <article key={m.id} className="rc-card">
                      <div className="rc-between">
                        <h2>{item.name}</h2>
                        <strong>
                          {m.score}% ·{" "}
                          {m.score >= 85
                            ? "High confidence"
                            : m.score >= 65
                              ? "Potential match"
                              : "Low confidence"}
                        </strong>
                      </div>
                      <p>
                        {item.location} ·{" "}
                        {new Date(item.date).toLocaleDateString()}
                      </p>
                      <p>
                        {[item.color, item.brand, item.model]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p>{m.reasons.join(" · ")}</p>
                      {existing ? (
                        <button className="btn" onClick={() => go("claims")}>
                          View claim
                        </button>
                      ) : (
                        mine && (
                          <button
                            className="btn primary"
                            onClick={() => act("claim", { matchId: m.id }, "")}
                          >
                            Verify ownership
                          </button>
                        )
                      )}
                    </article>
                  );
                })}
            </>
          )}
          {page === "claims" && (
            <>
              {!data.claims.length && (
                <div className="rc-card">
                  No claims yet.{" "}
                  <button className="rc-link" onClick={() => go("matches")}>
                    Check matches
                  </button>
                </div>
              )}
              {data.claims.map((c) => {
                const mine = c.claimant === user.uid,
                  finder = c.finder === user.uid;
                const claimId = c.id;
                return (
                  <article key={claimId} className="rc-card">
                    <div className="rc-between">
                      <h2>{c.name}</h2>
                      <strong>{c.status}</strong>
                    </div>
                    {mine && c.status === "verification pending" && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const form = new FormData(e.currentTarget);
                          act(
                            "answer",
                            {
                              claimId,
                              answers: c.questions.map((_, i) =>
                                form.get(String(i)),
                              ),
                            },
                            "Answers submitted for review.",
                          );
                        }}
                      >
                        <p>
                          Describe details only the owner would know. Never
                          include passwords or PINs.
                        </p>
                        {c.questions.map((q, i) => (
                          <label key={i}>
                            {q}
                            <input name={String(i)} required maxLength={300} />
                          </label>
                        ))}
                        <button className="btn primary">Submit answers</button>
                      </form>
                    )}
                    {(finder || data.admin) &&
                      ["under review", "disputed"].includes(c.status) && (
                        <>
                          {c.questions.map((q, i) => (
                            <p key={i}>
                              <b>{q}</b>
                              <br />
                              {c.answers?.[i]}
                            </p>
                          ))}
                          <p>
                            Assessment ·{" "}
                            {c.result?.assessment || "Manual review required"}
                          </p>
                          <div className="rc-actions">
                            {(
                              ["approved", "rejected", "disputed"] as const
                            ).map((decision, i) => (
                              <button
                                className="btn"
                                key={decision}
                                onClick={() =>
                                  act(
                                    "review",
                                    { claimId, decision },
                                    "Review saved.",
                                  )
                                }
                              >
                                {["Approve", "Reject", "Dispute"][i]}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    {["approved", "handover scheduled"].includes(c.status) && (
                      <>
                        <button
                          className="rc-link"
                          onClick={() =>
                            setChat(chat === claimId ? "" : claimId)
                          }
                        >
                          {chat === claimId
                            ? "Close messages"
                            : "Open private messages"}
                        </button>
                        {chat === claimId && (
                          <Conversation uid={user.uid} id={claimId} />
                        )}
                        {c.status === "approved" ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              act(
                                "schedule",
                                {
                                  claimId,
                                  meeting: new FormData(e.currentTarget).get(
                                    "meeting",
                                  ),
                                },
                                "Handover scheduled.",
                              );
                            }}
                          >
                            <label>
                              Agreed public meeting place and time
                              <input
                                required
                                name="meeting"
                                minLength={5}
                                maxLength={180}
                              />
                            </label>
                            <button className="btn">Schedule handover</button>
                          </form>
                        ) : (
                          <>
                            <p>Meeting · {c.meeting}</p>
                            {mine && (
                              <>
                                <p>
                                  Only share the code once you have the item. A
                                  new code expires in 10 minutes.
                                </p>
                                <button
                                  className="btn primary"
                                  onClick={() => act("code", { claimId }, "")}
                                >
                                  Generate recovery code
                                </button>
                                {code?.id === claimId && (
                                  <h3 role="status">{code.value}</h3>
                                )}
                              </>
                            )}
                            {finder && (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  act(
                                    "recover",
                                    {
                                      claimId,
                                      code: new FormData(e.currentTarget).get(
                                        "code",
                                      ),
                                    },
                                    "Recovery confirmed.",
                                  );
                                }}
                              >
                                <label>
                                  Recovery code
                                  <input
                                    name="code"
                                    pattern="[0-9]{6}"
                                    inputMode="numeric"
                                    maxLength={6}
                                    required
                                    autoComplete="off"
                                  />
                                </label>
                                <button className="btn primary">
                                  Confirm recovery
                                </button>
                              </form>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </article>
                );
              })}
            </>
          )}
          {page === "notifications" && (
            <>
              <button
                className="btn"
                onClick={() =>
                  void run(enablePush, "Push notifications enabled.")
                }
              >
                Enable push notifications
              </button>
              {!data.notifications.length && <p>No alerts yet.</p>}
              {data.notifications.map((n) => (
                <article key={n.id} className="rc-card">
                  <strong>{n.text}</strong>
                  <p>{new Date(n.createdAt).toLocaleString()}</p>
                  {!n.read && (
                    <button
                      className="rc-link"
                      onClick={() =>
                        act("read", { id: n.id }, "Marked as read.")
                      }
                    >
                      Mark as read
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
          {page === "admin" &&
            (!data.admin ? (
              <p>Administrator access required.</p>
            ) : (
              metrics && (
                <>
                  <Stats
                    values={{
                      Lost: metrics.lost,
                      Found: metrics.found,
                      Recovered: metrics.recovered,
                      "Recovery rate": metrics.lost
                        ? Math.round((100 * metrics.recovered) / metrics.lost) +
                          "%"
                        : "—",
                      Matches: metrics.matches,
                      Pending: metrics.pending,
                      Disputed: metrics.disputed,
                      Flagged: metrics.flagged,
                      "Failed jobs": metrics.failed,
                      "AI requests": metrics.aiRequests,
                    }}
                  />
                  <h2>Audit history</h2>
                  {metrics.logs.map((log) => (
                    <div className="rc-card" key={log.id}>
                      <strong>{log.action}</strong> ·{" "}
                      {new Date(log.createdAt).toLocaleString()}
                      <p>
                        Account {log.uid}
                        <br />
                        {log.claimId
                          ? "Claim " + log.claimId
                          : "Item " + log.itemId}
                      </p>
                    </div>
                  ))}
                </>
              )
            ))}
        </fieldset>
      )}
    </section>
  );
}
