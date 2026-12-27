// Settings, under Sender and AI: the AI on this computer. Connecting turns this browser into the one that writes the drafts. It is a button
// because the browser asks its own question (may this website reach a program on this computer?) on a click.
import { useState } from "react";
import { LOCAL_AI_PROBLEMS, checkLocalAi, isThisComputer } from "../../lib/outreach/localAi";
import { setLocalAi, useLocalAi } from "./localAiStore";
import { Button, Field, Notice, inputClass } from "./ui";

export default function LocalAiPanel() {
  const ai = useLocalAi();
  const [address, setAddress] = useState(ai.url);
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const url = address.trim().replace(/\/+$/, "");
  const valid = isThisComputer(url);

  async function connect(turnOn) {
    setBusy(turnOn ? "on" : "check");
    setResult(null);
    const found = await checkLocalAi({ url, timeoutMs: 60_000 });
    if (found.ok) {
      setLocalAi(turnOn ? { url, on: true } : { url });
      setResult({ tone: "success", text: `Connected. The model is ${found.model || "running"}.` });
    } else {
      setResult({ tone: "error", text: LOCAL_AI_PROBLEMS[found.reason] });
    }
    setBusy(null);
  }

  return (
    <section className="otr-stack" aria-labelledby="bd-ai-title">
      <h3 id="bd-ai-title" className="otr-label">This computer&rsquo;s AI</h3>
      <p className="otr-p0 otr-small otr-muted">
        Drafts are written by an AI running on your own computer, so there is no daily limit and no bill. Turn this on there, and leave Outreach open while the autopilot is on.
      </p>
      {ai.on && <p className="otr-p0 otr-strong">On: this computer writes the drafts.</p>}
      <Field id="bd-ai-url" label="Address" hint="Change it only if the AI was started on another port." error={valid ? null : "Use an address on this computer, for example http://127.0.0.1:8081."}>
        <input id="bd-ai-url" className={`${inputClass} otr-input--mono`} value={address} spellCheck={false} onChange={(event) => setAddress(event.target.value)} />
      </Field>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
      <div className="otr-row">
        {ai.on ? (
          <Button onClick={() => { setLocalAi({ on: false }); setResult(null); }}>Stop writing on this computer</Button>
        ) : (
          <Button variant="primary" onClick={() => connect(true)} busy={busy === "on"} disabled={!valid || Boolean(busy)}>Connect and write here</Button>
        )}
        <Button variant="ghost" onClick={() => connect(false)} busy={busy === "check"} disabled={!valid || Boolean(busy)}>Check the connection</Button>
      </div>
    </section>
  );
}
