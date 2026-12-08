-- =====================================================================
-- 0124 — push notifications show the GBP text when there is one
--
-- The push is one message to every phone, so it cannot follow each person's
-- currency setting. It now carries the GBP version of a finance notification
-- (variants.GBP, see 0123) as its title and body. Notifications without
-- variants are sent as before.
--
-- Changes only the title and body sent to Expo. The rest of
-- mobile_notifications_push() is unchanged from 0119 (device tokens, the reply
-- category, the warning on failure).
--
-- Safe to run twice. Undo: re-run 0119's version of mobile_notifications_push().
-- =====================================================================

create or replace function mobile_notifications_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_tokens jsonb;
  v_category text;
begin
  select coalesce(jsonb_agg(pt.token), '[]'::jsonb)
    into v_tokens
    from push_tokens pt
   where pt.person_id = coalesce(
           new.recipient_id,
           (select id from people where email = new.recipient_email limit 1)
         );

  v_category := case when new.deep_link like '/chat?thread=%' then 'chat-reply' else null end;

  if jsonb_array_length(v_tokens) > 0 then
    perform net.http_post(
      url     := 'https://exp.host/--/api/v2/push/send',
      headers := jsonb_build_object(
        'Content-Type',    'application/json',
        'Accept',          'application/json',
        'Accept-Encoding', 'gzip, deflate'
      ),
      -- Merged rather than passed as a plain key so a null v_category omits
      -- categoryId entirely instead of sending it as a literal JSON null —
      -- Expo's push API is documented as treating the field as optional, not
      -- nullable, and this must not risk every other notification type's
      -- delivery over an untested edge case.
      body := jsonb_build_object(
        'to', v_tokens,
        -- Finance notifications carry a GBP version: push shows that one (one message for every phone).
        'title', coalesce(new.variants->'GBP'->>'title', new.title),
        'body', coalesce(new.variants->'GBP'->>'body', new.body),
        'data', jsonb_build_object('deepLink', new.deep_link, 'id', new.id::text),
        'sound', 'default',
        'channelId', 'default'
      ) || case when v_category is not null then jsonb_build_object('categoryId', v_category) else '{}'::jsonb end
    );
  end if;

  return new;
exception when others then
  raise warning 'mobile_notifications_push failed for notification %: %', new.id, sqlerrm;
  return new;
end $$;
