-- Existing recent rewards were delivered before the notification UI existed.
-- Let the client show their first notification once; older rewards stay suppressed.
begin;

update public.activity_reward_claims
set notification_sent_at = null,
    notification_device_id = null,
    notification_lease_until = null
where delivered_at is not null
  and delivered_at >= now() - interval '24 hours';

commit;
