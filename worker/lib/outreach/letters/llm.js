// Reading a model's answer. The model runs on the person's own computer (local.js), so nothing is called from here.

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

