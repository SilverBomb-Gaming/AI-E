import type { Metadata } from "next";
import { IBM_Plex_Mono, Inter } from "next/font/google";
import type { ReactNode } from "react";

import "@/design-system/tokens.css";
import "@/design-system/components.css";

const sans = Inter({
  subsets: ["latin"],
  variable: "--font-studio-sans",
  display: "swap",
});

const mono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-studio-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "AI-E Studio by SilverBomb Studios",
  description:
    "Pro Studio Workstation for reviewing local AI-E renders, guiding agents, and queueing redos without a required cloud API.",
};

export default function StudioLayout({ children }: { children: ReactNode }) {
  return <div className={`${sans.variable} ${mono.variable} aie-font-scope`}>{children}</div>;
}
