import { DemoApp } from "@/components/demo/DemoApp";
import { SiteNav } from "@/components/SiteNav";

export default function HomePage() {
  return (
    <main className="page-shell pb-16">
      <SiteNav current="demo" />
      <section className="relative z-10 mx-auto max-w-6xl px-4 pb-6 pt-8 sm:px-6 lg:px-10 lg:pt-10">
        <p className="section-label">Hire-ready live sample</p>
        <h1 className="headline mt-4 max-w-4xl text-4xl font-semibold leading-[0.96] sm:text-6xl">
          This is a sample of the AI-E systems you get if you hire me.
        </h1>
        <p className="mt-5 max-w-3xl text-base leading-8 body-muted sm:text-lg">
          Local-first AI systems engineering: a 5-layer Agent Development Kit, deterministic safety hooks, verifiable citations, session memory compaction, and bounded multi-agent orchestration. This hosted page runs 100% deterministically with zero paid cloud APIs.
        </p>
      </section>
      <section className="relative z-10 mx-auto min-w-0 max-w-6xl px-4 sm:px-6 lg:px-10">
        <DemoApp />
      </section>
    </main>
  );
}
