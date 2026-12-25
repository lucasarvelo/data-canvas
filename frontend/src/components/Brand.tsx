interface BrandProps {
  compact?: boolean;
}

/** Faceted prism mark from the shared Solution Demos design system. */
export function PrismMark({ size = 36 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      aria-hidden="true"
      focusable="false"
      className="prism-mark"
    >
      <polygon points="10,3 14,12 2,13" fill="#6A1B9A" />
      <polygon points="10,3 26,3 22,12 14,12" fill="#8429D1" />
      <polygon points="26,3 34,13 22,12" fill="#FAF9F5" />
      <polygon points="14,12 18,20 18,34 2,13" fill="#6A1B9A" />
      <polygon points="22,12 34,13 18,34 18,20" fill="#8429D1" />
      <polygon points="14,12 22,12 18,20" fill="#F5C400" />
    </svg>
  );
}

export function Brand({ compact = false }: BrandProps) {
  return (
    <span className={`brand ${compact ? 'brand-compact' : ''}`}>
      <PrismMark size={36} />
      {!compact && (
        <span className="brand-text">
          <span className="brand-name">Data Canvas</span>
          <span className="brand-sub">Ready-to-use datasets · Lucas Arvelo</span>
        </span>
      )}
    </span>
  );
}
