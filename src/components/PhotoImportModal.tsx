import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ImagePlus, MapPin, Sparkles, Upload, X } from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { readPhotoExif } from '../storage/db';
import { findRegionByGps } from '../engine/geoLoader';
import type { ExifImportItem } from '../types/atlas';
import { foley } from '../audio/foleySynth';

export const PhotoImportModal: React.FC = () => {
  const open = useAtlasStore((s) => s.importModalOpen);
  const pendingFiles = useAtlasStore((s) => s.pendingImportFiles);
  const geo = useAtlasStore((s) => s.geo);
  const closeImportModal = useAtlasStore((s) => s.closeImportModal);
  const addPhotoToRegion = useAtlasStore((s) => s.addPhotoToRegion);
  const requestFocusRegion = useAtlasStore((s) => s.requestFocusRegion);
  const showToast = useAtlasStore((s) => s.showToast);

  const [items, setItems] = useState<ExifImportItem[]>([]);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [batchTargetId, setBatchTargetId] = useState('CN:532900');
  const [regionFilter, setRegionFilter] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const regionOptions = useMemo(() => {
    if (!geo) return [];
    const q = regionFilter.trim().toLowerCase();
    const list = geo.allRegions.filter((r) => {
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.shortName.toLowerCase().includes(q) ||
        (r.enName || '').toLowerCase().includes(q) ||
        (r.province || '').toLowerCase().includes(q)
      );
    });
    return list.slice(0, 120);
  }, [geo, regionFilter]);

  // Clean up object URLs on close
  useEffect(() => {
    if (!open) {
      setItems((prev) => {
        prev.forEach((it) => URL.revokeObjectURL(it.previewUrl));
        return [];
      });
      setRegionFilter('');
    }
  }, [open]);

  const parseAndAppendFiles = async (fileList: File[]) => {
    if (!geo) return;
    const imgs = fileList.filter((f) => f.type.startsWith('image/'));
    if (imgs.length === 0) return;
    setParsing(true);
    try {
      const parsed: ExifImportItem[] = [];
      for (const file of imgs) {
        const previewUrl = URL.createObjectURL(file);
        const exifData = await readPhotoExif(file);
        let matchedId: string | null = null;
        let matchedLabel: string | null = null;

        if (exifData.gps) {
          const hit = findRegionByGps(geo, exifData.gps.lat, exifData.gps.lng);
          if (hit) {
            matchedId = hit.id;
            matchedLabel =
              hit.scope === 'china' ? `${hit.province} · ${hit.shortName}` : hit.name;
          }
        }
        parsed.push({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file,
          previewUrl,
          takenAt: exifData.takenAt,
          gps: exifData.gps,
          exif: exifData.exif,
          matchedRegionId: matchedId,
          matchedRegionLabel: matchedLabel,
          selectedRegionId: matchedId || batchTargetId,
          selected: true,
        });
      }
      setItems((prev) => [...prev, ...parsed]);
    } finally {
      setParsing(false);
    }
  };

  useEffect(() => {
    if (open && pendingFiles.length > 0) {
      parseAndAppendFiles(pendingFiles);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingFiles]);

  if (!open || !geo) return null;

  const selectedItems = items.filter((it) => it.selected && it.selectedRegionId);

  const handleApplyBatchTarget = () => {
    setItems((prev) =>
      prev.map((it) => (it.matchedRegionId ? it : { ...it, selectedRegionId: batchTargetId }))
    );
    foley.playBrassClick();
  };

  const handleConfirmImport = async () => {
    if (selectedItems.length === 0) return;
    setImporting(true);
    try {
      const touchedRegions = new Set<string>();
      for (const it of selectedItems) {
        await addPhotoToRegion(it.selectedRegionId, it.file);
        touchedRegions.add(it.selectedRegionId);
      }
      foley.playIlluminate();
      const firstId = selectedItems[0].selectedRegionId;
      closeImportModal();
      requestFocusRegion(firstId);
      showToast(
        `已成功导入 ${selectedItems.length} 张回忆照片，并自动点亮 ${touchedRegions.size} 处足迹`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入照片时遇到问题', 'warn');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={closeImportModal}>
      <div
        className="paper-modal import-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="照片导入与 EXIF 地理识别"
      >
        <div className="washi-strip washi-cream-dot modal-top-tape" aria-hidden="true" />
        <header className="paper-modal-header">
          <div>
            <span className="modal-kicker">PHOTO ARCHIVE IMPORTER</span>
            <h2>照片导入与智能识图点亮</h2>
          </div>
          <button type="button" className="icon-close-btn" onClick={closeImportModal} aria-label="关闭">
            <X size={16} />
          </button>
        </header>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) parseAndAppendFiles(Array.from(e.target.files));
            e.target.value = '';
          }}
        />

        <div className="paper-modal-body">
          {/* Dropzone & select button */}
          <div
            className="import-dropzone"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (e.dataTransfer.files?.length) {
                parseAndAppendFiles(Array.from(e.dataTransfer.files));
              }
            }}
          >
            <Upload size={22} />
            <div>
              <strong>点击选择本地照片，或直接拖拽多张照片到此处</strong>
              <p>全程在本地浏览器处理，自动读取照片 EXIF GPS 坐标与拍摄时间并匹配对应国家或中国城市</p>
            </div>
          </div>

          {/* Default fallback destination for photos without GPS */}
          <div className="import-batch-bar">
            <div className="import-batch-left">
              <MapPin size={14} />
              <span>无 GPS 照片默认归属：</span>
              <input
                type="text"
                className="paper-input compact"
                placeholder="筛选城市或国家…"
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
              />
              <select
                className="paper-select"
                value={batchTargetId}
                onChange={(e) => setBatchTargetId(e.target.value)}
              >
                {regionOptions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.scope === 'china' ? `中国 · ${r.province} · ${r.shortName}` : `世界 · ${r.name}`}
                  </option>
                ))}
              </select>
            </div>
            {items.length > 0 && (
              <button type="button" className="btn-paper-ghost small" onClick={handleApplyBatchTarget}>
                应用至无定位照片
              </button>
            )}
          </div>

          {parsing && <div className="import-status-note">正在本地解析照片 EXIF 经纬度与拍摄信息…</div>}

          {items.length > 0 && (
            <div className="import-preview-list">
              {items.map((it) => {
                const chosen = geo.allById.get(it.selectedRegionId);
                return (
                  <div key={it.id} className={`import-item-row ${it.selected ? '' : 'is-muted'}`}>
                    <button
                      type="button"
                      className={`import-check-btn ${it.selected ? 'checked' : ''}`}
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === it.id ? { ...x, selected: !x.selected } : x))
                        )
                      }
                    >
                      {it.selected && <Check size={12} />}
                    </button>
                    <img src={it.previewUrl} alt={it.file.name} className="import-item-thumb" />
                    <div className="import-item-info">
                      <div className="import-item-name">{it.file.name}</div>
                      <div className="import-item-meta">
                        {it.matchedRegionLabel ? (
                          <span className="exif-badge matched">
                            <Sparkles size={11} /> GPS 自动识别：{it.matchedRegionLabel}
                          </span>
                        ) : (
                          <span className="exif-badge manual">未检测到 GPS · 可手动归档</span>
                        )}
                        {it.takenAt && <span className="exif-date">{it.takenAt}</span>}
                      </div>
                    </div>
                    <select
                      className="paper-select item-region-select"
                      value={it.selectedRegionId}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === it.id ? { ...x, selectedRegionId: e.target.value } : x
                          )
                        )
                      }
                    >
                      {chosen && !regionOptions.some((o) => o.id === chosen.id) && (
                        <option value={chosen.id}>
                          {chosen.scope === 'china'
                            ? `${chosen.province} · ${chosen.shortName}`
                            : chosen.name}
                        </option>
                      )}
                      {regionOptions.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.scope === 'china' ? `${r.province} · ${r.shortName}` : r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <footer className="paper-modal-footer">
          <span className="modal-footer-hint">
            {items.length > 0
              ? `已选 ${selectedItems.length} / ${items.length} 张照片，导入后自动点亮对应地区`
              : '支持 JPG / PNG / WebP / HEIC（取决于浏览器支持）'}
          </span>
          <div className="modal-footer-btns">
            <button type="button" className="btn-paper-ghost" onClick={closeImportModal}>
              取消
            </button>
            <button
              type="button"
              className="btn-walnut-primary"
              disabled={selectedItems.length === 0 || importing}
              onClick={handleConfirmImport}
            >
              <ImagePlus size={15} />
              <span>{importing ? '正在装裱归档…' : `确认导入 (${selectedItems.length})`}</span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
};
