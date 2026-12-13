import Link from "next/link";
import { AutomationConsole } from "../../components/automation-console";

export const metadata = { title: "Automation — LendLoop" };

export default function AutomationPage() {
  const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <main className="wrap" style={{ paddingBottom: "3rem" }}>
      <section style={{ padding: "2.25rem 0 0.5rem" }}>
        <span className="eyebrow">Operations</span>
        <h1>Automation</h1>
        <p className="lede muted">
          The outbox, the reminder ledger and every incident the error workflow
          has reported. Nothing here is a stored status string — each row is the
          record the workflow actually produced.
        </p>
        <p className="small">
          <Link href="/admin">← Back to admin</Link>
        </p>
      </section>

      {authEnabled ? (
        <AutomationConsole />
      ) : (
        <div className="panel empty">
          <strong>Sign-in is not configured</strong>
          <p className="small">Clerk keys are required for the operations view.</p>
        </div>
      )}
    </main>
  );
}
