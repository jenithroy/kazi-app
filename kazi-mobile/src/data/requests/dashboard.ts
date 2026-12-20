/**
 * Where the web dashboard is, for the note that says a quotation is made and emailed there (Billing > Requests).
 *
 * The same address the app already uses for the website's own server routes (`data/reddit-leads/worker-api.ts`): `EXPO_PUBLIC_API_URL`
 * when it is set, else the live site.
 */

export const DASHBOARD_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://kazimfg.com.np').trim().replace(/\/+$/, '');

/** The address as it is read aloud: no scheme. */
export const DASHBOARD_HOST = DASHBOARD_URL.replace(/^https?:\/\//i, '');
