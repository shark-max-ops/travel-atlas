import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Compass, Search, X } from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { STATUS_META } from '../types/atlas';

export const SearchCompass: React.FC = () => {
  const open = useAtlasStore((s) => s.searchOpen);
  const geo = useAtlasStore((s) => s.geo);
  const regions = useAtlasStore((s) => s.regions);
  const setSearchOpen = useAtlasStore((s) => s.setSearchOpen);
  const requestFocusRegion = useAtlasStore((s) => s.requestFocusRegion);
  const enterMemoryRoom = useAtlasStore((s) => s.enterMemoryRoom);

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const matches = useMemo(() => {
    if (!geo) return [];
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show already lit places first as quick fast-travel bookmarks
      const litIds = Object.values(regions)
        .filter((r) => r.status === 'visited' || r.status === 'home')
        .map((r) => r.regionId);
      const litItems = litIds
        .map((id) => geo.allById.get(id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (litItems.length >= 6) return litItems.slice(0, 12);
      return [...litItems, ...geo.allRegions.slice(0, 10 - litItems.length)];
    }

    return geo.allRegions
      .filter(
        (r) =>
          r.shortName.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (r.enName || '').toLowerCase().includes(q) ||
          (r.province || '').toLowerCase().includes(q) ||
          (r.continent || '').toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [geo, query, regions]);

  if (!open) return null;

  const pickItem = (id: string, enterDirectly = false) => {
    setSearchOpen(false);
    if (enterDirectly) {
      enterMemoryRoom(id);
    } else {
      requestFocusRegion(id);
    }
  };

  return (
    <div className="modal-backdrop light" onClick={() => setSearchOpen(false)}>
      <div
        className="search-compass-box"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="瞬移搜索罗盘"
      >
        <div className="search-input-row">
          <Search size={17} className="search-lead-icon" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="输入国家、中国城市或英文名瞬移（例如：大理、京都、Japan、拉萨）…"
            onChange={(e) => {
              setQuery(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setSearchOpen(false);
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCursor((c) => Math.min(matches.length - 1, c + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === 'Enter' && matches[cursor]) {
                e.preventDefault();
                pickItem(matches[cursor].id);
              }
            }}
          />
          <button
            type="button"
            className="icon-close-btn"
            onClick={() => setSearchOpen(false)}
            aria-label="关闭搜索"
          >
            <X size={15} />
          </button>
        </div>

        <div className="search-results-list">
          {matches.length === 0 ? (
            <div className="search-empty">未找到匹配地域，可尝试输入省级简称或英文名</div>
          ) : (
            matches.map((m, i) => {
              const rec = regions[m.id];
              const isLit = rec && (rec.status === 'visited' || rec.status === 'home');
              return (
                <div
                  key={m.id}
                  className={`search-result-item ${i === cursor ? 'is-focused' : ''}`}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => pickItem(m.id)}
                >
                  <div className="search-res-left">
                    <Compass size={14} className={isLit ? 'res-icon lit' : 'res-icon'} />
                    <div>
                      <div className="search-res-title">
                        <strong>{m.shortName}</strong>
                        <span>{m.enName || m.name}</span>
                      </div>
                      <div className="search-res-sub">
                        {m.scope === 'china' ? `中国 · ${m.province}` : `世界 · ${m.continent}`}
                      </div>
                    </div>
                  </div>
                  <div className="search-res-right">
                    {rec && (
                      <span className={`res-status-tag status-${rec.status}`}>
                        {STATUS_META[rec.status].shortLabel}
                      </span>
                    )}
                    {isLit && (
                      <button
                        type="button"
                        className="btn-paper-mini"
                        onClick={(e) => {
                          e.stopPropagation();
                          pickItem(m.id, true);
                        }}
                      >
                        <span>穿越</span>
                        <ArrowRight size={11} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
