/**
 * Pixel icons from HackerNoon's Pixel Icon Library (CC BY 4.0; see /terms for attribution), drawn on
 * its 24-pixel grid in the surrounding text's color.
 */

import type { CSSProperties, ReactNode } from "react";

/** The drawn pixels of an icon within its 24-pixel grid, as left, top, width and height. */
type Crop = readonly [ number, number, number, number ];

/**
 * An icon. A crop trims the grid to the icon's drawn pixels, so that the icon, not its blank rows and
 * columns, is what sits centered beside a label; the icon keeps the scale of the full grid.
 */
function PixelIcon({ children, crop = [ 0, 0, 24, 24 ] }: { readonly children: ReactNode; readonly crop?: Crop }) {
  const [ left, top, width, height ] = crop;
  return (
    <svg
      className="landing-pixel-icon"
      viewBox={`${left} ${top} ${width} ${height}`}
      style={{ "--landing-icon-columns": width, "--landing-icon-rows": height } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export function GitHubIcon() {
  return (
    <PixelIcon>
      <polygon points="23 9 23 15 22 15 22 17 21 17 21 19 20 19 20 20 19 20 19 21 18 21 18 22 16 22 16 23 15 23 15 18 14 18 14 17 15 17 15 16 17 16 17 15 18 15 18 14 19 14 19 9 18 9 18 6 16 6 16 7 15 7 15 8 14 8 14 7 10 7 10 8 9 8 9 7 8 7 8 6 6 6 6 9 5 9 5 14 6 14 6 15 7 15 7 16 9 16 9 18 7 18 7 17 6 17 6 16 4 16 4 17 5 17 5 19 6 19 6 20 9 20 9 23 8 23 8 22 6 22 6 21 5 21 5 20 4 20 4 19 3 19 3 17 2 17 2 15 1 15 1 9 2 9 2 7 3 7 3 5 4 5 4 4 5 4 5 3 7 3 7 2 9 2 9 1 15 1 15 2 17 2 17 3 19 3 19 4 20 4 20 5 21 5 21 7 22 7 22 9 23 9" />
    </PixelIcon>
  );
}

export function DownloadIcon() {
  return (
    <PixelIcon>
      <rect x="2" y="20" width="20" height="3" />
      <polygon points="20 8 20 10 19 10 19 11 18 11 18 12 17 12 17 13 16 13 16 14 15 14 15 15 14 15 14 16 13 16 13 17 11 17 11 16 10 16 10 15 9 15 9 14 8 14 8 13 7 13 7 12 6 12 6 11 5 11 5 10 4 10 4 8 5 8 5 7 7 7 7 8 8 8 8 9 9 9 9 10 10 10 10 1 14 1 14 10 15 10 15 9 16 9 16 8 17 8 17 7 19 7 19 8 20 8" />
    </PixelIcon>
  );
}

export function AppleIcon() {
  return (
    <PixelIcon crop={[ 3, 1, 18, 22 ]}>
      <polygon points="15 1 15 4 14 4 14 5 13 5 13 6 11 6 11 3 12 3 12 2 13 2 13 1 15 1" />
      <polygon points="21 17 21 18 20 18 20 20 19 20 19 21 18 21 18 22 17 22 17 23 15 23 15 22 10 22 10 23 8 23 8 22 7 22 7 21 6 21 6 20 5 20 5 19 4 19 4 17 3 17 3 10 4 10 4 8 5 8 5 7 7 7 7 6 10 6 10 7 14 7 14 6 17 6 17 7 19 7 19 8 20 8 20 9 19 9 19 10 18 10 18 15 19 15 19 16 20 16 20 17 21 17" />
    </PixelIcon>
  );
}

export function AndroidIcon() {
  return (
    <PixelIcon crop={[ 1, 10, 22, 13 ]}>
      <rect x="5" y="10" width="1" height="2" />
      <rect x="18" y="10" width="1" height="2" />
      <path d="m22,20v-2h-1v-1h-1v-1h-1v-1h-1v-3h-1v2h-2v-1h-6v1h-2v-2h-1v3h-1v1h-1v1h-1v1h-1v2h-1v3h22v-3h-1Zm-14-2v2h-2v-2h2Zm8,0h2v2h-2v-2Z" />
    </PixelIcon>
  );
}

export function QuestionIcon() {
  return (
    <PixelIcon>
      <rect x="11" y="17" width="2" height="2" />
      <polygon points="16 7 16 11 15 11 15 12 14 12 14 13 13 13 13 15 11 15 11 12 12 12 12 11 13 11 13 10 14 10 14 8 13 8 13 7 11 7 11 8 10 8 10 9 8 9 8 7 9 7 9 6 10 6 10 5 14 5 14 6 15 6 15 7 16 7" />
      <path d="M22,9V7H21V5H20V4H19V3H17V2H15V1H9V2H7V3H5V4H4V5H3V7H2V9H1v6H2v2H3v2H4v1H5v1H7v1H9v1h6V22h2V21h2V20h1V19h1V17h1V15h1V9Zm-2,6v2H19v1H18v1H17v1H15v1H9V20H7V19H6V18H5V17H4V15H3V9H4V7H5V6H6V5H7V4H9V3h6V4h2V5h1V6h1V7h1V9h1v6Z" />
    </PixelIcon>
  );
}
