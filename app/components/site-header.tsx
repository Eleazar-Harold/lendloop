import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";

function Brand() {
  return (
    <Link href="/" className="brand">
      <span className="brand-mark" aria-hidden>
        L
      </span>
      LendLoop
    </Link>
  );
}

export function SiteHeader({ authEnabled }: { authEnabled: boolean }) {
  if (!authEnabled) {
    return (
      <header className="site-header">
        <div className="wrap">
          <Brand />
          <nav className="nav">
            <Link href="/">Board</Link>
            <Link href="/dashboard">Dashboard</Link>
          </nav>
        </div>
      </header>
    );
  }

  return (
    <header className="site-header">
      <div className="wrap">
        <Brand />
        <nav className="nav">
          <Link href="/">Board</Link>
          <Show when="signed-in">
            <Link href="/dashboard">Dashboard</Link>
            <Link href="/admin">Admin</Link>
            <UserButton />
          </Show>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button className="btn primary sm" type="button">
                Sign in
              </button>
            </SignInButton>
          </Show>
        </nav>
      </div>
    </header>
  );
}
