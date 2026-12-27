import Link from "next/link";

import { ThemeToggle } from "@/components/demo/ThemeToggle";

export function SiteNav({ current }: { current: "demo" | "studio" | "analyze" | "upgrade" }) {
  return (
    <header className="relative z-10 mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-5 sm:px-6 lg:px-10">
      <Link href="/" className="headline shrink-0 whitespace-nowrap text-lg font-semibold tracking-tight">
        AI-E
      </Link>
      <nav className="flex flex-wrap items-center justify-end gap-2 text-sm font-semibold">
        <span className={current === "demo" ? "rounded-full bg-[var(--color-coral)] px-4 py-2 text-[#06201c]" : "rounded-full border border-[var(--color-border)] px-4 py-2"}>
          Live sample
        </span>
        <ThemeToggle />
      </nav>
    </header>
  );
}
