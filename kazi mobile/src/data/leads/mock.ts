/**
 * Sample inbox for a build with no backend at all (the whole app on mock data). The bot's dashboard is a separate service, so
 * without it the Leads tab had nothing to show and its rows, its conversation and its reply box could not be looked at on a
 * phone. Used only when neither Supabase nor `EXPO_PUBLIC_DM_BOT_URL` is configured; a build that has Supabase but no bot
 * address still says so honestly. Replies and takeovers change this in-memory copy, so the screens can be pressed.
 */
import type { Lead, LeadConvoId, LeadMessage, ValueTier } from './types';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

let nextId = 100;

function msg(role: 'user' | 'assistant', content: string | null, minutesAgo: number, extra: Partial<LeadMessage> = {}): LeadMessage {
  nextId += 1;
  return {
    id: nextId,
    role,
    content,
    media_type: null,
    media_path: null,
    referral: null,
    reply_to_mid: null,
    mid: `m${nextId}`,
    created_at: ago(minutesAgo),
    ...extra,
  };
}

function lead(
  convo: LeadConvoId,
  name: string | null,
  tier: ValueTier | null,
  score: number | null,
  reasons: string[],
  muted: boolean,
  last: { role: 'user' | 'assistant'; content: string | null; mediaType: string | null; minutesAgo: number },
  referral: string | null = null,
): Lead {
  return {
    convo,
    platform: 'instagram',
    name,
    profilePic: null,
    referral,
    mutedUntil: muted ? Math.floor(Date.now() / 1000) + 3600 : 0,
    isMuted: muted,
    value: { score, tier, reasons },
    lastMessage: { role: last.role, content: last.content, mediaType: last.mediaType, createdAt: ago(last.minutesAgo) },
  };
}

const LEADS: Lead[] = [
  lead('mock-1', 'Aarav Sharma', 'high', 86, ['Asked for 500 pieces', 'Has a deadline', 'Wants embroidery'], false,
    { role: 'user', content: 'Can you do 500 hoodies by 20 Nov? Embroidered chest logo, navy.', mediaType: null, minutesAgo: 4 }, 'Instagram ad: hoodie range'),
  lead('mock-2', 'Northwind Apparel (UK)', 'high', 78, ['Repeat buyer', 'Large quantity'], true,
    { role: 'assistant', content: 'Thanks, a member of the team will reply to you shortly.', mediaType: null, minutesAgo: 35 }),
  lead('mock-3', 'Sita K.', 'medium', 55, ['Asked for prices'], false,
    { role: 'user', content: 'What is the price for 50 polo shirts?', mediaType: null, minutesAgo: 190 }),
  lead('mock-4', null, 'low', 21, [], false, { role: 'user', content: null, mediaType: 'image', minutesAgo: 600 }),
  lead('mock-5', 'Kathmandu Valley Garments and Uniforms Private Limited (Head Office, Teku)', 'medium', 49, ['Uniform enquiry'], false,
    { role: 'user', content: 'We need school uniforms for the next session: shirts, trousers, ties and sweaters in several sizes, can you send a full quotation with the delivery dates and the payment terms please?', mediaType: null, minutesAgo: 1500 }),
  lead('mock-6', 'Prakash', null, null, [], false, { role: 'assistant', content: 'Hello! How can we help you today?', mediaType: null, minutesAgo: 4000 }),
];

const MESSAGES: Record<LeadConvoId, LeadMessage[]> = {
  'mock-1': [
    msg('user', 'Hi, do you make custom hoodies?', 62),
    msg('assistant', 'Hello! Yes, we make custom hoodies with embroidery or print. How many pieces do you need?', 61),
    msg('user', 'Around 500. Navy, with a small logo on the chest.', 20),
    msg('assistant', 'Great. Could you send the logo and tell us the date you need them by?', 19),
    msg('user', null, 8, { media_type: 'image' }),
    msg('user', 'Can you do 500 hoodies by 20 Nov? Embroidered chest logo, navy.', 4),
  ],
  'mock-2': [
    msg('user', 'Following up on the last order, can we repeat it?', 90),
    msg('assistant', 'Thanks, a member of the team will reply to you shortly.', 35),
  ],
  'mock-3': [msg('user', 'What is the price for 50 polo shirts?', 190)],
  'mock-4': [msg('user', null, 600, { media_type: 'image' })],
  'mock-5': [
    msg('user', 'We need school uniforms for the next session: shirts, trousers, ties and sweaters in several sizes, can you send a full quotation with the delivery dates and the payment terms please?', 1500),
  ],
  'mock-6': [msg('assistant', 'Hello! How can we help you today?', 4000)],
};

const find = (convo: LeadConvoId) => LEADS.find((l) => l.convo === convo);

export async function fetchLeads(): Promise<Lead[]> {
  await wait(250);
  return LEADS.map((l) => ({ ...l }));
}

export async function fetchLeadMessages(convo: LeadConvoId): Promise<LeadMessage[]> {
  await wait(200);
  return (MESSAGES[convo] ?? []).map((m) => ({ ...m }));
}

function append(convo: LeadConvoId, message: LeadMessage) {
  (MESSAGES[convo] ??= []).push(message);
  const l = find(convo);
  if (l) {
    l.lastMessage = { role: message.role, content: message.content, mediaType: message.media_type, createdAt: message.created_at };
    // A human reply mutes the bot on that thread, as the real service does.
    l.isMuted = true;
    l.mutedUntil = Math.floor(Date.now() / 1000) + 3600;
  }
}

export async function sendLeadReply(convo: LeadConvoId, text: string): Promise<void> {
  await wait(300);
  append(convo, msg('assistant', text, 0));
}

export async function setLeadTakeover(convo: LeadConvoId, muted: boolean): Promise<void> {
  await wait(200);
  const l = find(convo);
  if (l) {
    l.isMuted = muted;
    l.mutedUntil = muted ? Math.floor(Date.now() / 1000) + 3600 : 0;
  }
}

export async function sendLeadAttachment(convo: LeadConvoId, file: { uri: string; name: string; mime: string }): Promise<void> {
  await wait(400);
  append(convo, msg('assistant', null, 0, { media_type: file.mime.startsWith('audio') ? 'audio' : 'image' }));
}
