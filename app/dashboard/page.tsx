import { Dashboard } from "../components/dashboard";

type Tab = "listings" | "requests";

export const metadata = { title: "Dashboard — LendLoop" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { tab } = await searchParams;
  const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  const initialTab: Tab = tab === "requests" ? "requests" : "listings";

  return (
    <main className="wrap" style={{ paddingBottom: "3rem" }}>
      <section style={{ padding: "2.25rem 0 0.5rem" }}>
        <span className="eyebrow">Your space</span>
        <h1>Dashboard</h1>
        <p className="lede muted">
          List the tools you are happy to lend, answer requests, and follow each
          loan from request to return.
        </p>
      </section>

      {authEnabled ? (
        <Dashboard initialTab={initialTab} />
      ) : (
        <div className="panel empty">
          <strong>Sign-in is not configured</strong>
          <p className="small">
            Add <code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{" "}
            <code>CLERK_SECRET_KEY</code> to <code>.env.local</code>, restart the
            dev server, and this page becomes your dashboard. The public board
            on the home page works without Clerk.
          </p>
        </div>
      )}
    </main>
  );
}
