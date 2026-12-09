import { useEffect, useState, type FormEvent } from "react";
import { api } from "./client";
import {
  sendLocalMessage,
  type ClaimMessage,
  type ClaimRecord,
} from "./guestStore";

type ConversationProps = {
  claimId: string;
  uid: string;
  guestMode: boolean;
  localMessages: ClaimMessage[];
  onLocalChange: () => Promise<void>;
  formatError: (error: unknown) => string;
};

function Conversation({
  claimId,
  uid,
  guestMode,
  localMessages,
  onLocalChange,
  formatError,
}: ConversationProps) {
  const [messages, setMessages] = useState<ClaimMessage[]>(localMessages);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadMessages() {
    if (guestMode) {
      setMessages(localMessages);
      return;
    }
    try {
      setMessages(await api<ClaimMessage[]>({ action: "messages", claimId }));
      setNotice("");
    } catch (error) {
      setNotice(formatError(error));
    }
  }

  useEffect(() => {
    void loadMessages();
  }, [claimId, guestMode, localMessages]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get("text") || "");
    setBusy(true);
    try {
      if (guestMode) {
        sendLocalMessage(claimId, text);
        await onLocalChange();
      } else {
        await api({ action: "send", claimId, text });
        await loadMessages();
      }
      form.reset();
      setNotice("");
    } catch (error) {
      setNotice(formatError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rc-chat">
      <div className="rc-between">
        <strong>Private messages</strong>
        <button
          type="button"
          className="rc-link"
          onClick={() => void loadMessages()}
        >
          Refresh messages
        </button>
      </div>
      <p>
        Agree on a busy public meeting place. Keep your code private until you
        receive your item.
      </p>
      {messages.map((message) => (
        <p key={message.id}>
          <b>
            {message.sender === uid ? "You" : "Other participant"} ·{" "}
            {new Date(message.createdAt).toLocaleString()}
          </b>
          <br />
          {message.text}
        </p>
      ))}
      <form onSubmit={(event) => void handleSend(event)}>
        <label htmlFor={`chat-input-${claimId}`}>
          <span>Message</span>
          <input
            id={`chat-input-${claimId}`}
            name="text"
            maxLength={500}
            required
          />
        </label>
        <button type="submit" disabled={busy} className="btn">
          Send message
        </button>
      </form>
      <span role="status" aria-live="polite">
        {notice}
      </span>
    </div>
  );
}

type ClaimCardProps = {
  claim: ClaimRecord;
  uid: string;
  guestMode: boolean;
  isAdmin: boolean;
  activeChatId: string;
  recoveryCode?: { id: string; value: string };
  onToggleChat: (claimId: string) => void;
  onAction: (
    action: string,
    payload: Record<string, unknown>,
    success: string,
  ) => void;
  onRefresh: () => Promise<void>;
  formatError: (error: unknown) => string;
};

/** Renders an interactive ownership verification, review, scheduling, and recovery card for a claim. */
export function ClaimCard({
  claim,
  uid,
  guestMode,
  isAdmin,
  activeChatId,
  recoveryCode,
  onToggleChat,
  onAction,
  onRefresh,
  formatError,
}: ClaimCardProps) {
  const claimId = claim.id;
  const isClaimant = guestMode || claim.claimant === uid;
  const isFinder = guestMode || claim.finder === uid;

  return (
    <article className="rc-card">
      <div className="rc-between">
        <h2>{claim.name}</h2>
        <strong>{claim.status}</strong>
      </div>

      {isClaimant && claim.status === "verification pending" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            onAction(
              "answer",
              {
                claimId,
                answers: claim.questions.map((_, index) =>
                  String(formData.get(String(index)) || ""),
                ),
              },
              "Answers submitted for review.",
            );
          }}
        >
          <p>
            Describe details only the owner would know. Never include passwords
            or PINs.
          </p>
          {claim.questions.map((question, index) => (
            <label key={index} htmlFor={`claim-${claimId}-q-${index}`}>
              <span>{question}</span>
              <input
                id={`claim-${claimId}-q-${index}`}
                name={String(index)}
                required
                maxLength={300}
              />
            </label>
          ))}
          <button type="submit" className="btn primary">
            Submit answers
          </button>
        </form>
      )}

      {(isFinder || isAdmin) &&
        ["under review", "disputed"].includes(claim.status) && (
          <>
            {claim.questions.map((question, index) => (
              <p key={index}>
                <b>{question}</b>
                <br />
                {claim.answers?.[index]}
              </p>
            ))}
            <p>
              Assessment ·{" "}
              {claim.result?.assessment || "Manual review required"}
            </p>
            <div className="rc-actions">
              {(
                [
                  ["approved", "Approve"],
                  ["rejected", "Reject"],
                  ["disputed", "Dispute"],
                ] as const
              ).map(([decision, label]) => (
                <button
                  type="button"
                  className="btn"
                  key={decision}
                  onClick={() =>
                    onAction("review", { claimId, decision }, "Review saved.")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}

      {["approved", "handover scheduled"].includes(claim.status) && (
        <>
          <button
            type="button"
            className="rc-link"
            aria-expanded={activeChatId === claimId}
            onClick={() => onToggleChat(claimId)}
          >
            {activeChatId === claimId
              ? "Close messages"
              : "Open private messages"}
          </button>
          {activeChatId === claimId && (
            <Conversation
              claimId={claimId}
              uid={uid}
              guestMode={guestMode}
              localMessages={claim.messages || []}
              onLocalChange={onRefresh}
              formatError={formatError}
            />
          )}

          {claim.status === "approved" ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                onAction(
                  "schedule",
                  {
                    claimId,
                    meeting: String(
                      new FormData(event.currentTarget).get("meeting") || "",
                    ),
                  },
                  "Handover scheduled.",
                );
              }}
            >
              <label htmlFor={`meeting-${claimId}`}>
                <span>Agreed public meeting place and time</span>
                <input
                  id={`meeting-${claimId}`}
                  required
                  name="meeting"
                  minLength={5}
                  maxLength={180}
                />
              </label>
              <button type="submit" className="btn">
                Schedule handover
              </button>
            </form>
          ) : (
            <>
              <p>Meeting · {claim.meeting}</p>
              {isClaimant && (
                <>
                  <p>
                    Only share the code once you have the item. A new code
                    expires in 10 minutes.
                  </p>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => onAction("code", { claimId }, "")}
                  >
                    Generate recovery code
                  </button>
                  {recoveryCode?.id === claimId && (
                    <h3 role="status" aria-live="polite">
                      {recoveryCode.value}
                    </h3>
                  )}
                </>
              )}
              {isFinder && (
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    onAction(
                      "recover",
                      {
                        claimId,
                        code: String(
                          new FormData(event.currentTarget).get("code") || "",
                        ),
                      },
                      "Recovery confirmed.",
                    );
                  }}
                >
                  <label htmlFor={`code-${claimId}`}>
                    <span>Recovery code</span>
                    <input
                      id={`code-${claimId}`}
                      name="code"
                      pattern="[0-9]{6}"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoComplete="off"
                    />
                  </label>
                  <button type="submit" className="btn primary">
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
}
