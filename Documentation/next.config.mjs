import { createMDX } from "fumadocs-mdx/next";
import { createNextStory } from "@fumadocs/story/next";
import uiMeta from "./content/docs/ui/meta.json" with { type: "json" };

const withMDX = createMDX();
const withStory = createNextStory();
const uiSections = uiMeta.pages
  .filter((page) => page !== "index" && !page.startsWith("---"))
  .join("|");

function permanent(source, destination) {
  return { source, destination, permanent: true };
}

/** @type {import("next").NextConfig} */
const config = {
  trailingSlash: true,
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  experimental: {
    useTypeScriptCli: true,
  },
  async redirects() {
    return [
      permanent("/OreUI", "/docs/ui/"),
      permanent("/OreUI/docs", "/docs/ui/"),
      permanent("/OreUI/docs.:extension(md|mdx)", "/docs/ui.:extension"),
      permanent("/OreUI/docs/:slug+.:extension(md|mdx)", "/docs/ui/:slug*.:extension"),
      permanent("/OreUI/docs/:slug+", "/docs/ui/:slug*/"),
      permanent("/OreUI/api/search", "/api/search/"),
      permanent("/OreUI/og/docs/:slug*", "/og/docs/ui/:slug*"),
      permanent("/OreUI/llms.mdx/docs/:segments+", "/llms.mdx/docs/ui/:segments*"),
      permanent("/OreUI/:file(llms\\.txt|llms-full\\.txt|sitemap\\.xml|robots\\.txt)", "/:file"),
      permanent(`/docs/:section(${uiSections})/:slug*`, "/docs/ui/:section/:slug*/"),
    ];
  },
  async rewrites() {
    return [
      { source: "/docs.:extension(md|mdx)", destination: "/llms.mdx/docs/content.md" },
      { source: "/docs/:slug+.:extension(md|mdx)", destination: "/llms.mdx/docs/:slug*/content.md" },
    ];
  },
};

export default withStory(withMDX(config));
