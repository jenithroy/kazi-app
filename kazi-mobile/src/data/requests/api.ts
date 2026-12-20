/**
 * Data-source selector for quote and sample requests.
 *   reads   → Supabase when configured (a failed read throws; there is no mock fallback)
 *   actions → the `outreach_request_*` functions when configured, with NO mock mirror
 *
 * Actions deliberately never fall back to the mock: a refused action must show as refused. Unconfigured (no `.env`), both sides
 * are the in-memory mock, so every state of the sheet can be reached on a phone with no backend.
 */

import { isSupabaseConfigured } from '@/lib/supabase';
import { liveRead } from '@/lib/supabase/read';

import * as live from './supabase';
import * as mock from './mock-api';

export const fetchRequest = isSupabaseConfigured ? liveRead('outreach-request', live.fetchRequest) : mock.fetchRequest;

export const performAction = isSupabaseConfigured ? live.performAction : mock.performAction;
