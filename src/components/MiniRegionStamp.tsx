import React, { useId, useMemo } from 'react';
import * as d3Geo from 'd3-geo';
import type { RegionFeature } from '../engine/geoLoader';

/** Renders a delicate pastel folded paper map clipping using the city/country's real GeoJSON outline */
export const MiniMapClipping: React.FC<{
  feature: RegionFeature | null;
  tintColor?: string;
}> = ({ feature, tintColor = '#7D9B7E' }) => {
  const gridPatternId = useId();
  const pathD = useMemo(() => {
    if (!feature) return '';
    const proj = d3Geo.geoMercator().fitExtent(
      [
        [14, 14],
        [96, 118],
      ],
      feature
    );
    return d3Geo.geoPath(proj)(feature) || '';
  }, [feature]);

  if (!feature || !pathD) return null;

  return (
    <div className="mini-map-clipping" title={`${feature.properties.name} 地理剪影`}>
      <svg viewBox="0 0 110 132" className="mini-map-svg">
        {/* Subtle vintage street/grid lines */}
        <defs>
          <pattern id={gridPatternId} width="12" height="12" patternUnits="userSpaceOnUse">
            <path d="M 12 0 L 0 0 0 12" fill="none" stroke="rgba(138,120,98,0.16)" strokeWidth="0.6" />
          </pattern>
        </defs>
        <rect width="110" height="132" fill="#F2ECE0" />
        <rect width="110" height="132" fill={`url(#${gridPatternId})`} />
        {/* Stylized pastel river/road lines */}
        <path
          d="M -6 34 Q 36 42, 62 24 T 118 52"
          fill="none"
          stroke="rgba(134, 166, 178, 0.42)"
          strokeWidth="4"
        />
        <path
          d="M 18 -4 Q 44 58, 30 96 T 72 136"
          fill="none"
          stroke="rgba(216, 186, 134, 0.36)"
          strokeWidth="2.5"
        />
        {/* Actual territory silhouette */}
        <path
          d={pathD}
          fill={tintColor}
          fillOpacity="0.34"
          stroke="#7A6247"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <circle cx="55" cy="66" r="2.8" fill="#B5925B" stroke="#F6F1E6" strokeWidth="1" />
      </svg>
    </div>
  );
};

/** Circular vintage sepia ink postmark stamp with curved top-arc typography */
export const VintagePostmark: React.FC<{
  title: string;
  enName?: string;
  dateStr?: string;
  size?: number;
}> = ({ title, enName, dateStr, size = 82 }) => {
  const arcId = useId();
  const shortDate = (dateStr || new Date().toISOString().slice(0, 10)).replace(/-/g, '.');
  const rawTop = (enName || title).toUpperCase().trim();
  const topLabel = rawTop.length > 15 ? `${rawTop.slice(0, 14)}·` : rawTop;
  const topFontSize = topLabel.length > 11 ? 5.6 : topLabel.length > 8 ? 6.2 : 6.9;
  const topTracking = topLabel.length > 11 ? '0.65' : '1.0';

  const bottomLabel = title.split('/')[0].trim().slice(0, 4);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 110 110"
      className="vintage-postmark"
      aria-hidden="true"
    >
      <defs>
        {/* Top semicircular arc inside the inner dashed stamp ring (center 46,52, r=21.5) */}
        <path id={arcId} d="M 24.5 52 A 21.5 21.5 0 0 1 67.5 52" fill="none" />
      </defs>
      {/* Cancel waves extending right */}
      <g stroke="currentColor" strokeWidth="1.1" fill="none" opacity="0.58">
        <path d="M 74 39 Q 84 35, 92 39 T 108 39" />
        <path d="M 76 47 Q 86 43, 94 47 T 109 47" />
        <path d="M 76 55 Q 86 51, 94 55 T 109 55" />
        <path d="M 74 63 Q 84 59, 92 63 T 108 63" />
      </g>
      {/* Outer & inner stamp rings */}
      <circle cx="46" cy="52" r="34" fill="none" stroke="currentColor" strokeWidth="1.8" opacity="0.72" />
      <circle
        cx="46"
        cy="52"
        r="29"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.9"
        strokeDasharray="3 2"
        opacity="0.6"
      />
      {/* Date bar */}
      <line x1="19" y1="45" x2="73" y2="45" stroke="currentColor" strokeWidth="0.85" opacity="0.6" />
      <line x1="19" y1="59" x2="73" y2="59" stroke="currentColor" strokeWidth="0.85" opacity="0.6" />
      {/* Curved top-arc text prevents clipping on long names like UNITED KINGDOM or SHANGRI-LA */}
      <text
        fontSize={topFontSize}
        letterSpacing={topTracking}
        fill="currentColor"
        opacity="0.8"
        fontFamily="Georgia, serif"
      >
        <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle">
          {topLabel}
        </textPath>
      </text>
      <text
        x="46"
        y="55"
        textAnchor="middle"
        fontSize="8.3"
        fontWeight="600"
        letterSpacing="0.8"
        fill="currentColor"
        opacity="0.86"
        fontFamily="Georgia, monospace"
      >
        {shortDate}
      </text>
      <text
        x="46"
        y="71"
        textAnchor="middle"
        fontSize={bottomLabel.length >= 4 ? '8.5' : '10'}
        fontWeight="600"
        fill="currentColor"
        opacity="0.82"
        fontFamily='"Noto Serif SC", "Songti SC", "Microsoft YaHei", serif'
      >
        {bottomLabel}
      </text>
    </svg>
  );
};
