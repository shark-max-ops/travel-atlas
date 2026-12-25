import React, { useMemo, useState } from 'react';
import { ArrowRight, BookOpen, Compass, Globe2, MapPin, X } from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { haversineKm } from '../engine/geoLoader';
import { VintagePostmark } from './MiniRegionStamp';
import { foley } from '../audio/foleySynth';

const BOOKCLOTH_PALETTE = [
  { bg: 'linear-gradient(135deg, #7c5840 0%, #5c3e2b 100%)', foil: '#ead2a1', band: 'rgba(234, 210, 161, 0.34)' },
  { bg: 'linear-gradient(135deg, #a2604a 0%, #7d4534 100%)', foil: '#f5dfc0', band: 'rgba(245, 223, 192, 0.32)' },
  { bg: 'linear-gradient(135deg, #627b65 0%, #485e4b 100%)', foil: '#ece1c4', band: 'rgba(236, 225, 196, 0.3)' },
  { bg: 'linear-gradient(135deg, #566d82 0%, #3f5264 100%)', foil: '#ebd9b3', band: 'rgba(235, 217, 179, 0.32)' },
  { bg: 'linear-gradient(135deg, #a57d44 0%, #805f30 100%)', foil: '#fbf0d8', band: 'rgba(251, 240, 216, 0.34)' },
  { bg: 'linear-gradient(135deg, #7c4d52 0%, #5d373b 100%)', foil: '#f0d8be', band: 'rgba(240, 216, 190, 0.3)' },
];

const STAMP_TILTS = [-1.6, 1.2, -0.9, 1.5, -1.3, 0.8];

export const PassportDrawer: React.FC = () => {
  const open = useAtlasStore((s) => s.passportOpen);
  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const setPassportOpen = useAtlasStore((s) => s.setPassportOpen);
  const enterMemoryRoom = useAtlasStore((s) => s.enterMemoryRoom);
  const requestFocusRegion = useAtlasStore((s) => s.requestFocusRegion);
  const [hoveredSpineIdx, setHoveredSpineIdx] = useState<number | null>(null);

  const stats = useMemo(() => {
    if (!geo) return null;
    const allLit = Object.values(regions).filter(
      (r) => r.status === 'visited' || r.status === 'home'
    );
    const chinaLit = allLit.filter((r) => r.scope === 'china');
    const worldExplicitLit = allLit.filter((r) => r.scope === 'world');
    // Count China in world total automatically if any Chinese city is lit
    const worldCount =
      worldExplicitLit.length +
      (chinaLit.length > 0 && !worldExplicitLit.some((r) => r.regionId === 'WORLD:CN') ? 1 : 0);

    const photoCounts: Record<string, number> = {};
    for (const p of Object.values(photos)) {
      photoCounts[p.regionId] = (photoCounts[p.regionId] || 0) + 1;
    }

    const litMetas = allLit
      .map((r) => ({ rec: r, meta: geo.allById.get(r.regionId), photoCount: photoCounts[r.regionId] || 0 }))
      .filter(
        (x): x is { rec: typeof x.rec; meta: NonNullable<typeof x.meta>; photoCount: number } =>
          Boolean(x.meta)
      )
      .sort((a, b) => (a.rec.firstVisitedAt || '').localeCompare(b.rec.firstVisitedAt || ''));

    let totalKm = 0;
    for (let i = 0; i < litMetas.length - 1; i++) {
      totalKm += haversineKm(litMetas[i].meta.center, litMetas[i + 1].meta.center);
    }

    let north = litMetas[0],
      south = litMetas[0],
      east = litMetas[0],
      west = litMetas[0];
    for (const item of litMetas) {
      if (item.meta.center[1] > north.meta.center[1]) north = item;
      if (item.meta.center[1] < south.meta.center[1]) south = item;
      if (item.meta.center[0] > east.meta.center[0]) east = item;
      if (item.meta.center[0] < west.meta.center[0]) west = item;
    }

    return {
      worldCount,
      worldTotal: geo.worldFeatures.length,
      chinaCount: chinaLit.length,
      chinaTotal: geo.chinaCities.length,
      photoCount: Object.keys(photos).length,
      totalKm: Math.round(totalKm),
      litMetas,
      extremes: litMetas.length > 0 ? { north, south, east, west } : null,
    };
  }, [geo, regions, photos]);

  if (!open || !stats) return null;

  return (
    <div className="drawer-backdrop" onClick={() => setPassportOpen(false)}>
      <aside
        className="passport-drawer"
        onClick={(e) => e.stopPropagation()}
        aria-label="旅者护照与邮戳集"
      >
        <div className="passport-leather-edge" aria-hidden="true" />
        <header className="passport-header">
          <div>
            <span className="modal-kicker">TRAVELER&apos;S PASSPORT · 旅者护照</span>
            <h2>个人探索档案与印章簿</h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={() => setPassportOpen(false)}
            aria-label="关闭护照"
          >
            <X size={16} />
          </button>
        </header>

        <div className="passport-body">
          {/* Stat Ledger */}
          <div className="passport-stat-grid">
            <div className="passport-stat-cell">
              <Globe2 size={15} className="stat-icon" />
              <div className="stat-val">
                {stats.worldCount}
                <small> / {stats.worldTotal}</small>
              </div>
              <div className="stat-label">世界国家/地区</div>
            </div>
            <div className="passport-stat-cell">
              <MapPin size={15} className="stat-icon" />
              <div className="stat-val">
                {stats.chinaCount}
                <small> / {stats.chinaTotal}</small>
              </div>
              <div className="stat-label">中国城市足迹</div>
            </div>
            <div className="passport-stat-cell">
              <Compass size={15} className="stat-icon" />
              <div className="stat-val">
                {stats.totalKm.toLocaleString('zh-CN')}
                <small> km</small>
              </div>
              <div className="stat-label">累计跨越里程</div>
            </div>
          </div>

          {/* Geographical Four Extremes (N/S use latitude, E/W use longitude) */}
          {stats.extremes && (
            <section className="passport-section">
              <h3>人生地理四极</h3>
              <div className="extremes-grid">
                {(
                  [
                    { label: '最北抵达', item: stats.extremes.north, axis: 'lat' as const },
                    { label: '最南抵达', item: stats.extremes.south, axis: 'lat' as const },
                    { label: '最东抵达', item: stats.extremes.east, axis: 'lon' as const },
                    { label: '最西抵达', item: stats.extremes.west, axis: 'lon' as const },
                  ]
                ).map(({ label, item, axis }) => {
                  const val = axis === 'lat' ? item.meta.center[1] : item.meta.center[0];
                  const hemi = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : val >= 0 ? 'E' : 'W';
                  return (
                    <button
                      key={label}
                      type="button"
                      className="extreme-pill"
                      onClick={() => {
                        setPassportOpen(false);
                        requestFocusRegion(item.meta.id);
                      }}
                    >
                      <span className="extreme-dir">{label}</span>
                      <strong>{item.meta.shortName}</strong>
                      <span className="extreme-coord">
                        {Math.abs(val).toFixed(1)}°{hemi}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Stripe Press inspired 3D Cloth-Bound Journey Volumes Book Spines */}
          {stats.litMetas.length > 0 && (
            <section className="passport-section">
              <div className="passport-section-head">
                <h3>
                  <BookOpen size={13} className="section-inline-icon" />
                  旅途书架 · JOURNEY VOLUMES
                </h3>
                <span>点击书脊抽出对应记忆展厅</span>
              </div>
              <div
                className="passport-spine-stage"
                onMouseLeave={() => setHoveredSpineIdx(null)}
              >
                <div className="spine-tick-ruler" aria-hidden="true">
                  {stats.litMetas.map(({ meta }, idx) => (
                    <span
                      key={meta.id}
                      className={`spine-ruler-tick ${hoveredSpineIdx === idx ? 'is-active' : ''}`}
                    />
                  ))}
                </div>
                <div className="passport-spine-shelf">
                  {stats.litMetas.map(({ rec, meta, photoCount }, idx) => {
                    const cloth = BOOKCLOTH_PALETTE[idx % BOOKCLOTH_PALETTE.length];
                    const dateTag = (rec.firstVisitedAt || '').slice(0, 7).replace('-', '.') || 'ARCHIVE';
                    return (
                      <button
                        key={meta.id}
                        type="button"
                        className={`journey-book-spine ${hoveredSpineIdx === idx ? 'is-pulled' : ''}`}
                        style={
                          {
                            background: cloth.bg,
                            '--spine-foil': cloth.foil,
                            '--spine-band': cloth.band,
                          } as React.CSSProperties
                        }
                        onMouseEnter={() => setHoveredSpineIdx(idx)}
                        onClick={() => {
                          foley.playPageFlip();
                          setPassportOpen(false);
                          enterMemoryRoom(meta.id);
                        }}
                      >
                        <span className="spine-vol-num">
                          VOL.{String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="spine-title-group">
                          <strong className="spine-name">{meta.shortName}</strong>
                          <span className="spine-sub">
                            {meta.scope === 'china' ? meta.province : meta.enName || meta.continent}
                          </span>
                        </span>
                        <span className="spine-meta-right">
                          <span className="spine-date">{dateTag}</span>
                          <span className="spine-count">{photoCount} 图</span>
                          <ArrowRight size={12} className="spine-arrow" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* Perforated Visa & Postage Stamp Ledger */}
          <section className="passport-section">
            <div className="passport-section-head">
              <h3>签证与邮戳簿（{stats.litMetas.length}）</h3>
              <span>锯齿邮票 · 点击穿越</span>
            </div>

            {stats.litMetas.length === 0 ? (
              <p className="passport-empty">尚未盖下任何地域印章，去地图上点亮你的第一座城市吧。</p>
            ) : (
              <div className="stamp-collection-grid visa-ledger-grid">
                {stats.litMetas.map(({ rec, meta }, idx) => (
                  <button
                    key={meta.id}
                    type="button"
                    className="stamp-book-tile visa-perforated-stamp"
                    style={{ '--stamp-tilt': `${STAMP_TILTS[idx % STAMP_TILTS.length]}deg` } as React.CSSProperties}
                    onClick={() => {
                      foley.playPageFlip();
                      setPassportOpen(false);
                      enterMemoryRoom(meta.id);
                    }}
                  >
                    <div className="visa-stamp-inner">
                      <span className="visa-stamp-serial">
                        NO.{String(idx + 1).padStart(2, '0')} · {meta.scope === 'china' ? 'CN' : 'INTL'}
                      </span>
                      <VintagePostmark
                        title={meta.shortName}
                        enName={meta.enName}
                        dateStr={rec.firstVisitedAt}
                        size={74}
                      />
                      <span className="stamp-tile-name">{meta.shortName}</span>
                      <span className="stamp-tile-sub">
                        {meta.scope === 'china' ? meta.province : meta.continent}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
