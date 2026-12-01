import type { BaseLayoutProps, LinkItemType } from "fumadocs-ui/layouts/shared";

import { PackageMenu } from "@/components/package-menu";
import { SiteBrand, SiteBrandSlot } from "@/components/site-brand";
import siteConfig from "@/site-config.json";

export function baseOptions(showSections = true): BaseLayoutProps {
  const links: LinkItemType[] = [
    ...(showSections
      ? [
          {
            text: "Docs",
            url: "/docs/",
            active: "nested-url" as const,
          },
          {
            text: "Players",
            url: "/docs/players/",
            active: "nested-url" as const,
          },
          {
            text: "Bedform UI",
            url: "/docs/ui/",
            active: "nested-url" as const,
          },
        ]
      : []),
    { text: "Bedform", url: siteConfig.website, external: true },
    { text: "Blog", url: siteConfig.blog, external: true },
  ];

  return {
    nav: {
      title: <SiteBrand />,
      children: <PackageMenu />,
    },
    slots: {
      navTitle: SiteBrandSlot,
    },
    links,
    githubUrl: siteConfig.repository,
  };
}
