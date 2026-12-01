"use client";

import type { ComponentProps } from "react";
import Link from "next/link";

export function SiteBrand() {
  return (
    <span className="inline-flex items-center text-fd-foreground">
      <Link
        className="inline-flex items-center gap-2 text-lg font-normal leading-none max-sm:gap-1.5 max-sm:text-sm"
        href="/"
        aria-label="Bedform documentation home"
        style={{ fontFamily: "var(--ore-font-display)" }}
      >
        <span>Bedform Docs</span>
      </Link>
    </span>
  );
}

export function SiteBrandSlot(props: ComponentProps<"a">) {
  return (
    <div className={props.className}>
      <SiteBrand />
    </div>
  );
}
