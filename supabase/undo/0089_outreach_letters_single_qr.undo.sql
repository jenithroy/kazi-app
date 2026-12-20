-- Undo 0089_outreach_letters_single_qr.sql: letters go back to one QR code each (the per-letter codes were never removed).
alter table public.outreach_letter_settings
  drop constraint if exists outreach_letter_settings_qr_mode_check,
  drop constraint if exists outreach_letter_settings_qr_url_check;
alter table public.outreach_letter_settings
  drop column if exists qr_mode,
  drop column if exists qr_url;
