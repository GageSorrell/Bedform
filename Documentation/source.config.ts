import { defineConfig, defineDocs } from "fumadocs-mdx/config";
import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { posix } from "node:path";

import repositoryDocs from "./.generated/repository-docs.json";
import siteConfig from "./site-config.json";

type MarkdownNode = { type: string; url?: string; children?: MarkdownNode[] };

const repositoryPaths: Record<string, string> = repositoryDocs;
const routesBySource = new Map(
  Object.entries(repositoryPaths).map(([page, source]) => [source, `/docs/${page.slice(0, -3)}/`]),
);
const frameworkReadme = repositoryPaths["framework/overview.md"];
routesBySource.set(frameworkReadme, "/docs/framework/overview/");

function rewriteRepositoryLinks() {
  return (tree: MarkdownNode, file: { path: string }) => {
    const page = file.path.replaceAll("\\", "/").split("content/docs/").at(-1);
    const source = page && repositoryPaths[page];
    if (!source) return;
    const sourceDirectory = posix.dirname(source);

    function visit(node: MarkdownNode) {
      const url = node.url;
      if (url && !/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(url)) {
        const parts = /^([^?#]+)(.*)$/.exec(url);
        if (parts) {
          const [, filename = "", suffix = ""] = parts;
          const target = posix.join(sourceDirectory, filename);
          let route = routesBySource.get(target);
          if (target === frameworkReadme) {
            if (suffix === "#installation") route = "/docs/framework/installation/";
            if (["#physics-asset-compiler", "#immutable-rigid-body-dynamics"].includes(suffix)) {
              route = "/docs/framework/physics/";
            }
          }
          const branchPath = node.type === "image" ? "raw/Master" : "blob/Master";
          node.url = route
            ? route + (suffix === "#installation" && target === frameworkReadme ? "" : suffix)
            : `${siteConfig.repository}/${branchPath}/${target}${suffix}`;
        }
      }
      node.children?.forEach(visit);
    }

    visit(tree);
  };
}

export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: pageSchema,
    postprocess: {
      includeProcessedMarkdown: true,
    },
  },
  meta: {
    schema: metaSchema,
  },
});

export default defineConfig({
  mdxOptions: {
    remarkPlugins: [rewriteRepositoryLinks],
  },
});
