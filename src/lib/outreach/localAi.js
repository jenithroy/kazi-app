// The model on this computer: llama.cpp's llama-server, started by scripts/local-ai/start-outreach-ai.bat, as the browser talks to it.
// Imports nothing, so the tests load it in Node. Chrome asks the person once before a website may reach a program on their own computer,
// and llama-server only answers this website (--cors-origins).

export const DEFAULT_LOCAL_URL = "http://127.0.0.1:8081";
const STORE = "kazi.outreach.localAi";
// The switch is remembered in this browser only, and the address it holds is never anywhere but this computer.
export const isThisComputer = (url) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(url);
const LOOPBACK = { targetAddressSpace: "loopback" };

/** Puts one question ({ system, user, temperature, maxTokens, schema }) to the model. Resolves to the text of its answer. */
export async function askLocalAi(url, ask, { signal, fetchImpl = fetch, timeoutMs = 180_000 } = {}) {
  const limit = AbortSignal.timeout(timeoutMs);
  let response;
  let body;
  try {
    response = await fetchImpl(`${url}/v1/chat/completions`, {
      ...LOOPBACK,
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "system", content: ask.system }, { role: "user", content: ask.user }],
        temperature: ask.temperature,
        max_tokens: ask.maxTokens,
        stream: false,
        // Thinking first takes ten times as long and doesn't help this job.
        chat_template_kwargs: { enable_thinking: false },
        response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema: ask.schema } },
      }),
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    });
    body = await response.json().catch(() => null);
  } catch {
    // `refused` counts a try against this brand, so one the model can't get through doesn't hold up the others for ever.
    if (limit.aborted) throw Object.assign(new Error("The AI on this computer took too long to answer."), { refused: true });
    if (signal?.aborted) throw new Error("Stopped.");
    throw new Error("The AI on this computer isn't answering. Is it still running?");
  }
  if (!response.ok) {
    const error = new Error(`The AI on this computer refused: ${body?.error?.message ?? response.status}`);
    // A question too long for the model, or a fault while answering it, counts against this brand. "Still loading", or a request the
    // model never accepts, is not the brand's doing.
    error.refused = response.status === 500 || /exceed_context_size|context size/i.test(`${body?.error?.type} ${body?.error?.message}`);
    throw error;
  }
  return String(body?.choices?.[0]?.message?.content ?? "");
}

async function refused(permissions) {
  // Chrome's permission for this has had two names.
  for (const name of ["loopback-network", "local-network-access"]) {
    try {
      if ((await permissions?.query({ name }))?.state === "denied") return true;
    } catch {
      // This browser has no permission of that name.
    }
  }
  return false;
}

/**
 * { ok: true, model } when the model can be reached, otherwise { ok: false, reason: "blocked" | "loading" | "origins" | "off" }. From a
 * button, give a long timeoutMs: the first time, Chrome holds the request while the person answers its question.
 */
export async function checkLocalAi({ url, fetchImpl = fetch, permissions = globalThis.navigator?.permissions, timeoutMs = 5000 } = {}) {
  if (await refused(permissions)) return { ok: false, reason: "blocked" };
  try {
    const response = await fetchImpl(`${url}/v1/models`, { ...LOOPBACK, signal: AbortSignal.timeout(timeoutMs) });
    if (response.status === 503) return { ok: false, reason: "loading" };
    if (response.ok) {
      const id = String((await response.json())?.data?.[0]?.id ?? "");
      return { ok: true, model: id.split(/[\\/]/).pop().replace(/\.gguf$/i, "") };
    }
  } catch {
    // Why is found out below.
  }
  if (await refused(permissions)) return { ok: false, reason: "blocked" };
  try {
    // An answer that may not be read still shows something is there, so it is the address list that is wrong.
    await fetchImpl(`${url}/health`, { ...LOOPBACK, mode: "no-cors", signal: AbortSignal.timeout(5000) });
    return { ok: false, reason: "origins" };
  } catch {
    return { ok: false, reason: "off" };
  }
}

/** What each reason means to a person. */
export const LOCAL_AI_PROBLEMS = {
  blocked: "The browser is blocking it. Click the icon to the left of the address, allow access to apps on this device, then try again.",
  loading: "The AI is still loading. Try again in a minute.",
  origins: "The AI is running but doesn't allow this website. Start it with scripts/local-ai/start-outreach-ai.bat.",
  off: "No AI is running on this computer. On the laptop, start scripts/local-ai/start-outreach-ai.bat and leave its window open.",
};

/** { on, url }. Storage that is empty, broken or blocked means off. */
export function loadLocalAi(storage) {
  try {
    const kept = JSON.parse((storage ?? globalThis.localStorage).getItem(STORE)) ?? {};
    return { on: kept.on === true, url: isThisComputer(kept.url) ? kept.url : DEFAULT_LOCAL_URL };
  } catch {
    return { on: false, url: DEFAULT_LOCAL_URL };
  }
}

export function saveLocalAi(patch, storage) {
  const next = { ...loadLocalAi(storage), ...patch };
  try {
    (storage ?? globalThis.localStorage).setItem(STORE, JSON.stringify(next));
  } catch {
    // Storage is blocked: the choice lasts as long as the page.
  }
  return next;
}
