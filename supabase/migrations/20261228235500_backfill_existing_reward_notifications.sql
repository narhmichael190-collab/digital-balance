-- Do not replay notifications for rewards already delivered before this
-- notification feature existed. New deliveries remain unacknowledged until shown.
begin;

update public.activity_reward_claims
set notification_sent_at = delivered_at
where delivered_at is not null
  and delivered_at < now() - interval '24 hours'
  and notification_sent_at is null;

commit;
