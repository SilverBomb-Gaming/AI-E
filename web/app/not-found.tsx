import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page-shell mx-auto max-w-3xl px-6 py-16">
      <div className="glass-card rounded-[2rem] p-8 shadow-float">
        <p className="section-label">Not found</p>
        <h1 className="headline mt-4 text-4xl font-semibold">That page is not part of the live demo.</h1>
        <p className="mt-3 text-sm leading-7 body-muted">
          The hosted site only serves the current planner, memory, knowledge, and agent-kit demos.
        </p>
        <Link href="/" className="mt-6 inline-flex rounded-full bg-ink px-5 py-3 text-sm font-semibold text-white">
          Back to the live demo
        </Link>
      </div>
    </main>
  );
}
