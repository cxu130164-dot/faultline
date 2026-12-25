import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "FaultLine — Build Beyond the Right Answer",
  description:
    "Misconception-Driven Interactive Debugger & Multi-Agent Socratic Sandbox with Deterministic Counterexample Verification and Bayesian Mastery Graphs.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen overflow-x-hidden bg-canvas text-ink antialiased selection:bg-brand-tint selection:text-brand-ink">
        {children}
      </body>
    </html>
  );
}
