import type { Metadata, Viewport } from "next";
import { notFound, redirect } from "next/navigation";

import { PhonePage } from "../_phone/PhonePage";
import { NormalizeCode } from "../_phone/Protocol";

export const metadata: Metadata = {
  title: "Phone input | Bedform",
  description: "Send text or an image from this phone to a Minecraft add-on.",
  robots: { index: false, follow: false },
  // The path holds the pairing code, so no request from this page may carry it in a Referer.
  referrer: "no-referrer",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};

/**
 * `https://bedform.dev/<code>`: the phone input page. Codes always start with a digit, so this route
 * can never shadow a static route such as `/terms` or `/content-policy`. Lowercase, spaced or hyphenated
 * codes redirect to the canonical form; anything else is not found.
 */
export default async function PairingCodePage(props: PageProps<"/[code]">) {
  const { code } = await props.params;
  let raw: string;
  try {
    raw = decodeURIComponent(code);
  } catch {
    notFound();
  }

  const canonical: string | undefined = NormalizeCode(raw);
  if (canonical === undefined) {
    notFound();
  }

  if (canonical !== code) {
    redirect(`/${canonical}`);
  }

  return <PhonePage code={canonical} />;
}
