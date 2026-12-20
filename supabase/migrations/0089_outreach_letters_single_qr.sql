-- ============================================================================
-- 0089_outreach_letters_single_qr.sql
--
-- One QR code for every letter. Until now each letter carried its own code (…/l/<code>) so a scan could be counted per
-- letter. The default is now a single address the same on every letter, straight to the landing page, with no counting
-- here (the website sees the visit through the utm_source=letter tag in the address). The per-letter codes stay in the
-- database and the Worker, selectable with qr_mode = 'per_letter'.
--
-- ADDITIVE ONLY: two columns on outreach_letter_settings (and their column-level update grant). Safe to run twice.
-- Undo: supabase/undo/0089_outreach_letters_single_qr.undo.sql.
-- ============================================================================

alter table public.outreach_letter_settings
  add column if not exists qr_mode text not null default 'single',
  add column if not exists qr_url text not null
    default 'https://kazimanufacturing.com/quiz/?utm_source=letter&utm_campaign=letters';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'outreach_letter_settings_qr_mode_check') then
    alter table public.outreach_letter_settings
      add constraint outreach_letter_settings_qr_mode_check check (qr_mode in ('single', 'per_letter'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'outreach_letter_settings_qr_url_check') then
    alter table public.outreach_letter_settings
      add constraint outreach_letter_settings_qr_url_check
      check (qr_url ~ '^https://[^[:space:]]+$' and char_length(qr_url) <= 400);
  end if;
end $$;

-- Directors and system admins change the settings through the page (the update policy is admin-only already).
grant update (qr_mode, qr_url) on public.outreach_letter_settings to authenticated;
