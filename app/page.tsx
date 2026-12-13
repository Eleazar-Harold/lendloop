import { Board } from "./components/board";

const authEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

export default function HomePage() {
  return (
    <main>
      <section className="wrap hero">
        <span className="eyebrow">Neighbourhood tool lending</span>
        <h1>Borrow the drill. Return the ladder. Skip the group chat.</h1>
        <p className="lede">
          LendLoop is one board for the tools on your street: what exists,
          whether it is free on the dates you need, and who is borrowing what.
          Owners get a signed webhook when a request arrives; overdue borrowers
          get reminded without anyone sending an awkward text.
        </p>
      </section>

      <div className="wrap">
        <Board authMode={authEnabled ? "clerk" : "none"} />
      </div>

      <footer className="wrap footer">
        <p>
          Public board shows tools and availability only — never owner names,
          emails or addresses. Owners and borrowers are the only people who can
          see a loan.
        </p>
        <p>
          Every notification leaves Convex signed with HMAC-SHA256 over the raw
          request body, and every write-back is idempotent.
        </p>
      </footer>
    </main>
  );
}
