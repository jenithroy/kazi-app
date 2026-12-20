// Builds the raw RFC 5322 message the Gmail API sends. Outreach email goes out as plain
// text — it reads like a personal note, and plain text is what lands in the inbox.
const encoder = new TextEncoder();
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const NEEDS_QUOTES = /[()<>@,;:\\".[\]]/;
// Nothing user-supplied (names, subjects) may carry a line break into the header block.
const oneLine = (value) => value.replace(/\s*[\r\n]+\s*/g, " ").trim();
function base64(bytes) {
    let binary = "";
    for (const byte of bytes)
        binary += String.fromCharCode(byte);
    return btoa(binary);
}
export function toBase64Url(text) {
    // A message is plain ASCII once its headers are encoded words, its body quoted-printable and its attachments base64, so the byte-by-byte
    // conversion below is not needed: a native one does it. A quotation PDF makes a message megabytes long, and the Worker's CPU allowance
    // for a request is small (10 ms on the free plan), so this is not a nicety.
    if (/^[\x00-\x7f]*$/.test(text)) {
        if (typeof Buffer !== "undefined")
            return Buffer.from(text, "latin1").toString("base64url");
        return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    return base64(encoder.encode(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** RFC 2047 encoded words, split on character boundaries so each stays within 75 chars. */
export function encodeWords(text) {
    const words = [];
    let chunk = "";
    for (const char of text) {
        if (encoder.encode(chunk + char).length > 45) {
            words.push(chunk);
            chunk = "";
        }
        chunk += char;
    }
    if (chunk)
        words.push(chunk);
    return words.map((word) => `=?UTF-8?B?${base64(encoder.encode(word))}?=`).join("\r\n ");
}
/**
 * Folds a long header line at spaces so no line exceeds 78 characters where possible.
 * Encoded words come pre-folded and are left alone.
 */
export function foldHeader(line) {
    if (line.length <= 78 || line.includes("\r\n"))
        return line;
    const [name, ...parts] = line.split(" ");
    const lines = [];
    let current = name;
    for (const part of parts) {
        // The first value stays on the header's own line, however long.
        if (current !== name && current.length + 1 + part.length > 78) {
            lines.push(current);
            current = ` ${part}`;
        }
        else {
            current += ` ${part}`;
        }
    }
    lines.push(current);
    return lines.join("\r\n");
}
export function encodeHeaderValue(value) {
    const clean = oneLine(value);
    return PRINTABLE_ASCII.test(clean) ? clean : encodeWords(clean);
}
/** Thrown for an address that cannot safely go in a header; the send it belongs to fails, and nothing is sent. */
export class AddressError extends Error {
}
// Characters an address must not have: a ">" or "," or ";" would end this recipient and start another ("x>,<evil@example.com" is one prospect row
// that is two recipients), brackets, quotes, a colon and a backslash are the syntax of a header's other forms, and white space or a control
// character would end or split the header. The prospects table accepts anything without "@" or white space around exactly one "@".
const UNSAFE_IN_ADDRESS = /[<>,;:()[\]\\"\s\x00-\x1f\x7f]/;
export function formatAddress({ name, email }) {
    const address = String(email ?? "");
    const at = address.indexOf("@");
    if (!address || UNSAFE_IN_ADDRESS.test(address) || at < 1 || at !== address.lastIndexOf("@") || at === address.length - 1) {
        throw new AddressError(`“${address.slice(0, 60).replace(/[^\x20-\x7e]/g, "?")}” can't be used as an email address, so nothing was sent to it.`);
    }
    const display = oneLine(name ?? "");
    if (!display)
        return address;
    if (!PRINTABLE_ASCII.test(display))
        return `${encodeWords(display)} <${address}>`;
    return NEEDS_QUOTES.test(display) ? `"${display.replace(/(["\\])/g, "\\$1")}" <${address}>` : `${display} <${address}>`;
}
/** Quoted-printable (RFC 2045) for a UTF-8 body: lines of at most 76 characters. */
export function quotedPrintable(text) {
    const hex = (byte) => `=${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    return text
        .replace(/\r\n?/g, "\n")
        .split("\n")
        .map((line) => {
        const bytes = encoder.encode(line);
        let out = "";
        let length = 0;
        bytes.forEach((byte, index) => {
            const last = index === bytes.length - 1;
            const literal = (byte >= 33 && byte <= 126 && byte !== 61) || ((byte === 32 || byte === 9) && !last);
            const piece = literal ? String.fromCharCode(byte) : hex(byte);
            if (length + piece.length > 75) {
                out += "=\r\n";
                length = 0;
            }
            out += piece;
            length += piece.length;
        });
        return out;
    })
        .join("\r\n");
}
export function buildMessage({ from, to, subject, body, inReplyTo, references, headers = {}, date = new Date() }) {
    const lines = [
        `From: ${formatAddress(from)}`,
        `To: ${formatAddress(to)}`,
        foldHeader(`Subject: ${encodeHeaderValue(subject)}`),
        `Date: ${date.toUTCString().replace(/GMT$/, "+0000")}`,
        "MIME-Version: 1.0",
        'Content-Type: text/plain; charset="UTF-8"',
        "Content-Transfer-Encoding: quoted-printable",
    ];
    if (inReplyTo)
        lines.push(`In-Reply-To: ${oneLine(inReplyTo)}`);
    if (references?.length)
        lines.push(foldHeader(`References: ${references.map(oneLine).join(" ")}`));
    for (const [name, value] of Object.entries(headers))
        lines.push(foldHeader(`${name}: ${oneLine(value)}`));
    return `${lines.join("\r\n")}\r\n\r\n${quotedPrintable(body)}`;
}

// ---------------------------------------------------------------------------------------
// Messages with attachments (the quotation PDF).
// ---------------------------------------------------------------------------------------

/** Base64 text in lines of 76 characters, joined by CRLF (RFC 2045). The text itself is never decoded. */
export function wrapBase64(base64) {
    const lines = [];
    for (let i = 0; i < base64.length; i += 76)
        lines.push(base64.slice(i, i + 76));
    return lines.join("\r\n");
}
/**
 * A file name that is safe in a header and on a disk: no path, no quotes or line breaks, no control characters, at most 100 characters,
 * and the extension kept ("Offer 2/3: Q?.pdf" -> "Offer 2-3- Q-.pdf").
 */
export function safeFilename(name, fallback = "attachment") {
    const cleaned = String(name ?? "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/[\\/:*?"<>|]+/g, "-")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/^\.+/, "");
    if (!cleaned)
        return fallback;
    const dot = cleaned.lastIndexOf(".");
    const extension = dot > 0 && cleaned.length - dot <= 8 ? cleaned.slice(dot) : "";
    const stem = extension ? cleaned.slice(0, dot) : cleaned;
    return Array.from(stem).slice(0, 100 - extension.length).join("").trim() + extension;
}
// A header parameter (name= / filename=) with an ASCII fallback and, for anything else, the RFC 2231 form modern mail programs read.
function parameter(key, value) {
    const ascii = value.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    if (PRINTABLE_ASCII.test(value) && !/["\\]/.test(value))
        return `${key}="${value}"`;
    const encoded = encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
    return `${key}="${ascii}"; ${key}*=UTF-8''${encoded}`;
}
const randomBoundary = () => `=_kazi_${Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
/**
 * A plain-text message with files attached, as multipart/mixed: the same From/To/Subject/threading headers as buildMessage, the text first,
 * then each file. An attachment is { filename, contentType, base64 }: the file's bytes as base64 text already (it goes in as it is, wrapped),
 * so a 5 MB PDF is never decoded and re-encoded here. `boundary` is for tests; left out it is random.
 */
export function buildMessageWithAttachments({ from, to, subject, body, inReplyTo, references, headers = {}, date = new Date(), attachments = [], boundary = randomBoundary() }) {
    const lines = [
        `From: ${formatAddress(from)}`,
        `To: ${formatAddress(to)}`,
        foldHeader(`Subject: ${encodeHeaderValue(subject)}`),
        `Date: ${date.toUTCString().replace(/GMT$/, "+0000")}`,
        "MIME-Version: 1.0",
        `Content-Type: multipart/mixed; boundary="${boundary}"`,
    ];
    if (inReplyTo)
        lines.push(`In-Reply-To: ${oneLine(inReplyTo)}`);
    if (references?.length)
        lines.push(foldHeader(`References: ${references.map(oneLine).join(" ")}`));
    for (const [name, value] of Object.entries(headers))
        lines.push(foldHeader(`${name}: ${oneLine(value)}`));
    const parts = [
        `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${quotedPrintable(body)}`,
    ];
    for (const { filename, contentType, base64 } of attachments) {
        const name = safeFilename(filename);
        parts.push(`--${boundary}\r\nContent-Type: ${oneLine(contentType)}; ${parameter("name", name)}\r\nContent-Disposition: attachment; ${parameter("filename", name)}\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrapBase64(base64)}`);
    }
    return `${lines.join("\r\n")}\r\n\r\n${parts.join("\r\n")}\r\n--${boundary}--\r\n`;
}
