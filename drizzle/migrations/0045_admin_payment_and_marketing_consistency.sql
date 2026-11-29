ALTER TABLE public.booking_amendments ADD COLUMN top_up_due numeric CHECK (top_up_due >= 0);
COMMENT ON COLUMN public.booking_amendments.top_up_due IS 'Saved ledger-based amount due in GBP; null on legacy requests.';
CREATE OR REPLACE FUNCTION public.record_cancellation_refund(_booking_id uuid, _request_id uuid, _payment_id uuid, _refund_id text, _pence integer, _refunded_total_pence integer, _actor_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE p public.payments%ROWTYPE; total numeric;
BEGIN
 IF _pence <= 0 OR _refunded_total_pence < _pence OR nullif(btrim(_refund_id), '') IS NULL THEN RAISE EXCEPTION 'Invalid refund record'; END IF;
 SELECT * INTO p FROM public.payments WHERE id = _payment_id AND booking_id = _booking_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found for booking'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.cancellation_requests WHERE id = _request_id AND (booking_id = _booking_id OR booking_ref = (SELECT booking_ref FROM public.bookings WHERE id = _booking_id))) THEN RAISE EXCEPTION 'Cancellation request not found for booking'; END IF;
 IF EXISTS (SELECT 1 FROM public.activity_logs WHERE action = 'cancellation_refund_issued' AND entity_id = _booking_id AND diff->>'refund_id' = _refund_id) THEN RETURN; END IF;
 total := greatest(coalesce(p.refunded_amount, 0), _refunded_total_pence::numeric / 100);
 IF total > p.amount THEN RAISE EXCEPTION 'Refund exceeds payment'; END IF;
 UPDATE public.payments SET refunded_amount = total, status = CASE WHEN total >= amount THEN 'refunded' ELSE 'partial' END, processor_status = CASE WHEN total >= amount THEN 'refunded' ELSE 'partially_refunded' END WHERE id = _payment_id;
 INSERT INTO public.activity_logs(action, entity, entity_id, actor_id, diff) VALUES ('cancellation_refund_issued', 'booking', _booking_id, _actor_id, jsonb_build_object('request_id', _request_id, 'payment_id', _payment_id, 'refund_id', _refund_id, 'pence', _pence, 'refunded_total_pence', _refunded_total_pence));
END; $fn$;
REVOKE ALL ON FUNCTION public.record_cancellation_refund(uuid,uuid,uuid,text,integer,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_cancellation_refund(uuid,uuid,uuid,text,integer,integer,uuid) TO service_role;
CREATE OR REPLACE VIEW public.contacts WITH (security_invoker = true) AS
WITH drv AS (
 SELECT lower(btrim(email)) AS e FROM public.drivers WHERE email IS NOT NULL
 UNION SELECT lower(btrim(email)) FROM public.contact_messages WHERE email IS NOT NULL AND (source = 'driver' OR subject ~* '(driver|partner application)')
), b AS (
 SELECT lower(btrim(email)) AS e, max(customer_name) AS name, count(*)::int AS n, max(pickup_date) AS last_b, min(created_at) AS first_at,
 bool_or(status IS DISTINCT FROM 'cancelled' AND status IS DISTINCT FROM 'rejected') AS eligible,
 min(created_at) FILTER (WHERE status IS DISTINCT FROM 'cancelled' AND status IS DISTINCT FROM 'rejected') AS eligible_at
 FROM public.bookings WHERE deleted_at IS NULL AND email IS NOT NULL AND btrim(email) <> '' GROUP BY 1
), q AS (
 SELECT lower(btrim(email)) AS e, max(name) AS name, max(created_at) AS last_q FROM (SELECT email,name,created_at FROM public.contact_messages UNION ALL SELECT email,customer_name,created_at FROM public.custom_tour_requests) x WHERE email IS NOT NULL AND btrim(email) <> '' GROUP BY 1
), em AS (SELECT e FROM b UNION SELECT e FROM q UNION SELECT lower(btrim(email)) FROM public.marketing_contacts)
SELECT coalesce(mc.id,md5(em.e)::uuid) AS id, coalesce(mc.name,b.name,q.name) AS name, em.e AS email,
 coalesce(mc.source,CASE WHEN b.e IS NOT NULL THEN 'booking' WHEN q.e IS NOT NULL THEN 'enquiry' ELSE 'manual' END) AS source,
 (s.email IS NULL AND mc.unsubscribed_at IS NULL AND mc.suppressed_reason IS NULL AND (coalesce(mc.opted_in,false) OR coalesce(b.eligible,false))) AS marketing_consent,
 CASE WHEN mc.opted_in THEN mc.opted_in_at WHEN b.eligible THEN b.eligible_at END AS consent_date,
 CASE WHEN mc.opted_in THEN mc.opt_in_source WHEN b.eligible THEN 'past_booking' END AS consent_source,
 coalesce(mc.unsubscribed_at,CASE WHEN s.reason = 'unsubscribed' THEN s.added_at END) AS unsubscribed_at,
 s.reason AS suppression_reason, b.last_b AS last_booking_date, q.last_q AS last_enquiry_date, coalesce(b.n,0) AS total_bookings, coalesce(mc.tags,'{}'::text[]) AS tags
FROM em LEFT JOIN public.marketing_contacts mc ON mc.email = em.e LEFT JOIN b ON b.e = em.e LEFT JOIN q ON q.e = em.e LEFT JOIN public.suppression_list s ON s.email = em.e
WHERE em.e LIKE '%@%' AND NOT EXISTS (SELECT 1 FROM drv WHERE drv.e = em.e) AND ((SELECT auth.role()) = 'service_role' OR public.has_role(auth.uid(),'admin'));
GRANT SELECT ON public.contacts TO authenticated,service_role;