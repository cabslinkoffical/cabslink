CREATE OR REPLACE FUNCTION public.claim_email_queue_capped(_limit integer, _cap integer, _since timestamptz)
RETURNS SETOF public.email_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  used integer;
  allowed integer;
BEGIN
  -- One claimer at a time, so the daily cap counts in-flight sends too.
  PERFORM pg_advisory_xact_lock(hashtext('claim_email_queue_capped'));
  SELECT
    (SELECT count(*) FROM public.email_campaign_sends WHERE status = 'sent' AND created_at >= _since)
  + (SELECT count(*) FROM public.automation_sends WHERE status = 'sent' AND created_at >= _since)
  + (SELECT count(*) FROM public.email_queue WHERE status = 'sent' AND sent_at >= _since)
  + (SELECT count(*) FROM public.email_queue WHERE status = 'sending' AND locked_at >= _since)
  INTO used;
  allowed := greatest(0, least(_limit, _cap - used));
  IF allowed = 0 THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM public.claim_email_queue(allowed);
END;
$function$;
REVOKE ALL ON FUNCTION public.claim_email_queue_capped(integer, integer, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_email_queue_capped(integer, integer, timestamptz) TO service_role;