import Link from "next/link";
import { AdminConsole } from "../components/admin";

export const metadata = { title: "Admin — LendLoop" };

export default function AdminPage() {
  const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

  return (
    <main className="wrap" style={{ paddingBottom: "3rem" }}>
      <section style={{ padding: "2.25rem 0 0.5rem" }}>
        <span className="eyebrow">Moderation</span>
        <h1>Admin</h1>
        <p className="lede muted">
          Review every loan, remove unsafe listings, and mark neighbours as
          trusted. Every action here is written to the audit log.
        </p>
        <p className="small">
          <Link href="/admin/automation">Automation console →</Link>
        </p>
      </section>

      {authEnabled ? (
        <AdminConsole />
      ) : (
        <div className="panel empty">
          <strong>Sign-in is not configured</strong>
          <p className="small">
            Clerk keys are required before the admin console can load.
          </p>
        </div>
      )}
    </main>
  );
}
