import "./globals.css";
import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexAnonymous, ConvexWithClerk } from "./components/providers";
import { SiteHeader } from "./components/site-header";

export const metadata: Metadata = {
  title: "LendLoop — borrow from your neighbours",
  description:
    "A neighbourhood tool-lending board with automated, signed reminder workflows.",
};

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
const clerkKey = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;

function ConfigNotice() {
  return (
    <main className="wrap" style={{ padding: "4rem 1.25rem" }}>
      <span className="eyebrow">Configuration required</span>
      <h1>LendLoop needs a Convex deployment</h1>
      <p className="lede">
        The app is built, but no backend is configured in this environment. Add
        the values below to <code>.env.local</code> and restart the dev server.
      </p>
      <div className="panel mt-1">
        <h2>Next steps</h2>
        <ol>
          <li>
            <code>pnpm convex:dev</code> — creates or connects a Convex
            deployment and writes <code>NEXT_PUBLIC_CONVEX_URL</code>.
          </li>
          <li>
            Add Clerk keys (<code>NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code>,{" "}
            <code>CLERK_SECRET_KEY</code>, <code>CLERK_JWT_ISSUER_DOMAIN</code>)
            from a Clerk app with the Convex integration enabled.
          </li>
          <li>
            Set the two HMAC secrets with{" "}
            <code>pnpm exec convex env set LENDLOOP_INBOUND_SECRET …</code>.
          </li>
          <li>
            Seed demo data: <code>pnpm exec convex run seed:demo</code>.
          </li>
        </ol>
        <p className="small muted">
          The public board works before Clerk is configured; sign-in and the
          dashboard need it.
        </p>
      </div>
    </main>
  );
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        {!convexUrl ? (
          <ConfigNotice />
        ) : clerkKey ? (
          <ClerkProvider publishableKey={clerkKey}>
            <ConvexWithClerk url={convexUrl}>
              <SiteHeader authEnabled />
              {children}
            </ConvexWithClerk>
          </ClerkProvider>
        ) : (
          <ConvexAnonymous url={convexUrl}>
            <SiteHeader authEnabled={false} />
            {children}
          </ConvexAnonymous>
        )}
      </body>
    </html>
  );
}
