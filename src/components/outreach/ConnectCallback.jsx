/**
 * Marketing › Outreach › Connect (/marketing/outreach/connect): where Google sends a person back after they approve, or decline, access to
 * a mailbox. The address carries `code` and `state` (or `error`); this screen hands the first two to the Worker, which finishes the
 * connection and stores the mailbox, then takes the person back to Mail, with the mailbox settings open, to check the sender name and signature.
 *
 * Nothing here is a control: it runs by itself on arrival. The Worker checks the person's Edit permission on the Outreach tab itself and its
 * answer is shown here if it refuses.
 */
import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { completeConnection } from "../../lib/outreach/api";
import { Notice, PageHeader, Spinner, buttonClass } from "./ui";
import { outreachPath } from "./OutreachShell";

const MAILBOXES_OPEN = `${outreachPath("mail")}?mailboxes=open`;

// Each code from Google works once, so remember the ones already handled: React runs effects twice in development.
const handled = new Map();

export default function ConnectCallback() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const code = params.get("code");
  const state = params.get("state");
  const denied = params.get("error");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (denied || !code || !state) return;
    if (!handled.has(code)) handled.set(code, completeConnection(code, state));
    let active = true;
    let timer;
    handled.get(code).then(
      (data) => {
        if (!active) return;
        setResult({ ok: true, email: data.email });
        timer = setTimeout(() => navigate(MAILBOXES_OPEN, { replace: true }), 2500);
      },
      (error) => active && setResult({ ok: false, message: error.message }),
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [code, state, denied, navigate]);

  const failure = denied
    ? denied === "access_denied"
      ? "Access wasn't granted, so nothing was connected."
      : `Google returned an error: ${denied}`
    : !code || !state
      ? "This page is opened by Google after you sign in. Start from Mailboxes in Mail."
      : result && !result.ok
        ? result.message
        : null;

  return (
    <>
      <PageHeader title="Connecting a mailbox" />
      {failure ? (
        <>
          <Notice tone="error">{failure}</Notice>
          <div className="otr-row">
            <Link to={MAILBOXES_OPEN} className={buttonClass("outline")}>
              Back to Mailboxes
            </Link>
          </div>
        </>
      ) : result?.ok ? (
        <Notice tone="success" title={`Connected ${result.email}`}>
          <p>Taking you back to your mailboxes to check the sender name and signature…</p>
        </Notice>
      ) : (
        <Spinner label="Finishing the connection with Google" />
      )}
    </>
  );
}
