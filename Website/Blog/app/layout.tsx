import type { Metadata } from "next";

import { SiteLayout } from "../../Shared/SiteLayout";

export const metadata: Metadata = {
  metadataBase: new URL("https://blog.bedform.dev"),
  title: "Bedform Blog",
  description: "News and release notes for Bedform, the Minecraft Bedrock add-on toolkit.",
  alternates: {
    canonical: "/",
  },
};

export default SiteLayout;
