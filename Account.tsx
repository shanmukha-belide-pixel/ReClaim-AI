import { useEffect, useState } from "react";
import { signOut, updateProfile, type User } from "firebase/auth";
import {
  Bell,
  CircleUserRound,
  ClipboardList,
  Handshake,
  LayoutDashboard,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, auth, enablePush } from "./client";
import { ClaimCard } from "./ClaimCard";
import {
  LOCAL_CHANGE_EVENT,
  answerLocalClaim,
  createLocalClaim,
  deleteLocalItem,
  generateLocalCode,
  getLocalDashboard,
  getLocalItems,
  markLocalAlertRead,
  redeemLocalCode,
  reviewLocalClaim,
  scheduleLocalHandover,
  updateLocalItem,
  type DashboardData,
  type ItemSummary,
} from "./guestStore";
import "./account.css";

type AccountProps = {
  go: (page: string) => void;
  user: User | null;
  page: string;
};

type RecordBase = { id: string; createdAt: number };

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

function formatFailure(error: unknown) {
  const code = (error as { code?: string })?.code;
  if (code === "auth/invalid-credential")
    return "Check your email address and password and try again.";
  if (code === "auth/popup-closed-by-user")
    return "Google sign-in was cancelled.";
  return error instanceof Error
    ? error.message
    : "Unable to finish. Please try again.";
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

/** Dashboard workspace supporting Overview, Matches, Claims, Notifications, Profile, and Admin views without requiring login. */
export default function Account({ page, go, user }: AccountProps) {
  const guestMode = !auth || !user;
  const uid = user?.uid || "guest";
  const [data, setData] = useState<DashboardData>();
  const [metrics, setMetrics] = useState<Metrics>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [recoveryCode, setRecoveryCode] = useState<{
    id: string;
    value: string;
  }>();
  const [activeChatId, setActiveChatId] = useState("");
  const [editingItem, setEditingItem] = useState<ItemSummary | null>(null);

  async function refresh() {
    if (guestMode) {
      setData(getLocalDashboard());
      return;
    }
    const next = await api<DashboardData>({ action: "dashboard" });
    if (auth?.currentUser?.uid !== user.uid) return;
    setData(next);
    if (page === "admin" && next.admin) {
      setMetrics(await api<Metrics>({ action: "admin" }));
    }
  }

  async function runTask(task: () => Promise<unknown>, successMessage = "") {
    setBusy(true);
    setNotice("");
    try {
      await task();
      setNotice(successMessage);
    } catch (error) {
      setNotice(formatFailure(error));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    setMetrics(undefined);
    setRecoveryCode(undefined);
    setActiveChatId("");
    setEditingItem(null);
    void runTask(refresh);
  }, [page, user?.uid]);

  useEffect(() => {
    if (!guestMode) return;
    const syncLocal = () => setData(getLocalDashboard());
    window.addEventListener(LOCAL_CHANGE_EVENT, syncLocal);
    window.addEventListener("storage", syncLocal);
    return () => {
      window.removeEventListener(LOCAL_CHANGE_EVENT, syncLocal);
      window.removeEventListener("storage", syncLocal);
    };
  }, [guestMode]);

  function handleAction(
    action: string,
    payload: Record<string, unknown>,
    successMessage: string,
  ) {
    void runTask(async () => {
      if (guestMode) {
        const claimId = String(payload.claimId || "");
        if (action === "read") markLocalAlertRead(String(payload.id));
        else if (action === "claim") {
          createLocalClaim(String(payload.matchId));
          go("claims");
          return;
        } else if (action === "answer") {
          answerLocalClaim(claimId, payload.answers as string[]);
        } else if (action === "review") {
          reviewLocalClaim(
            claimId,
            payload.decision as "approved" | "rejected" | "disputed",
          );
        } else if (action === "schedule") {
          scheduleLocalHandover(claimId, String(payload.meeting || ""));
        } else if (action === "code") {
          setRecoveryCode({ id: claimId, value: generateLocalCode(claimId) });
        } else if (action === "recover") {
          redeemLocalCode(claimId, String(payload.code || ""));
        }
        await refresh();
        return;
      }

      const result = await api<{ code?: string }>({ action, ...payload });
      if (action === "code" && result.code) {
        setRecoveryCode({ id: String(payload.claimId), value: result.code });
      }
      if (action === "claim") {
        go("claims");
        return;
      }
      await refresh();
    }, successMessage);
  }

  const unreadCount =
    data?.notifications.filter((alert) => !alert.read).length || 0;
  const navigation = [
    ["dashboard", "Overview", LayoutDashboard],
    ["matches", "Matches", Sparkles],
    ["claims", "Claims", Handshake],
    [
      "notifications",
      "Notifications" + (unreadCount ? ` (${unreadCount})` : ""),
      Bell,
    ],
    ...(user ? ([["profile", "Profile", CircleUserRound]] as const) : []),
    ...(data?.admin ? ([["admin", "Admin", ShieldCheck]] as const) : []),
  ] as const;

  const currentHeading =
    navigation.find(([key]) => key === page)?.[1] || "Dashboard";

  return (
    <section className="rc-account" aria-labelledby="dashboard-heading">
      <nav className="rc-nav" aria-label="Dashboard sections">
        {navigation.map(([key, title, Icon]) => (
          <button
            type="button"
            key={key}
            aria-current={page === key ? "page" : undefined}
            onClick={() => go(key)}
          >
            <Icon size={17} aria-hidden="true" />
            {title}
          </button>
        ))}
      </nav>

      <div className="rc-between">
        <h1 id="dashboard-heading">{currentHeading}</h1>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => void runTask(refresh, "Dashboard refreshed.")}
        >
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>
      </div>

      <div role="status" aria-live="polite" className="rc-status">
        {busy ? "Working…" : notice}
      </div>

      {page === "profile" && user && (
        <div className="rc-card">
          <h2>{user.displayName || "Your profile"}</h2>
          <p>{user.email}</p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const name = String(
                new FormData(event.currentTarget).get("name") || "",
              ).trim();
              void runTask(
                () => updateProfile(user, { displayName: name }),
                "Profile updated.",
              );
            }}
          >
            <label htmlFor="profile-display-name">
              <span>Display name</span>
              <input
                id="profile-display-name"
                name="name"
                required
                maxLength={60}
                defaultValue={user.displayName || ""}
              />
            </label>
            <div className="rc-actions">
              <button type="submit" className="btn primary" disabled={busy}>
                Save profile
              </button>
              <button
                type="button"
                className="btn"
                onClick={() =>
                  void runTask(async () => {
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
                    (claim) =>
                      !["recovered", "rejected"].includes(claim.status),
                  ).length,
                  Recovered: data.items.filter(
                    (item) => item.status === "recovered",
                  ).length,
                }}
              />
              <div className="rc-between">
                <h2>Recent reports</h2>
                <div className="rc-actions">
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => go("lost")}
                  >
                    Report lost
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => go("found")}
                  >
                    Report found
                  </button>
                </div>
              </div>

              {!data.items.length && (
                <div className="rc-card">
                  <ClipboardList aria-hidden="true" />
                  <h3>No reports yet</h3>
                  <p>Report an item to start searching for a match.</p>
                </div>
              )}

              {data.items.map((item) => {
                const isEditable =
                  item.status !== "recovered" && !item.reserved;
                const localRecord = guestMode
                  ? getLocalItems().find((raw) => raw.id === item.id)
                  : undefined;

                return (
                  <article key={item.id} className="rc-card">
                    <div className="rc-between">
                      <h3>{item.name}</h3>
                      <span>
                        {item.type} · {item.status}
                      </span>
                    </div>
                    <p>
                      {item.location} ·{" "}
                      {new Date(item.date).toLocaleDateString()}
                    </p>
                    {guestMode && isEditable && editingItem?.id === item.id && (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = new FormData(event.currentTarget);
                          void runTask(async () => {
                            updateLocalItem(item.id, {
                              name: String(form.get("name") || ""),
                              category: String(form.get("category") || ""),
                              brand: String(form.get("brand") || ""),
                              model: String(form.get("model") || ""),
                              color: String(form.get("color") || ""),
                              date: item.date,
                              description: String(
                                form.get("description") || "",
                              ),
                              location: String(form.get("location") || ""),
                              evidence: String(form.get("evidence") || ""),
                            });
                            setEditingItem(null);
                            await refresh();
                          }, "Report updated and matches refreshed.");
                        }}
                      >
                        <label htmlFor={`edit-name-${item.id}`}>
                          <span>Item name</span>
                          <input
                            id={`edit-name-${item.id}`}
                            name="name"
                            required
                            defaultValue={localRecord?.name || item.name}
                          />
                        </label>
                        <label htmlFor={`edit-category-${item.id}`}>
                          <span>Category</span>
                          <input
                            id={`edit-category-${item.id}`}
                            name="category"
                            required
                            defaultValue={
                              localRecord?.category || item.category
                            }
                          />
                        </label>
                        <label htmlFor={`edit-location-${item.id}`}>
                          <span>Public place or neighborhood</span>
                          <input
                            id={`edit-location-${item.id}`}
                            name="location"
                            required
                            defaultValue={
                              localRecord?.location || item.location
                            }
                          />
                        </label>
                        <label htmlFor={`edit-description-${item.id}`}>
                          <span>Item description</span>
                          <textarea
                            id={`edit-description-${item.id}`}
                            name="description"
                            required
                            defaultValue={
                              localRecord?.description || item.description
                            }
                          />
                        </label>
                        <label htmlFor={`edit-evidence-${item.id}`}>
                          <span>Private identifying details</span>
                          <input
                            id={`edit-evidence-${item.id}`}
                            name="evidence"
                            required
                            defaultValue={localRecord?.evidence || ""}
                          />
                        </label>
                        <input
                          type="hidden"
                          name="brand"
                          value={localRecord?.brand || item.brand}
                        />
                        <input
                          type="hidden"
                          name="model"
                          value={localRecord?.model || item.model}
                        />
                        <input
                          type="hidden"
                          name="color"
                          value={localRecord?.color || item.color}
                        />
                        <div className="rc-actions">
                          <button type="submit" className="btn primary">
                            Save changes
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setEditingItem(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}

                    {guestMode && isEditable && editingItem?.id !== item.id && (
                      <div className="rc-actions">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setEditingItem(item)}
                        >
                          <Pencil size={15} aria-hidden="true" /> Edit report
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            void runTask(async () => {
                              deleteLocalItem(item.id);
                              await refresh();
                            }, "Report deleted.")
                          }
                        >
                          <Trash2 size={15} aria-hidden="true" /> Delete
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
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
                .map((match) => {
                  const isClaimant = guestMode || match.claimant === uid;
                  const targetItem = isClaimant ? match.found : match.lost;
                  const existingClaim = data.claims.find(
                    (claim) => claim.matchId === match.id,
                  );

                  return (
                    <article key={match.id} className="rc-card">
                      <div className="rc-between">
                        <h2>{targetItem.name}</h2>
                        <strong>
                          {match.score}% ·{" "}
                          {match.score >= 85
                            ? "High confidence"
                            : match.score >= 65
                              ? "Potential match"
                              : "Low confidence"}
                        </strong>
                      </div>
                      <p>
                        {targetItem.location} ·{" "}
                        {new Date(targetItem.date).toLocaleDateString()}
                      </p>
                      <p>
                        {[targetItem.color, targetItem.brand, targetItem.model]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                      <p>{match.reasons.join(" · ")}</p>
                      {existingClaim ? (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => go("claims")}
                        >
                          View claim
                        </button>
                      ) : (
                        isClaimant && (
                          <button
                            type="button"
                            className="btn primary"
                            onClick={() =>
                              handleAction("claim", { matchId: match.id }, "")
                            }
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
                  <button
                    type="button"
                    className="rc-link"
                    onClick={() => go("matches")}
                  >
                    Check matches
                  </button>
                </div>
              )}
              {data.claims.map((claim) => (
                <ClaimCard
                  key={claim.id}
                  claim={claim}
                  uid={uid}
                  guestMode={guestMode}
                  isAdmin={data.admin}
                  activeChatId={activeChatId}
                  recoveryCode={recoveryCode}
                  onToggleChat={(claimId) =>
                    setActiveChatId(activeChatId === claimId ? "" : claimId)
                  }
                  onAction={handleAction}
                  onRefresh={refresh}
                  formatError={formatFailure}
                />
              ))}
            </>
          )}

          {page === "notifications" && (
            <>
              {user && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    void runTask(enablePush, "Push notifications enabled.")
                  }
                >
                  Enable push notifications
                </button>
              )}
              {!data.notifications.length && <p>No alerts yet.</p>}
              {data.notifications.map((alert) => (
                <article key={alert.id} className="rc-card">
                  <strong>{alert.text}</strong>
                  <p>{new Date(alert.createdAt).toLocaleString()}</p>
                  {!alert.read && (
                    <button
                      type="button"
                      className="rc-link"
                      onClick={() =>
                        handleAction(
                          "read",
                          { id: alert.id },
                          "Marked as read.",
                        )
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
                        ? `${Math.round((100 * metrics.recovered) / metrics.lost)}%`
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
                  {metrics.logs.map((entry) => (
                    <div className="rc-card" key={entry.id}>
                      <strong>{entry.action}</strong> ·{" "}
                      {new Date(entry.createdAt).toLocaleString()}
                      <p>
                        Account {entry.uid}
                        <br />
                        {entry.claimId
                          ? "Claim " + entry.claimId
                          : "Item " + entry.itemId}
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
