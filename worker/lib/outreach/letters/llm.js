// One JSON-returning chat call through OpenRouter (Worker secret OPENROUTER_API_KEY).
//
// `models` is a list: the first is tried first and each later one is tried when the one before it is rate limited, has no
// endpoint, runs out of credit, times out, answers with nothing or answers with something that isn't JSON. The free ":free"
// models are rate limited all the time, so the fallbacks are what makes this usable.
//
// A bad key (401, or 403 that isn't a content-moderation refusal) stops everything at once: no other model would accept it.
// Error messages are built only from model names, status codes and a few known phrases. They never contain the key, the
// prompt or any part of a response body.
import { countedFetch, errorMessage, HttpError, REQUEST_RESERVE, requestsLeft, USED_ALL_REQUESTS } from "../util.js";
import { ConfigError } from "../crypto.js";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const MAX_MODELS = 5;
const CALL_TIMEOUT_MS = 40_000;
const PASSES = 2;
// A call that can't get at least this long before the deadline isn't started.
const MIN_CALL_MS = 1_500;

/** ":free" models cost nothing, and so does the "openrouter/free" router. */
export const isFreeModel = (id) => typeof id === "string" && (id.endsWith(":free") || id === "openrouter/free");

/** The Worker's OpenRouter key, or a ConfigError when it has none. Asked first, so nothing is read or fetched for a run that can't finish. */
export function requireKey(env) {
  const key = String(env?.OPENROUTER_API_KEY ?? "").trim();
  if (!key) throw new ConfigError("The OPENROUTER_API_KEY Worker secret isn't set.");
  return key;
}

function uniqueModels(models) {
  const wanted = (Array.isArray(models) ? models : [models]).filter((model) => typeof model === "string").map((model) => model.trim());
  return [...new Set(wanted.filter(Boolean))].slice(0, MAX_MODELS);
}

/** "z-ai/glm-5.3:free" -> "glm-5.3:free": short enough to list several in one message. */
const label = (model) => model.slice(model.lastIndexOf("/") + 1);

// The only parts of a provider's own message that are ever repeated, and only as these phrases (the first one that is found, most
// specific first): a message can echo the request, so it is never quoted.
const KNOWN_PHRASES = [
  /free-models-per-day/i, /insufficient credits?/i, /no endpoints found/i, /rate.?limit(?:ed)?/i, /quota/i, /overloaded/i, /at capacity/i,
  /context length/i, /not a valid model/i, /moderation/i,
];
const hint = (message) => {
  const text = String(message ?? "");
  for (const pattern of KNOWN_PHRASES) {
    const found = pattern.exec(text);
    if (found) return ` (${found[0].toLowerCase()})`;
  }
  return "";
};

// ─── reading the answer ───────────────────────────────────────────────────────────────────────────────────────────────────

const isJsonObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Index of the "}" that closes the "{" at `start` (braces inside strings don't count); -1 when it never closes. */
function balancedEnd(text, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/** Models often write a real line break or tab inside a JSON string, which JSON.parse refuses: escape those, and only inside strings. */
function escapeControls(text) {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const c of text) {
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      else if (c === "\n") { out += "\\n"; continue; }
      else if (c === "\r") { out += "\\r"; continue; }
      else if (c === "\t") { out += "\\t"; continue; }
      else if (c < " ") { out += `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`; continue; }
    } else if (c === '"') inString = true;
    out += c;
  }
  return out;
}

function parseObject(candidate) {
  for (const text of [candidate, escapeControls(candidate)]) {
    try {
      const value = JSON.parse(text);
      if (isJsonObject(value)) return value;
    } catch {
      // Try the repaired text, then give up on this candidate.
    }
  }
  return null;
}

/**
 * Pulls the JSON object out of a model's answer: it may be wrapped in ``` fences, preceded by a <think> block or by a sentence, or followed
 * by one. The first complete {...} that is valid JSON is the answer (braces inside strings, and in the prose around it, don't confuse it).
 * A <think> block that never closes is scratch work cut off part way: it and everything after it are dropped.
 */
export function parseJsonObject(text) {
  let clean = String(text ?? "").replace(/<think>[\s\S]*?<\/think>/gi, "");
  const unclosed = clean.search(/<think>/i);
  if (unclosed !== -1) clean = clean.slice(0, unclosed);
  let from = clean.indexOf("{");
  // A few tries only: a long answer full of braces must not be scanned over and over.
  for (let tries = 0; from !== -1 && tries < 20; tries++) {
    const end = balancedEnd(clean, from);
    if (end === -1) {
      from = clean.indexOf("{", from + 1);
      continue;
    }
    const value = parseObject(clean.slice(from, end + 1));
    if (value) return value;
    from = clean.indexOf("{", end + 1);
  }
  return null;
}

/** The text of a reply. Only message.content counts: a model's `reasoning` is its scratch work, never the answer. */
function contentOf(body) {
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((part) => (typeof part === "string" ? part : typeof part?.text === "string" ? part.text : "")).join("");
  return "";
}

const isModeration = (body) => Boolean(body?.error?.metadata?.reasons) || /flagged|moderation/i.test(String(body?.error?.message ?? ""));

/**
 * True when a failure is about what was asked, not about OpenRouter or the model being unavailable: the input was flagged, or was too
 * long or malformed for the model. (A 400 that says the model id isn't valid is a settings problem, so it is not this.)
 */
const aboutTheRequest = (status, body, detail) => (status === 403 && isModeration(body)) || ([400, 413, 422].includes(status) && !/not a valid model/.test(detail));

/**
 * What happened to one model: { json } when it answered, { stop } to give up altogether, otherwise { reason } and the next model is tried.
 * `answered` is set when the model did reply, but with something that can't be used (flagged, empty, cut off, not JSON): that is about this
 * request. A model that was only busy, out of credit or without an endpoint is not "answered".
 */
function interpret(status, text, name) {
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: an HTML error page from a gateway, say. Its text is never repeated.
  }
  if (status === 401 || (status === 403 && !isModeration(body))) {
    return { stop: new HttpError(503, "OpenRouter rejected the API key.") };
  }
  const detail = hint(body?.error?.message);
  if (status < 200 || status >= 300) return { reason: `${name} ${status}${detail}`, answered: aboutTheRequest(status, body, detail) };
  // OpenRouter can answer 200 with an error in the body when the provider failed part way.
  if (body?.error) {
    const code = String(body.error.code ?? "");
    return { reason: `${name} error${/^[A-Za-z0-9_.-]{1,30}$/.test(code) ? ` ${code}` : ""}${detail}`, answered: aboutTheRequest(Number(code), body, detail) };
  }
  const content = contentOf(body);
  if (!content.trim()) return { reason: `${name} empty answer`, answered: true };
  const json = parseJsonObject(content);
  if (json) return { json };
  // finish_reason "length": the model ran out of tokens part way through the JSON (a model that thinks at length does this).
  return { reason: `${name} ${body?.choices?.[0]?.finish_reason === "length" ? "answer was cut off" : "answer was not JSON"}`, answered: true };
}

/** Worth asking the same model again after a short wait: a rate limit, an overloaded provider or a dropped connection. */
const isRetryable = (status, reason) => status === 429 || status >= 500 || /timed out|network error/.test(reason ?? "");

// ─── one request ──────────────────────────────────────────────────────────────────────────────────────────────────────────

function count(onCall) {
  if (typeof onCall !== "function") return;
  try {
    onCall();
  } catch {
    // Counting must never break a call.
  }
}

async function callOnce(key, referer, model, request, timeoutMs, onCall) {
  const name = label(model);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const post = async (thinkingOff) => {
      const payload = {
        model,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
      };
      // Many free models "think" before they answer, which took 40 s and 2,400 tokens for a job that takes 4 s and 260 without it, and an
      // answer cut off by the token limit is an empty one. A model that can't switch it off answers 400, and is asked again without this.
      if (thinkingOff) payload.reasoning = { enabled: false };
      const sent = await countedFetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          "HTTP-Referer": referer,
          "X-Title": "Kazi dashboard letters",
        },
        body: JSON.stringify(payload),
        signal: abort.signal,
      });
      return { response: sent, text: await sent.text() };
    };
    let response;
    let text;
    try {
      ({ response, text } = await post(true));
      if (response.status === 400 && /reasoning/i.test(text)) {
        // Asking again costs another outgoing request: only while the run can still afford its bookkeeping afterwards.
        if (requestsLeft() < REQUEST_RESERVE) return { reason: `${name} no outgoing requests left`, outOfRequests: true };
        ({ response, text } = await post(false));
      }
    } catch (error) {
      // The platform's own cap on outgoing requests: nothing more can be sent this run, which is not a network error.
      if (/too many subrequests/i.test(errorMessage(error))) return { stop: new HttpError(503, USED_ALL_REQUESTS) };
      const reason = `${name} ${abort.signal.aborted ? "timed out" : "network error"}`;
      return { reason, retryable: true };
    }
    // Counted for the day only when the request came back with a 2xx: a timeout, a rate limit or a server error is not a model call.
    if (response.ok) count(onCall);
    const result = interpret(response.status, text, name);
    if (result.reason) {
      result.retryable = isRetryable(response.status, result.reason);
      const wait = Number(response.headers?.get?.("retry-after"));
      if (response.status === 429 && Number.isFinite(wait) && wait > 0) result.retryAfterMs = Math.min(wait, 10) * 1000;
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Asks the models in order until one answers with a JSON object, and returns that object.
 *
 * @param {object} env  the Worker env: OPENROUTER_API_KEY (secret, required), OUTREACH_PUBLIC_URL (optional, sent as the referer)
 * @param {{ models: string[], system: string, user: string, temperature?: number, maxTokens?: number,
 *           deadline?: number, passes?: number, onCall?: () => void }} options
 *   deadline: Date.now() value after which no call is started and a running one is cut short (each call gets at most 40 s)
 *   passes:   how many times the whole list may be gone through when models were only busy (default 2; the scheduled run uses 1, so an outage
 *             costs it one request per model, not two)
 *   onCall:   called once for every request that came back with a 2xx status, so usage can be counted. A request that timed out, was
 *             rate limited or failed isn't a model call and isn't counted.
 * @throws ConfigError when the key or the model list is missing; HttpError 503 when OpenRouter rejects the key or the run has no outgoing
 *         requests left; HttpError 502 when no model answered, with `kind` "answer" if some model replied with something unusable (flagged,
 *         empty, cut off, not JSON), otherwise "busy" (every failure was a rate limit, an outage, no credit or no endpoint)
 */
export async function askJson(env, { models, system, user, temperature = 0.3, maxTokens = 1400, deadline, passes = PASSES, onCall } = {}) {
  const key = requireKey(env);
  const list = uniqueModels(models);
  if (!list.length) throw new ConfigError("No AI model is set in the letter settings.");
  const referer = env.OUTREACH_PUBLIC_URL || "https://kazimfg.com.np";
  const rounds = Number.isInteger(passes) && passes >= 1 ? passes : PASSES;

  const reasons = [];
  // Models that failed for good (no endpoint, no credit, an answer that was not JSON): a second pass doesn't ask them again.
  const finished = new Set();
  let answered = false;
  let outOfRequests = false;
  // A second pass when something was only busy: free models are rate limited upstream for seconds at a time.
  for (let pass = 0; pass < rounds; pass++) {
    let busy = false;
    let waitMs = 0;
    let outOfTime = false;
    for (const model of list) {
      if (finished.has(model)) continue;
      // Keep back what the caller still needs to save the result and release its lease.
      if (requestsLeft() < REQUEST_RESERVE) {
        reasons.push("no outgoing requests left");
        outOfRequests = true;
        break;
      }
      const left = typeof deadline === "number" ? deadline - Date.now() : Infinity;
      if (left < MIN_CALL_MS) {
        reasons.push("out of time");
        outOfTime = true;
        break;
      }
      const result = await callOnce(key, referer, model, { system, user, temperature, maxTokens }, Math.min(CALL_TIMEOUT_MS, left), onCall);
      if (result.json) return result.json;
      if (result.stop) throw result.stop;
      reasons.push(result.reason);
      if (result.answered) answered = true;
      if (result.outOfRequests) {
        outOfRequests = true;
        break;
      }
      if (result.retryable) {
        busy = true;
        waitMs = Math.max(waitMs, result.retryAfterMs ?? 0);
      } else {
        finished.add(model);
      }
    }
    if (outOfTime || outOfRequests || !busy || pass === rounds - 1) break;
    const pause = Math.min(Math.max(waitMs, 3_000), 8_000);
    const left = typeof deadline === "number" ? deadline - Date.now() : Infinity;
    if (left < pause + 10_000) break;
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  // Belt and braces: the reasons are built from model names and status codes, but the key must never leave this file.
  const summary = [...new Set(reasons)].join("; ");
  throw new HttpError(502, `No model answered (${key.length >= 8 ? summary.split(key).join("[redacted]") : summary})`, answered && !outOfRequests ? "answer" : "busy");
}
