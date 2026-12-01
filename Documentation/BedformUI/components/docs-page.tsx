import { getMDXComponents } from "@/components/mdx";
import { ViewOptionsPopover } from "@/components/view-options-popover";
import { getPageImageUrl, getPageMarkdownUrl, source } from "@/lib/source";
import { createRelativeLink } from "fumadocs-ui/mdx";
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  MarkdownCopyButton,
} from "fumadocs-ui/layouts/docs/page";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import repositoryDocs from "@/.generated/repository-docs.json";
import siteConfig from "@/site-config.json";

const repositoryPaths: Record<string, string> = repositoryDocs;

export interface DocsPageProps {
  params: Promise<{ slug?: string[] }>;
}

export async function renderDocsPage({ params }: DocsPageProps) {
  const { slug } = await params;
  const page = source.getPage(slug);

  if (!page) {
    notFound();
  }

  const MDX = page.data.body;
  const markdownUrl = getPageMarkdownUrl(page);
  const sourcePath = repositoryPaths[page.path] ?? `Documentation/BedformUI/content/docs/${page.path}`;
  const githubUrl = `${siteConfig.repository}/blob/Master/${sourcePath}`;

  return (
    <DocsPage toc={page.data.toc} full={page.data.full}>
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <div className="flex items-center gap-2 border-b pt-2 pb-6">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover markdownUrl={markdownUrl} githubUrl={githubUrl} />
      </div>
      <DocsBody>
        <MDX
          components={getMDXComponents({
            a: createRelativeLink(source, page),
          })}
        />
      </DocsBody>
    </DocsPage>
  );
}

export async function getDocsMetadata({
  params,
}: DocsPageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = source.getPage(slug);

  if (!page) {
    notFound();
  }

  const image = getPageImageUrl(page).url;
  const canonical = `${page.url}/`;

  return {
    title: page.data.title,
    description: page.data.description,
    alternates: { canonical },
    openGraph: {
      siteName: "Bedform Docs",
      url: canonical,
      images: image,
    },
    twitter: {
      images: image,
    },
  };
}
