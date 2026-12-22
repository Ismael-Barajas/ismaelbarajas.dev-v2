/** The little satellite: drifting across the hero, and zoomed into on the way to /orbit. */
const SatelliteGlyph = ({ className = "" }: { className?: string }) => (
  <svg
    viewBox="0 0 24 12"
    aria-hidden="true"
    shapeRendering="crispEdges"
    className={className}
    fill="currentColor"
  >
    <path d="M0 2h3v8H0zM4 2h3v8H4zM17 2h3v8h-3zM21 2h3v8h-3z" opacity="0.75" />
    <path d="M7 5h10v2H7z" opacity="0.6" />
    <path d="M10 3h4v6h-4z" />
    <path d="M11 1h2v2h-2z" />
  </svg>
);

export default SatelliteGlyph;
