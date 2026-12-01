import type { MetadataRoute } from "next";

import { source } from "@/lib/source";
import siteConfig from "@/site-config.json";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${siteConfig.origin}/` },
    ...source.getPages().map((page) => ({
      url: `${siteConfig.origin}${page.url}/`,
    })),
  ];
}
