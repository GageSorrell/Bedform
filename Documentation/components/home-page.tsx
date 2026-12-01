import Link from "next/link";
import { HomeLayout } from "fumadocs-ui/layouts/home";

import { baseOptions } from "@/lib/layout";

const sections = [
  {
    title: "Players",
    href: "/docs/players/",
    description: "Install add-ons built with Bedform and use their in-world levers, sliders, wheels, and panels.",
  },
  {
    title: "Framework",
    href: "/docs/framework/",
    description: "Install Bedform, configure your first add-on build, and explore in-world interfaces and physics.",
  },
  {
    title: "API packages",
    href: "/docs/api/",
    description: "Explore the Minecraft Script API mirrors and shared Effect utilities.",
  },
  {
    title: "Bedform UI",
    href: "/docs/ui/",
    description: "Use Ore UI components, styles, and interaction patterns in a React web app.",
  },
];

export function DocsHomePage() {
  return (
    <HomeLayout {...baseOptions()}>
      <main id="main-content" className="mx-auto w-full max-w-5xl px-6 pt-16 pb-20 sm:pt-24">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Bedform documentation</h1>
        <p className="mt-5 max-w-2xl text-lg leading-relaxed text-fd-muted-foreground">
          Build Minecraft Bedrock add-ons with TypeScript, in-world React interfaces, and custom physics.
          Use Bedform UI for React apps on the web, or learn how to play add-ons built with Bedform.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <Link href="/docs/framework/installation/" className="ore-button" data-color="primary">
            Install Bedform
          </Link>
          <Link href="/docs/framework/configuration/#script-add-on-builds" className="ore-button">
            Build an add-on
          </Link>
        </div>
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {sections.map(({ title, href, description }) => (
            <Link
              key={href}
              href={href}
              className="rounded-xl border border-fd-border bg-fd-card p-5 hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-offset-4"
            >
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="mt-2 leading-relaxed text-fd-muted-foreground">{description}</p>
            </Link>
          ))}
        </div>
      </main>
    </HomeLayout>
  );
}
