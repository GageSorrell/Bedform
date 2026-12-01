import {
  type DocsPageProps,
  getDocsMetadata,
  renderDocsPage,
} from "@/components/docs-page";
import { source } from "@/lib/source";

export default function Page(props: DocsPageProps) {
  return renderDocsPage(props);
}

export function generateStaticParams() {
  return source.getPages().map((page) => ({ slug: page.slugs }));
}

export function generateMetadata(props: DocsPageProps) {
  return getDocsMetadata(props);
}
