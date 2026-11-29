import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const migration = readFileSync("drizzle/migrations/0045_admin_payment_and_marketing_consistency.sql", "utf8");
const refundMigration = readFileSync("drizzle/migrations/0046_refund_record_payment_status_type.sql", "utf8");
const fn = refundMigration.slice(refundMigration.indexOf("CREATE OR REPLACE FUNCTION"), refundMigration.indexOf("REVOKE ALL"))
  .replaceAll("public.record_cancellation_refund", "pg_temp.record_cancellation_refund")
  .replaceAll("public.payments", "pg_temp.payments").replaceAll("public.bookings", "pg_temp.bookings")
  .replaceAll("public.cancellation_requests", "pg_temp.cancellation_requests").replaceAll("public.activity_logs", "pg_temp.activity_logs");
const view = migration.slice(migration.indexOf("CREATE OR REPLACE VIEW"), migration.indexOf("GRANT SELECT"))
  .replace("CREATE OR REPLACE VIEW public.contacts", "CREATE TEMP VIEW contacts")
  .replaceAll("public.", "pg_temp.")
  .replace("((SELECT auth.role()) = 'service_role' OR pg_temp.has_role(auth.uid(),'admin'))", "true");
const schema = `CREATE TEMP TABLE payments(id uuid, booking_id uuid, amount numeric, refunded_amount numeric, status public.payment_status, processor_status text);
CREATE TEMP TABLE bookings(id uuid,booking_ref text,email text,customer_name text,status text,deleted_at timestamptz,pickup_date date,created_at timestamptz);
CREATE TEMP TABLE cancellation_requests(id uuid,booking_id uuid,booking_ref text);
CREATE TEMP TABLE activity_logs(action text,entity text,entity_id uuid,actor_id uuid,diff jsonb);
CREATE TEMP TABLE drivers(email text);
CREATE TEMP TABLE contact_messages(email text,name text,source text,subject text,created_at timestamptz);
CREATE TEMP TABLE custom_tour_requests(email text,customer_name text,created_at timestamptz);
CREATE TEMP TABLE marketing_contacts(id uuid,email text,name text,source text,opted_in boolean,opted_in_at timestamptz,opt_in_source text,unsubscribed_at timestamptz,suppressed_reason text,tags text[]);
CREATE TEMP TABLE suppression_list(email text,reason text,added_at timestamptz);`;
function run(sql: string) {
  return execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: `BEGIN; ${schema} ${fn} ${view} ${sql} ROLLBACK;`, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}
const bookingId = "11111111-1111-4111-8111-111111111111";
const requestId = "22222222-2222-4222-8222-222222222222";
const paymentId = "33333333-3333-4333-8333-333333333333";
const refundFixture = `INSERT INTO bookings(id,booking_ref) VALUES ('${bookingId}','CL-test'); INSERT INTO cancellation_requests(id,booking_id) VALUES ('${requestId}','${bookingId}'); INSERT INTO payments VALUES ('${paymentId}','${bookingId}',100,0,'paid',NULL);`;
const record = `SELECT pg_temp.record_cancellation_refund('${bookingId}','${requestId}','${paymentId}','re_test',2000,2000,NULL);`;
describe.skipIf(!process.env["PGHOST"])("isolated admin database consistency", () => {
  it("records a £20 refund and audit exactly once on replay", () => {
    expect(run(`${refundFixture} ${record} ${record} SELECT refunded_amount,status,(SELECT count(*) FROM activity_logs) FROM payments;`)).toBe("20.0000000000000000|partial|1");
  }, 30000);
  it("does not change the payment when its audit write fails", () => {
    expect(run(`${refundFixture} ALTER TABLE activity_logs ADD CONSTRAINT fail_test CHECK (false); DO $test$ BEGIN PERFORM pg_temp.record_cancellation_refund('${bookingId}','${requestId}','${paymentId}','re_test',2000,2000,NULL); EXCEPTION WHEN check_violation THEN NULL; END $test$; SELECT refunded_amount,(SELECT count(*) FROM activity_logs) FROM payments;`)).toBe("0|0");
  }, 30000);
  it.each(["cancelled", "rejected"])("only %s bookings do not grant offer consent", (status) => {
    expect(run(`INSERT INTO bookings(email,status,created_at) VALUES ('test@example.com','${status}',now()); SELECT marketing_consent,total_bookings FROM contacts;`)).toBe("f|1");
  }, 30000);
  it("one live booking grants soft opt-in while suppression still overrides it", () => {
    expect(run("INSERT INTO bookings(email,status,created_at) VALUES ('test@example.com','confirmed',now()); SELECT marketing_consent FROM contacts; INSERT INTO suppression_list(email,reason) VALUES ('test@example.com','unsubscribed'); SELECT marketing_consent FROM contacts;")).toBe("t\nf");
  }, 30000);
});