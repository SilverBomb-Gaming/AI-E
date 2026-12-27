import { DemoApp } from "@/components/demo/DemoApp";
import { SiteNav } from "@/components/SiteNav";

const scopeItems = [
  {
    title: "What runs here",
    detail: "Planner, session memory, hybrid knowledge search, and a mock ADK session. Every control on this page executes in the browser or on this host.",
  },
  {
    title: "What stays local",
    detail: "Workstation hardware, local model servers, and folder watchers stay off this hosted page. The demo only shows controls that run here.",
  },
  {
    title: "What it refuses",
    detail: "Unsupported engines, scene mutation, and autonomous shipping stay blocked in the open. Plans remain review-gated.",
  },
];

export default function HomePage() {
  return (
    <main className="page-shell pb-16">
      <SiteNav current="demo" />
      <section className="relative z-10 mx-auto max-w-6xl px-6 pb-8 pt-8 lg:px-10 lg:pt-12">
        <p className="section-label">AI-E live demo</p>
        <h1 className="headline mt-4 max-w-4xl text-5xl font-semibold leading-[0.94] text-ink sm:text-6xl">
          Current AI-E architecture, running without a GPU or a paid API.
        </h1>
        <p className="mt-5 max-w-3xl text-lg leading-8 body-muted">
          This hosted page is one demo of the current stack: bounded planning, shared memory, knowledge retrieval, and the Agent Development Kit mock loop.
        </p>
      </section>
      <section className="relative z-10 mx-auto min-w-0 max-w-6xl px-6 lg:px-10">
        <DemoApp />
      </section>
      <section className="relative z-10 mx-auto mt-10 max-w-6xl px-6 lg:px-10">
        <div className="grid gap-5 md:grid-cols-3">
          {scopeItems.map((item) => (
            <article key={item.title} className="glass-card rounded-[1.5rem] p-6 shadow-float">
              <h2 className="headline text-xl font-semibold">{item.title}</h2>
              <p className="mt-3 text-sm leading-7 body-muted">{item.detail}</p>
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
