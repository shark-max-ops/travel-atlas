import React, { useEffect, useMemo } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { foley } from '../audio/foleySynth';

const ReplayMiniPolaroid: React.FC<{
  regionName: string;
  enName?: string;
  dateStr?: string;
  stopNumber?: number;
  thumbKey?: string;
  onEnter: () => void;
}> = ({ regionName, enName, dateStr, stopNumber = 1, thumbKey, onEnter }) => {
  const url = useBlobUrl(thumbKey);
  const formattedDate = (dateStr?.slice(0, 7) || 'ARCHIVE').replace('-', ' · ');
  return (
    <button type="button" className="replay-polaroid-pop replay-luggage-tag" onClick={onEnter}>
      <div className="washi-strip washi-sage-plaid replay-pop-tape" aria-hidden="true" />
      <span className="luggage-tag-eyelet" aria-hidden="true" />
      {url && <img src={url} alt={regionName} className="replay-pop-img" />}
      <span className="luggage-tag-perforation" aria-hidden="true" />
      <div className="replay-pop-meta">
        <span className="luggage-tag-kicker">
          STOP {String(stopNumber).padStart(2, '0')} · {formattedDate}
        </span>
        <strong>{regionName}</strong>
        <span className="luggage-tag-sub">
          {enName ? `${enName.toUpperCase().slice(0, 14)} · ` : ''}点此步入展厅
          <ArrowRight size={11} />
        </span>
      </div>
    </button>
  );
};

export const TimelineReplay: React.FC = () => {
  const geo = useAtlasStore((s) => s.geo);
  const scope = useAtlasStore((s) => s.scope);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);
  const replayActive = useAtlasStore((s) => s.replayActive);
  const replayYearLimit = useAtlasStore((s) => s.replayYearLimit);
  const replayStepRegionId = useAtlasStore((s) => s.replayStepRegionId);
  const setReplayState = useAtlasStore((s) => s.setReplayState);
  const enterMemoryRoom = useAtlasStore((s) => s.enterMemoryRoom);
  const showToast = useAtlasStore((s) => s.showToast);

  const stops = useMemo(() => {
    return Object.values(regions)
      .filter((r) => (scope === 'china' ? r.scope === 'china' : true) && (r.status === 'visited' || r.status === 'home'))
      .sort((a, b) => (a.firstVisitedAt || '2024-01-01').localeCompare(b.firstVisitedAt || '2024-01-01'));
  }, [regions, scope]);

  const { minYear, maxYear } = useMemo(() => {
    const curYear = new Date().getFullYear();
    const years = stops
      .map((s) => Number((s.firstVisitedAt || '').slice(0, 4)))
      .filter((y) => y >= 1990 && y <= curYear + 1);
    const earliest = years.length ? Math.min(...years) : curYear;
    const min = Math.min(earliest - 1, curYear - 1);
    const max = Math.max(curYear, years.length ? Math.max(...years) : curYear);
    return { minYear: min, maxYear: max };
  }, [stops]);

  // Automated Journey Replay stepping through chronological stops
  useEffect(() => {
    if (!replayActive) return;
    if (stops.length === 0) {
      setReplayState({ replayActive: false, replayYearLimit: null, replayStepRegionId: null });
      return;
    }

    let idx = 0;
    const triggerStop = () => {
      const stop = stops[idx];
      if (!stop) {
        setReplayState({ replayActive: false, replayYearLimit: null, replayStepRegionId: null });
        showToast('时光漫游回放完毕', 'warm');
        return;
      }
      const yr = Number((stop.firstVisitedAt || String(maxYear)).slice(0, 4)) || maxYear;
      foley.playBrassClick();
      setReplayState({
        replayYearLimit: yr,
        replayStepRegionId: stop.regionId,
      });
      idx++;
    };

    triggerStop();
    const timer = window.setInterval(triggerStop, 1850);
    return () => window.clearInterval(timer);
  }, [replayActive, stops, maxYear, setReplayState, showToast]);

  const togglePlay = () => {
    if (replayActive) {
      setReplayState({ replayActive: false, replayYearLimit: null, replayStepRegionId: null });
      return;
    }
    if (stops.length === 0) {
      showToast('先点亮几个地方，就能播放属于你的时光漫游电影', 'warm');
      return;
    }
    foley.playBrassClick();
    setReplayState({ replayActive: true });
  };

  const activeStepMeta = replayStepRegionId && geo ? geo.allById.get(replayStepRegionId) : null;
  const activeStepRec = replayStepRegionId ? regions[replayStepRegionId] : undefined;
  const activeStepPhoto = activeStepRec?.coverPhotoId ? photos[activeStepRec.coverPhotoId] : undefined;
  const activeStepNum = replayStepRegionId
    ? Math.max(1, stops.findIndex((s) => s.regionId === replayStepRegionId) + 1)
    : 1;

  const yearSpan = Math.max(1, maxYear - minYear);
  const currentSliderYear = replayYearLimit ?? maxYear;
  const tickYears: number[] = [];
  const step = yearSpan <= 8 ? 1 : 2;
  for (let y = minYear; y <= maxYear; y += step) tickYears.push(y);
  if (tickYears[tickYears.length - 1] !== maxYear) tickYears.push(maxYear);

  return (
    <div className="timeline-dock-wrap">
      {replayActive && activeStepMeta && (
        <ReplayMiniPolaroid
          regionName={activeStepMeta.shortName}
          enName={activeStepMeta.enName}
          dateStr={activeStepRec?.firstVisitedAt}
          stopNumber={activeStepNum}
          thumbKey={activeStepPhoto?.thumbKey}
          onEnter={() => {
            setReplayState({ replayActive: false, replayYearLimit: null, replayStepRegionId: null });
            enterMemoryRoom(activeStepMeta.id);
          }}
        />
      )}

      <div className="wooden-timeline-bar" aria-label="足迹时光轴">
        <button
          type="button"
          className={`timeline-play-btn ${replayActive ? 'playing' : ''}`}
          onClick={togglePlay}
          title={replayActive ? '停止时光漫游' : '按年份自动回放足迹之旅'}
          aria-label={replayActive ? '停止回放' : '播放时光漫游'}
        >
          {replayActive ? <Pause size={13} /> : <Play size={13} />}
        </button>

        <div className="timeline-slider-track">
          <input
            type="range"
            min={minYear}
            max={maxYear}
            step={1}
            value={currentSliderYear}
            className="brass-timeline-range"
            onChange={(e) => {
              const v = Number(e.target.value);
              setReplayState({
                replayActive: false,
                replayYearLimit: v >= maxYear ? null : v,
                replayStepRegionId: null,
              });
            }}
            aria-label="筛选截至年份"
          />
          <div className="timeline-year-ticks">
            {tickYears.map((y) => (
              <span key={y} className={y === currentSliderYear ? 'active' : ''}>
                {y}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
