ALTER TABLE public.email_queue ADD COLUMN IF NOT EXISTS source_counted boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.track_accepted_marketing_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $function$
BEGIN
 IF NEW.status = 'sent' AND OLD.status IS DISTINCT FROM 'sent' THEN
   IF NEW.provider_message_id IS NULL OR NEW.sent_at IS NULL THEN
     RAISE EXCEPTION 'An accepted email requires its provider ID and send time';
   END IF;
   UPDATE public.marketing_contacts SET last_marketing_at = greatest(last_marketing_at, NEW.sent_at) WHERE id = NEW.contact_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Marketing contact could not be updated'; END IF;
   -- Older published senders update their counters themselves. Only the new sender opts into atomic counting.
   IF NEW.source_counted THEN
     IF NEW.campaign_id IS NOT NULL THEN
       UPDATE public.email_campaigns SET total_sent = coalesce(total_sent,0) + 1 WHERE id = NEW.campaign_id;
     ELSIF NEW.rule_id IS NOT NULL THEN
       UPDATE public.automation_rules SET total_sent = coalesce(total_sent,0) + 1 WHERE id = NEW.rule_id;
     END IF;
   END IF;
 END IF;
 RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.track_accepted_marketing_email() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_accepted_marketing_email() TO service_role;