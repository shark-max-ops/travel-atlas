import React, { useEffect, useRef, useState } from 'react';
import { Calendar, CloudSun, Pause, Play, RotateCw, Star, Trash2, Users, Volume2, VolumeX } from 'lucide-react';
import type { MemoryPhoto, RegionProperties } from '../types/atlas';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { VintagePostmark } from './MiniRegionStamp';
import { foley } from '../audio/foleySynth';

interface PhotoFrameProps {
  photo: MemoryPhoto;
  meta: RegionProperties;
  isCover: boolean;
  flipped: boolean;
  onToggleFlip: () => void;
  onUpdate: (patch: Partial<MemoryPhoto>) => void;
  onSetCover: () => void;
  onDelete: () => void;
  compact?: boolean;
  hideImageForMorph?: boolean;
  isHeroTarget?: boolean;
}

/**
 * 45° Mitered Hardwood Corner Joinery Cap with a delicate pair of contrasting Corner Splines (插角榫).
 * Rendered at fixed pixel dimensions per corner so 45° angles & spline thickness never distort
 * regardless of photograph aspect ratio.
 */
const WoodMiterCorners: React.FC<{ species: 'oak' | 'walnut' }> = ({ species }) => {
  // Contrasting hardwood splines: Dark Walnut keys in White Oak, Honey Oak keys in Black Walnut
  const splineColor = species === 'oak' ? '#4C3322' : '#D4B589';
  const splineHighlight = species === 'oak' ? '#6B4B34' : '#E7CFA8';
  const seamColor = species === 'oak' ? 'rgba(66, 44, 26, 0.56)' : 'rgba(20, 12, 6, 0.72)';

  const renderCorner = (pos: 'tl' | 'tr' | 'bl' | 'br') => {
    // Base SVG is drawn for top-left (0,0 outer corner -> 22,22 inner rabbet) and mirrored cleanly
    const transform =
      pos === 'tr'
        ? 'scale(-1, 1)'
        : pos === 'bl'
        ? 'scale(1, -1)'
        : pos === 'br'
        ? 'scale(-1, -1)'
        : undefined;
    return (
      <svg
        key={pos}
        className={`wood-miter-corner corner-${pos}`}
        width="24"
        height="24"
        viewBox="0 0 24 24"
        style={transform ? { transform } : undefined}
        aria-hidden="true"
      >
        {/* Crisp 45° miter saw joint seam */}
        <line x1="0.4" y1="0.4" x2="22" y2="22" stroke={seamColor} strokeWidth="0.95" />
        <line x1="1.3" y1="0.2" x2="22.4" y2="21.3" stroke="rgba(255,244,224,0.16)" strokeWidth="0.6" />

        {/* Pair of ultra-fine contrasting hardwood Corner Splines perpendicular to the 45° miter */}
        {/* Outer key spline */}
        <line
          x1="1.8"
          y1="8.6"
          x2="8.6"
          y2="1.8"
          stroke="rgba(24,14,7,0.34)"
          strokeWidth="2.3"
          strokeLinecap="butt"
        />
        <line
          x1="1.6"
          y1="8.4"
          x2="8.4"
          y2="1.6"
          stroke={splineColor}
          strokeWidth="1.65"
          strokeLinecap="butt"
        />
        <line
          x1="1.7"
          y1="8.0"
          x2="8.0"
          y2="1.7"
          stroke={splineHighlight}
          strokeWidth="0.45"
          opacity="0.65"
        />

        {/* Inner key spline */}
        <line
          x1="4.4"
          y1="13.2"
          x2="13.2"
          y2="4.4"
          stroke="rgba(24,14,7,0.34)"
          strokeWidth="2.3"
          strokeLinecap="butt"
        />
        <line
          x1="4.2"
          y1="13.0"
          x2="13.0"
          y2="4.2"
          stroke={splineColor}
          strokeWidth="1.65"
          strokeLinecap="butt"
        />
        <line
          x1="4.3"
          y1="12.6"
          x2="12.6"
          y2="4.3"
          stroke={splineHighlight}
          strokeWidth="0.45"
          opacity="0.65"
        />
      </svg>
    );
  };

  return (
    <>
      {renderCorner('tl')}
      {renderCorner('tr')}
      {renderCorner('bl')}
      {renderCorner('br')}
    </>
  );
};

/**
 * Museum-grade tactile wooden & analog photo frame:
 * - True 4-piece 45° mitered hardwood rails (White Oak & American Black Walnut) with directional organic grain
 * - Delicate contrasting woodworking Corner Splines (插角榫)
 * - Asymmetric top-left directional rabbet depth shadow, 45° white bevel-cut mat board & gallery window glass
 * - 180° 3D flip revealing the fine-grid diary backside
 */
export const PhotoFrame: React.FC<PhotoFrameProps> = ({
  photo,
  meta,
  isCover,
  flipped,
  onToggleFlip,
  onUpdate,
  onSetCover,
  onDelete,
  compact = false,
  hideImageForMorph = false,
  isHeroTarget = false,
}) => {
  const fullUrl = useBlobUrl(photo.fullKey);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, gx: 62, gy: 32, active: false });
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [videoMuted, setVideoMuted] = useState(true);

  const isVideo = photo.mediaType === 'video' && Boolean(photo.videoUrl);

  useEffect(() => {
    setVideoPlaying(false);
    const v = videoRef.current;
    if (v) {
      v.pause();
      v.currentTime = 0;
    }
    return () => {
      if (v) v.pause();
    };
  }, [photo.id, flipped]);

  const toggleVideoPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().then(() => setVideoPlaying(true)).catch(() => {});
    } else {
      v.pause();
      setVideoPlaying(false);
    }
  };

  const toggleVideoMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setVideoMuted(v.muted);
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (flipped || !frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 6.5,
      ry: (px - 0.5) * 7.5,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 62, gy: 32, active: false });
  };

  const aspectRatio = photo.width > 0 && photo.height > 0 ? photo.width / photo.height : 1.38;
  const clampedAspect = Math.max(0.68, Math.min(1.85, aspectRatio));
  const plaqueDate = (photo.takenAt || '').slice(0, 7).replace('-', '.');
  const isWoodSpecies = photo.frameStyle === 'oak' || photo.frameStyle === 'walnut';

  return (
    <div className={`photo-frame-stage ${compact ? 'is-compact' : ''}`}>
      <div
        ref={frameRef}
        className={`photo-frame-3d-shell ${flipped ? 'is-flipped' : ''}`}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={
          !flipped && tilt.active
            ? {
                transform: `perspective(1200px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
              }
            : undefined
        }
      >
        <div className="photo-frame-flipper">
          {/* FRONT FACE */}
          <div
            className={`photo-frame-face face-front style-${photo.frameStyle}`}
            style={
              photo.frameStyle === 'floating'
                ? {
                    boxShadow: `0 26px 56px -14px ${photo.palette[0]}66, 0 12px 24px rgba(52,38,24,0.18)`,
                  }
                : undefined
            }
            onDoubleClick={() => {
              foley.playPageFlip();
              onToggleFlip();
            }}
          >
            {/* 4 independent 45° mitered hardwood rails + contrasting corner splines */}
            {isWoodSpecies && (
              <div className={`wood-frame-carpentry species-${photo.frameStyle}`} aria-hidden="true">
                <div className="wood-rail rail-top" />
                <div className="wood-rail rail-bottom" />
                <div className="wood-rail rail-left" />
                <div className="wood-rail rail-right" />
                <WoodMiterCorners species={photo.frameStyle as 'oak' | 'walnut'} />
              </div>
            )}

            {/* Washi tape for Polaroid frame */}
            {photo.frameStyle === 'polaroid' && (
              <div className={`washi-strip washi-${photo.washiStyle} polaroid-hero-tape`} />
            )}

            {/* Film sprocket rails for 35mm Film frame */}
            {photo.frameStyle === 'film35' && (
              <div className="film35-rail rail-top" aria-hidden="true">
                <span>KODAK PORTRA 400</span>
                <span>{photo.takenAt?.slice(0, 4) || '2025'} · 24A</span>
              </div>
            )}

            <div className="frame-mat-board">
              {/* 45° beveled white core mat opening */}
              <div className={isWoodSpecies ? 'mat-bevel-cut' : 'mat-plain-cut'}>
                <div
                  className="frame-photo-aperture"
                  data-portal-target={isHeroTarget ? 'hero-photo' : undefined}
                  style={{ aspectRatio: `${clampedAspect}` }}
                >
                  {isVideo && photo.videoUrl ? (
                    <div className="frame-video-wrap" onClick={toggleVideoPlay}>
                      <video
                        ref={videoRef}
                        src={photo.videoUrl}
                        poster={fullUrl || undefined}
                        className="frame-photo-img"
                        style={hideImageForMorph ? { opacity: 0 } : undefined}
                        playsInline
                        loop
                        muted={videoMuted}
                        preload="none"
                        onPlay={() => setVideoPlaying(true)}
                        onPause={() => setVideoPlaying(false)}
                      />
                      {!compact && !hideImageForMorph && (
                        <>
                          {!videoPlaying && (
                            <button
                              type="button"
                              className="video-center-play-btn"
                              onClick={toggleVideoPlay}
                              aria-label="播放动态影像"
                            >
                              <Play size={22} />
                            </button>
                          )}
                          <div className="video-mini-controls" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              className="video-ctrl-btn"
                              onClick={toggleVideoPlay}
                              aria-label={videoPlaying ? '暂停' : '播放'}
                            >
                              {videoPlaying ? <Pause size={12} /> : <Play size={12} />}
                              <span>{videoPlaying ? '暂停' : '动态影像'}</span>
                            </button>
                            <button
                              type="button"
                              className="video-ctrl-btn"
                              onClick={toggleVideoMute}
                              aria-label={videoMuted ? '取消静音' : '静音'}
                            >
                              {videoMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                            </button>
                            {photo.durationSec && (
                              <span className="video-dur-tag">
                                0:{String(Math.round(photo.durationSec)).padStart(2, '0')}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ) : fullUrl ? (
                    <img
                      key={photo.id}
                      src={fullUrl}
                      alt={photo.caption}
                      className="frame-photo-img film-develop-in"
                      style={hideImageForMorph ? { opacity: 0 } : undefined}
                      draggable={false}
                    />
                  ) : (
                    <div className="frame-photo-loading" />
                  )}
                </div>
              </div>

              {/* Real gallery glazing glass spanning across both mat & photograph */}
              {isWoodSpecies && (
                <div
                  className="frame-glazing-glass"
                  style={{
                    backgroundPosition: `${tilt.gx * 0.35}% ${tilt.gy * 0.35}%`,
                    opacity: tilt.active ? 0.92 : 0.72,
                  }}
                  aria-hidden="true"
                />
              )}

              {/* Subtle sheen for non-wood analog prints */}
              {!isWoodSpecies && (
                <div
                  className="frame-glass-glare"
                  style={{
                    background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,252,244,0.2) 0%, rgba(255,252,244,0.05) 30%, transparent 62%)`,
                    opacity: tilt.active ? 1 : 0.35,
                  }}
                />
              )}

              {/* Frame-specific footer caption */}
              {photo.frameStyle === 'polaroid' && (
                <div className="polaroid-hand-footer">
                  <span className="polaroid-hand-caption">{photo.caption || meta.shortName}</span>
                  <span className="polaroid-hand-date">{plaqueDate}</span>
                </div>
              )}

              {photo.frameStyle === 'postcard' && (
                <div className="postcard-front-footer">
                  <div>
                    <div className="postcard-front-title">{photo.caption || meta.shortName}</div>
                    <div className="postcard-front-sub">
                      {meta.shortName} · {photo.takenAt || ''}
                    </div>
                  </div>
                  <VintagePostmark
                    title={meta.shortName}
                    enName={meta.enName}
                    dateStr={photo.takenAt}
                    size={62}
                  />
                </div>
              )}
            </div>

            {photo.frameStyle === 'film35' && (
              <div className="film35-rail rail-bottom" aria-hidden="true">
                <span>ATLAS ARCHIVE FILM</span>
                <span>{meta.enName || meta.shortName}</span>
              </div>
            )}
          </div>

          {/* BACK FACE: Wooden frame backplate + fine-grid handwritten diary card */}
          <div className="photo-frame-face face-back">
            <div className="frame-back-paper">
              <div className="frame-back-header">
                <div className="frame-back-stamp">
                  <span className="frame-back-kicker">MEMORY BACKSIDE · 背面手记</span>
                  <input
                    type="text"
                    className="frame-back-caption-input"
                    value={photo.caption}
                    placeholder="为这张记忆拟一个小标题…"
                    onChange={(e) => onUpdate({ caption: e.target.value })}
                  />
                </div>
                <button
                  type="button"
                  className="btn-paper-icon"
                  onClick={() => {
                    foley.playPageFlip();
                    onToggleFlip();
                  }}
                  title="翻回正面 (F)"
                >
                  <RotateCw size={14} />
                  <span>翻回正面</span>
                </button>
              </div>

              <div className="frame-back-meta-grid">
                <label className="back-meta-field">
                  <Calendar size={13} />
                  <input
                    type="date"
                    value={photo.takenAt || ''}
                    onChange={(e) => onUpdate({ takenAt: e.target.value })}
                  />
                </label>
                <label className="back-meta-field">
                  <CloudSun size={13} />
                  <input
                    type="text"
                    value={photo.weather || ''}
                    placeholder="当时天气与气温"
                    onChange={(e) => onUpdate({ weather: e.target.value })}
                  />
                </label>
                <label className="back-meta-field">
                  <Users size={13} />
                  <input
                    type="text"
                    value={photo.companions || ''}
                    placeholder="同行人"
                    onChange={(e) => onUpdate({ companions: e.target.value })}
                  />
                </label>
              </div>

              <textarea
                className="frame-back-story-textarea"
                value={photo.storyBack}
                placeholder="写下按下快门那一刻的风声、光线、同行人或一段悄悄话……正面留白给风景，背面珍藏你的故事。"
                onChange={(e) => onUpdate({ storyBack: e.target.value })}
              />

              <div className="frame-back-footer">
                <div className="back-exif-line">
                  {photo.exif?.camera ? (
                    <span>
                      {photo.exif.camera}
                      {photo.exif.focal ? ` · ${photo.exif.focal}` : ''}
                    </span>
                  ) : (
                    <span>
                      {meta.shortName} · {photo.width}×{photo.height}
                    </span>
                  )}
                </div>
                <div className="back-footer-actions">
                  <button
                    type="button"
                    className={`btn-paper-mini ${isCover ? 'is-cover' : ''}`}
                    onClick={onSetCover}
                  >
                    <Star size={12} />
                    <span>{isCover ? '已设为封面' : '设为封面'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-paper-mini danger"
                    onClick={onDelete}
                  >
                    <Trash2 size={12} />
                    <span>移除</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Museum brushed-brass plaque & tactile 3D flip-to-backside cue below frame */}
      {!compact && !flipped && (
        <div className="frame-footer-bar">
          {(photo.frameStyle === 'oak' ||
            photo.frameStyle === 'walnut' ||
            photo.frameStyle === 'floating') && (
            <div className="brass-gallery-plaque">
              <span>{meta.enName || meta.shortName}</span>
              {plaqueDate && <span className="plaque-dot">·</span>}
              {plaqueDate && <span>{plaqueDate}</span>}
            </div>
          )}
          <button
            type="button"
            className="frame-flip-cue"
            onClick={() => {
              foley.playPageFlip();
              onToggleFlip();
            }}
            title="翻转相框背面阅读或书写手记 (快捷键 F 或双击相框)"
          >
            <RotateCw size={11} />
            <span>{photo.storyBack ? '翻看背面手记' : '写背面故事'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
