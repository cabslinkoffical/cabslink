/**
 * Online card checkout switch. Kept false while Stripe is disconnected so
 * customer booking and payment screens offer cash, bank transfer and WhatsApp
 * only instead of an unavailable card form.
 */
export const ONLINE_CARD_PAYMENTS_ENABLED = false;

export function onlineCardPaymentsEnabled(): boolean {
  if (!ONLINE_CARD_PAYMENTS_ENABLED) return false;
  const token = import.meta.env?.["VITE_PAYMENTS_CLIENT_TOKEN"];
  return typeof token === "string" && (token.startsWith("pk_test_") || token.startsWith("pk_live_"));
}