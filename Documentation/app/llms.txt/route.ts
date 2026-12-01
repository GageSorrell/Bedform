import { llms } from "fumadocs-core/source";

import { source } from "@/lib/source";
import siteConfig from "@/site-config.json";

export const dynamic = "force-static";

export function GET() {
  const index = llms(source)
    .index()
    .replaceAll("](/", `](${siteConfig.origin}/`);

  return new Response(index);
}
