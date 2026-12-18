-- Undo 0084_outreach.sql. Deletes ALL outreach data (prospects, sequences, messages, mailboxes).
drop view if exists public.outreach_step_stats, public.outreach_sequence_stats;
drop table if exists public.outreach_messages, public.outreach_enrollments, public.outreach_steps,
  public.outreach_sequences, public.outreach_suppressions, public.outreach_prospects,
  public.outreach_mailbox_credentials, public.outreach_mailboxes, public.outreach_worker_state,
  public.outreach_domain_checks cascade;
drop function if exists public.outreach_is_suppressed(text), public.outreach_save_sequence(uuid, jsonb, jsonb),
  public.outreach_enroll(uuid, uuid[]), public.outreach_add_tags(uuid[], text[]), public.outreach_tag_counts(),
  public.outreach_claim_worker(integer), public.outreach_finish_worker(jsonb, text),
  public.outreach_due_enrollments(uuid, integer), public.outreach_record_send(jsonb),
  public.outreach_record_inbound(jsonb), public.outreach_enrollment_status_change(),
  public.outreach_apply_suppression(), public.outreach_can_view(), public.outreach_can_edit(),
  public.outreach_is_admin(), public.outreach_touch_updated_at();
delete from position_marketing_tabs where tab_id = 'outreach';
delete from marketing_tabs where id = 'outreach';
