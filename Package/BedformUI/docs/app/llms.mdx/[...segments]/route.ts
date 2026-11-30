import { getLLMText } from "@/lib/get-llm-text";
import { source } from "@/lib/source";
import { notFound } from "next/navigation";

export const dynamic = "force-static";

interface MarkdownRouteProps {
  params: Promise<{ segments: string[] }>;
}

export async function GET(_request: Request, { params }: MarkdownRouteProps) {
  const { segments } = await params;

  if (segments[0] !== "docs" || segments.at(-1) !== "content.md") {
    notFound();
  }

  const page = source.getPage(segments.slice(1, -1));

  if (!page) {
    notFound();
  }

  return new Response(await getLLMText(page), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({
    segments: ["docs", ...page.slugs, "content.md"],
  }));
}
