import { source } from "@/lib/source";
import siteConfig from "@/site-config.json";

export async function getLLMText(page: (typeof source)["$inferPage"]) {
  const processed = await page.data.getText("processed");

  return `# ${page.data.title} (${siteConfig.origin}${page.url}/)

${processed}`;
}
