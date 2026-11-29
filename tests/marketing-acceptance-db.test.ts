import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// All fixtures and routines are transaction-local: no live customer rows or sends.
const original = readFileSync("drizzle/migrations/0048_scoped_email_claim_and_atomic_send_tracking.sql", "utf8");
const compatible = readFileSync("drizzle/migrations/0049_compatible_email_acceptance_counters.sql", "utf8");
const functions = (original.slice(0, original.indexOf("CREATE OR REPLACE FUNCTION public.track_accepted_marketing_email"))
  + compatible.slice(compatible.indexOf("CREATE OR REPLACE FUNCTION public.track_accepted_marketing_email"))
  + "\nCREATE TRIGGER email_queue_track_acceptance AFTER UPDATE ON public.email_queue FOR EACH ROW EXECUTE FUNCTION public.track_accepted_marketing_email();")
  .replaceAll("public.", "pg_temp.")
  .replace(/^(REVOKE|GRANT).*;$/gm, "");
const tables = ["email_queue", "marketing_contacts", "email_campaigns", "automation_rules", "email_campaign_sends", "automation_sends"];
const schema = tables.map(t => `CREATE TEMP TABLE ${t} (LIKE public.${t} INCLUDING DEFAULTS);`).join("\n");
const contact = "11111111-1111-4111-8111-111111111111";
const campaign = "22222222-2222-4222-8222-222222222222";
const other = "33333333-3333-4333-8333-333333333333";
const fixture = `INSERT INTO marketing_contacts(id,email) VALUES ('${contact}','test@example.com');
INSERT INTO email_campaigns(id,name,subject,body) VALUES ('${campaign}','Test','Test','Test');
INSERT INTO email_queue(contact_id,email,campaign_id,run_key) VALUES ('${contact}','test@example.com','${campaign}','once');`;
const accept = "UPDATE email_queue SET status='sent',sent_at='2026-11-29T12:00:00Z',provider_message_id='provider-test',source_counted=true;";
function run(sql: string) {
  return execFileSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"], { input: `BEGIN; ${schema} ${functions} ${fixture} ${sql} ROLLBACK;`, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
}
describe.skipIf(!process.env["PGHOST"])("atomic marketing acceptance", () => {
  it("does not double-count emails sent by the older published sender", () => {
    expect(run(`UPDATE email_queue SET status='sent',sent_at='2026-11-29T12:00:00Z',provider_message_id='legacy-provider'; SELECT last_marketing_at IS NOT NULL,(SELECT total_sent FROM email_campaigns) FROM marketing_contacts;`)).toBe("t|0");
  }, 30000);
  it("records the quiet date and campaign total exactly once, including replay", () => {
    expect(run(`${accept} ${accept} SELECT last_marketing_at='2026-11-29T12:00:00Z'::timestamptz,(SELECT total_sent FROM email_campaigns) FROM marketing_contacts;`)).toBe("t|1");
  }, 30000);
  it("a quiet-date write failure rolls back acceptance and counters", () => {
    expect(run(`ALTER TABLE marketing_contacts ADD CONSTRAINT quiet_write_failure CHECK(last_marketing_at IS NULL); DO $test$ BEGIN ${accept} EXCEPTION WHEN check_violation THEN NULL; END $test$; SELECT status,(SELECT last_marketing_at IS NULL FROM marketing_contacts),(SELECT total_sent FROM email_campaigns) FROM email_queue;`)).toBe("pending|t|0");
  }, 30000);
  it("campaign-scoped claiming leaves other campaigns pending", () => {
    expect(run(`INSERT INTO email_queue(contact_id,email,campaign_id,run_key) VALUES ('${contact}','other@example.com','${other}','once'); SELECT count(*) FROM pg_temp.claim_email_queue_scoped(50,50,now()-interval '1 day','${campaign}'); SELECT status FROM email_queue WHERE campaign_id='${other}';`)).toBe("1\npending");
  }, 30000);
  it("scoped and automatic claims share the in-flight daily cap", () => {
    expect(run(`INSERT INTO email_queue(contact_id,email,campaign_id,run_key) VALUES ('${contact}','other@example.com','${other}','once'); SELECT count(*) FROM pg_temp.claim_email_queue_scoped(50,1,now()-interval '1 day','${campaign}'); SELECT count(*) FROM pg_temp.claim_email_queue_capped(50,1,now()-interval '1 day');`)).toBe("1\n0");
  }, 30000);
});