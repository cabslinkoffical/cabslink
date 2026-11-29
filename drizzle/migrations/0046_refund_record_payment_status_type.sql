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
 UPDATE public.payments SET refunded_amount = total, status = (CASE WHEN total >= amount THEN 'refunded' ELSE 'partial' END)::public.payment_status, processor_status = CASE WHEN total >= amount THEN 'refunded' ELSE 'partially_refunded' END WHERE id = _payment_id;
 INSERT INTO public.activity_logs(action, entity, entity_id, actor_id, diff) VALUES ('cancellation_refund_issued', 'booking', _booking_id, _actor_id, jsonb_build_object('request_id', _request_id, 'payment_id', _payment_id, 'refund_id', _refund_id, 'pence', _pence, 'refunded_total_pence', _refunded_total_pence));
END; $fn$;
REVOKE ALL ON FUNCTION public.record_cancellation_refund(uuid,uuid,uuid,text,integer,integer,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_cancellation_refund(uuid,uuid,uuid,text,integer,integer,uuid) TO service_role;