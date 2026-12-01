import type { Metadata } from "next";

import siteConfig from "@/site-config.json";

const isDevelopment = process.env.NODE_ENV === "development";
const isVercelPreview = process.env.VERCEL_ENV === "preview";
const metadataBase = new URL(siteConfig.origin);
const faviconVariant = isDevelopment
  ? ".dev"
  : isVercelPreview
    ? ".preview"
    : "";

export const favicon = {
  ico: `/favicon/favicon${faviconVariant}.ico`,
  svg: `/favicon/favicon${faviconVariant}.svg`,
};

export const metadata: Metadata = {
  metadataBase,
  title: {
    default: "Bedform documentation",
    template: "%s | Bedform Docs",
  },
  description: "Documentation for the Bedform framework, API packages, and React UI library.",
  icons: {
    apple: new URL("favicon/apple-touch-icon.png", metadataBase),
  },
  manifest: new URL("favicon/site.webmanifest", metadataBase),
  openGraph: {
    type: "website",
    siteName: "Bedform Docs",
    images: [{ url: new URL("/og/docs/image.png", metadataBase) }],
  },
  twitter: {
    card: "summary_large_image",
    images: [new URL("/og/docs/image.png", metadataBase)],
  },
};
