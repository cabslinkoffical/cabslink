CREATE OR REPLACE FUNCTION public.claim_email_queue_scoped(_limit integer, _cap integer, _since timestamptz, _campaign_id uuid DEFAULT NULL)
RETURNS SETOF public.email_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
DECLARE used integer; allowed integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('claim_email_queue_capped'));
  UPDATE public.email_queue SET status = 'failed', last_error = 'Send outcome unknown (timed out); not retried to avoid a duplicate', locked_at = NULL
  WHERE status = 'sending' AND locked_at < now() - interval '30 minutes';
  SELECT
    (SELECT count(*) FROM public.email_campaign_sends WHERE status = 'sent' AND created_at >= _since)
    + (SELECT count(*) FROM public.automation_sends WHERE status = 'sent' AND created_at >= _since)
    + (SELECT count(*) FROM public.email_queue WHERE status = 'sent' AND sent_at >= _since)
    + (SELECT count(*) FROM public.email_queue WHERE status = 'sending' AND locked_at >= _since)
  INTO used;
  allowed := greatest(0, least(_limit, 100, _cap - used));
  IF allowed = 0 THEN RETURN; END IF;
  RETURN QUERY UPDATE public.email_queue q SET status = 'sending', locked_at = now(), attempts = q.attempts + 1
  WHERE q.id IN (
    SELECT candidate.id FROM public.email_queue candidate
    WHERE candidate.status = 'pending' AND candidate.next_attempt_at <= now() AND candidate.scheduled_for <= now()
      AND (_campaign_id IS NULL OR candidate.campaign_id = _campaign_id)
      AND NOT EXISTS (SELECT 1 FROM public.email_queue busy WHERE busy.email = candidate.email AND busy.status = 'sending')
    ORDER BY candidate.scheduled_for, candidate.created_at, candidate.id
    LIMIT allowed FOR UPDATE SKIP LOCKED
  ) RETURNING q.*;
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_email_queue_scoped(integer, integer, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_queue_scoped(integer, integer, timestamptz, uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_email_queue_capped(_limit integer, _cap integer, _since timestamptz)
RETURNS SETOF public.email_queue LANGUAGE sql SECURITY DEFINER SET search_path = public AS $function$
 SELECT * FROM public.claim_email_queue_scoped(_limit, _cap, _since, NULL);
$function$;
REVOKE ALL ON FUNCTION public.claim_email_queue_capped(integer, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_queue_capped(integer, integer, timestamptz) TO service_role;

CREATE OR REPLACE FUNCTION public.track_accepted_marketing_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
BEGIN
 IF NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' THEN
   IF NEW.provider_message_id IS NULL OR NEW.sent_at IS NULL THEN
     RAISE EXCEPTION 'An accepted email requires its provider ID and send time';
   END IF;
   UPDATE public.marketing_contacts
     SET last_marketing_at = greatest(last_marketing_at, NEW.sent_at)
     WHERE id = NEW.contact_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Marketing contact could not be updated'; END IF;
   IF NEW.campaign_id IS NOT NULL THEN
     UPDATE public.email_campaigns SET total_sent = coalesce(total_sent,0) + 1 WHERE id = NEW.campaign_id;
   ELSIF NEW.rule_id IS NOT NULL THEN
     UPDATE public.automation_rules SET total_sent = coalesce(total_sent,0) + 1 WHERE id = NEW.rule_id;
   END IF;
 END IF;
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.track_accepted_marketing_email() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_accepted_marketing_email() TO service_role;
CREATE TRIGGER email_queue_track_acceptance AFTER UPDATE ON public.email_queue
FOR EACH ROW EXECUTE FUNCTION public.track_accepted_marketing_email();