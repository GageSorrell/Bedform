/**
 * A pixelated keyboard: an outlined case holding two staggered rows of keys and a space bar. One SVG
 * unit is one pixel of the drawing.
 */

export function PixelKeyboard({ className }: { readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 13 9" aria-hidden="true" shapeRendering="crispEdges">
      <path
        fill="currentColor"
        d="M1 0h11v1H1zM1 8h11v1H1zM0 1h1v7H0zM12 1h1v7h-1zM2 2h1v1H2zM4 2h1v1H4zM6 2h1v1H6zM8 2h1v1H8zM10 2h1v1h-1zM3 4h1v1H3zM5 4h1v1H5zM7 4h1v1H7zM9 4h1v1H9zM2 6h1v1H2zM4 6h5v1H4zM10 6h1v1h-1z"
      />
    </svg>
  );
}
