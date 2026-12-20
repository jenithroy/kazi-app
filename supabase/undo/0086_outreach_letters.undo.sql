-- Undo 0086_outreach_letters.sql. Deletes ALL letters, the letter settings and the AI usage counter.
-- Prospects, sequences and everything from 0084 are left alone (the email drafts already copied into
-- prospect fields as ai_subject / ai_body stay there).
drop table if exists public.outreach_letters, public.outreach_letter_settings,
  public.outreach_ai_usage, public.outreach_letter_state cascade;
drop function if exists public.outreach_letters_add(uuid[]), public.outreach_letters_review(uuid[], boolean),
  public.outreach_letters_mark_posted(uuid[], boolean), public.outreach_letter_use_email(uuid),
  public.outreach_letter_scan(text), public.outreach_ai_count(integer),
  public.outreach_letters_claim(integer), public.outreach_letters_finish(jsonb, text),
  public.outreach_letter_code();
