"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "fumadocs-ui/components/ui/popover";

import packageMenu from "@/.generated/package-menu.json";

type MenuColor = "green" | "purple" | "blue" | "orange";

interface MenuPackage {
  name: string;
  href: string;
  card: string;
  description?: string;
}

interface MenuColumn {
  title: string;
  color: string;
  packages: MenuPackage[];
}

interface ColumnStyle {
  column: string;
  heading: string;
  card: string;
  texture: string;
}

const textureDirectory = "/textures/pixel-perfection";

// Each column gets its own hue for the accent rule, heading and card hover, in both themes,
// and a matching Pixel Perfection block texture behind its cards.
const columnColors: Record<MenuColor, ColumnStyle> = {
  green: {
    column: "border-t-emerald-500 bg-emerald-500/5",
    heading: "text-emerald-700 dark:text-emerald-400",
    card: "hover:border-emerald-500/60 focus-visible:outline-emerald-500",
    texture: `${textureDirectory}/emerald_block.png`,
  },
  purple: {
    column: "border-t-violet-500 bg-violet-500/5",
    heading: "text-violet-700 dark:text-violet-400",
    card: "hover:border-violet-500/60 focus-visible:outline-violet-500",
    texture: `${textureDirectory}/purpur_block.png`,
  },
  blue: {
    column: "border-t-sky-500 bg-sky-500/5",
    heading: "text-sky-700 dark:text-sky-400",
    card: "hover:border-sky-500/60 focus-visible:outline-sky-500",
    texture: `${textureDirectory}/lapis_block.png`,
  },
  orange: {
    column: "border-t-amber-500 bg-amber-500/5",
    heading: "text-amber-700 dark:text-amber-400",
    card: "hover:border-amber-500/60 focus-visible:outline-amber-500",
    texture: `${textureDirectory}/honeycomb_block.png`,
  },
};

// Nearly opaque across the bottom third of the column, fading to fully transparent at the top.
const textureFade = "linear-gradient(to top, rgb(0 0 0 / 0.9) 0%, rgb(0 0 0 / 0.9) 33.333%, transparent 100%)";

/**
 * A tiled block texture, turned 30° anticlockwise. The tiled layer is three times the column's
 * size in each direction so that the turned tiles still cover every corner of the column.
 * Each tile is one column wide and keeps the texture's original aspect ratio.
 */
function ColumnTexture({ texture }: { texture: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{ maskImage: textureFade, WebkitMaskImage: textureFade }}
    >
      <div
        className="absolute -inset-full -rotate-30"
        style={{
          backgroundImage: `url("${texture}")`,
          backgroundSize: "calc(100% / 3) auto",
          backgroundRepeat: "repeat",
          imageRendering: "pixelated",
        }}
      />
    </div>
  );
}

/**
 * Shows a manifest description verbatim, except that text between single asterisks is
 * italicized and the asterisks themselves are not shown.
 */
function Description({ text }: { text: string }) {
  return text.split(/\*([^*]+)\*/).map((part, index) => (index % 2 === 1 ? <em key={index}>{part}</em> : part));
}

const columns = packageMenu as MenuColumn[];

function colorsOf(color: string) {
  if (!Object.hasOwn(columnColors, color)) throw new Error(`Unknown package menu color "${color}"`);
  return columnColors[color as MenuColor];
}

export function PackageMenu() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const close = () => setOpen(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        className="inline-flex items-center gap-1 rounded-md p-2 text-sm text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground focus-visible:outline-2 focus-visible:outline-fd-ring data-popup-open:text-fd-foreground"
      >
        Packages
        <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        aria-label="Bedform packages"
        className="w-[min(76rem,calc(100vw-1rem))] p-4 sm:p-5 bg-fd-popover/95"
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {columns.map((column, index) => {
            const colors = colorsOf(column.color);
            const headingId = `${id}-column-${index}`;

            return (
              <section
                key={column.title}
                aria-labelledby={headingId}
                className={`relative isolate overflow-hidden rounded-xl border border-t-4 p-3 ${colors.column}`}
              >
                <ColumnTexture texture={colors.texture} />
                <h2 id={headingId} className={`relative mb-3 text-xs font-semibold uppercase tracking-wider ${colors.heading}`}>
                  {column.title}
                </h2>
                <ul className="relative flex flex-col gap-2">
                  {column.packages.map((item) => (
                    <li key={item.name}>
                      {item.card === "large" ? (
                        <Link
                          href={item.href}
                          onClick={close}
                          className={`block rounded-lg border bg-fd-card p-3 transition-colors hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-offset-2 ${colors.card}`}
                        >
                          <span className="block font-mono text-sm font-semibold text-fd-foreground">{item.name}</span>
                          <span className="mt-1.5 block text-sm leading-relaxed text-fd-muted-foreground">
                            {item.description && <Description text={item.description} />}
                          </span>
                        </Link>
                      ) : (
                        <Link
                          href={item.href}
                          onClick={close}
                          className={`block truncate rounded-md border bg-fd-card px-2.5 py-1.5 font-mono text-[0.8125rem] text-fd-foreground transition-colors hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-offset-2 ${colors.card}`}
                        >
                          {item.name}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-fd-muted-foreground">
          Block textures from{" "}
          <a className="underline underline-offset-2" href="https://github.com/Athemis/PixelPerfectionCE">
            Pixel Perfection
          </a>{" "}
          by XSSheep and contributors, licensed under{" "}
          <a className="underline underline-offset-2" href="https://creativecommons.org/licenses/by-sa/4.0/">
            CC BY-SA 4.0
          </a>
          .
        </p>
      </PopoverContent>
    </Popover>
  );
}
