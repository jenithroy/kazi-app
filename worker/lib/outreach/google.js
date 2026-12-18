// Google OAuth and the parts of the Gmail API outreach uses: sending, and reading new mail
// (metadata only) to spot replies and bounces.
//
// The OAuth client is the "Internal" web app from docs/outreach.md: only accounts in the
// company's Google Workspace can connect, and Google doesn't need to review it.
import { ConfigError } from "./crypto.js";
import { countedFetch } from "./util.js";
export const ENDPOINTS = {
    authorize: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    revoke: "https://oauth2.googleapis.com/revoke",
    gmail: "https://gmail.googleapis.com/gmail/v1/users/me",
    dns: "https://cloudflare-dns.com/dns-query",
};
export const GMAIL_SEND = "https://www.googleapis.com/auth/gmail.send";
export const GMAIL_READ = "https://www.googleapis.com/auth/gmail.readonly";
export const SCOPES = ["openid", "email", "profile", GMAIL_SEND, GMAIL_READ];
export class GoogleError extends Error {
    status;
    reason;
    constructor(message, status, reason) {
        super(message);
        this.status = status;
        this.reason = reason;
    }
}
function client(env) {
    const id = env?.GOOGLE_CLIENT_ID;
    const secret = env?.GOOGLE_CLIENT_SECRET;
    if (!id || !secret) {
        throw new ConfigError("Gmail isn't set up yet: the GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET Worker secrets are missing (see OUTREACH.md).");
    }
    return { id, secret };
}
export function authorizeUrl(env, { redirectUri, state, loginHint }) {
    const params = new URLSearchParams({
        client_id: client(env).id,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: SCOPES.join(" "),
        access_type: "offline",
        // Always show consent, so Google always returns a refresh token.
        prompt: "consent",
        include_granted_scopes: "true",
        state,
    });
    if (loginHint)
        params.set("login_hint", loginHint);
    return `${ENDPOINTS.authorize}?${params}`;
}
async function tokenRequest(env, body) {
    const { id, secret } = client(env);
    const response = await countedFetch(ENDPOINTS.token, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ ...body, client_id: id, client_secret: secret }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new GoogleError(data.error_description || data.error || `Google returned ${response.status}`, response.status, data.error ?? "");
    }
    return data;
}
export const exchangeCode = (env, code, redirectUri) => tokenRequest(env, { code, redirect_uri: redirectUri, grant_type: "authorization_code" });
export const refreshAccessToken = (env, refreshToken) => tokenRequest(env, { refresh_token: refreshToken, grant_type: "refresh_token" });
export async function revokeToken(env, token) {
    await countedFetch(ENDPOINTS.revoke, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token }),
    }).catch(() => undefined);
}
/** The claims in an ID token. It came straight from Google's token endpoint over TLS, so it isn't re-verified. */
export function idTokenClaims(idToken) {
    const payload = idToken?.split(".")[1];
    if (!payload)
        return {};
    try {
        const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
        return JSON.parse(new TextDecoder().decode(Uint8Array.from(json, (char) => char.charCodeAt(0))));
    }
    catch {
        return {};
    }
}
/** A Gmail API call; throws GoogleError with the HTTP status and Google's reason code. */
export async function gmail(env, accessToken, path, init = {}) {
    const response = await countedFetch(`${ENDPOINTS.gmail}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    });
    if (response.ok)
        return response.json();
    const data = await response.json().catch(() => ({}));
    const error = data.error ?? {};
    throw new GoogleError(error.message || `Gmail returned ${response.status}`, response.status, error.errors?.[0]?.reason ?? error.status ?? "");
}
/** Lower-cased header map from a Gmail message resource. */
export function messageHeaders(message) {
    const headers = {};
    for (const { name, value } of message.payload?.headers ?? [])
        headers[name.toLowerCase()] = value;
    return headers;
}
/**
 * Whether a domain can receive email: true when it publishes MX records (or, with none, an
 * address record to fall back on), false when it doesn't exist or has a "null MX", null if
 * DNS couldn't be checked.
 */
export async function domainAcceptsMail(env, domain) {
    const lookup = async (type) => {
        const response = await countedFetch(`${ENDPOINTS.dns}?name=${encodeURIComponent(domain)}&type=${type}`, {
            headers: { Accept: "application/dns-json" },
        });
        if (!response.ok)
            throw new Error(`DNS lookup failed with ${response.status}`);
        return response.json();
    };
    try {
        const mx = await lookup("MX");
        if (mx.Status === 3)
            return false;
        const exchanges = (mx.Answer ?? []).filter((record) => record.type === 15).map((record) => record.data.trim());
        if (exchanges.length)
            return exchanges.some((data) => !/^0\s+\.?$/.test(data));
        const address = await lookup("A");
        return (address.Answer ?? []).some((record) => record.type === 1);
    }
    catch {
        return null;
    }
}
