import type { Metadata } from "next";

import { DocsHomePage } from "@/components/home-page";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return <DocsHomePage />;
}
