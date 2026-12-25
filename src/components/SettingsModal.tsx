import React, { useRef, useState } from 'react';
import {
  Archive,
  FolderSync,
  ImagePlus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useAtlasStore } from '../store/useAtlasStore';
import { FRAME_STYLES, type FrameStyle } from '../types/atlas';
import { exportAtlasZip, importAtlasZip } from '../storage/backupZip';
import {
  getActiveFolderName,
  isLocalFolderSyncSupported,
  loadFromLocalFolder,
  pickAndSyncLocalFolder,
} from '../storage/localFolderSync';
import { foley } from '../audio/foleySynth';

export const SettingsModal: React.FC = () => {
  const open = useAtlasStore((s) => s.settingsOpen);
  const settings = useAtlasStore((s) => s.settings);
  const regions = useAtlasStore((s) => s.regions);
  const photos = useAtlasStore((s) => s.photos);

  const setSettingsOpen = useAtlasStore((s) => s.setSettingsOpen);
  const updateSettings = useAtlasStore((s) => s.updateSettings);
  const openImportModal = useAtlasStore((s) => s.openImportModal);
  const loadDemoData = useAtlasStore((s) => s.loadDemoData);
  const clearAllMemories = useAtlasStore((s) => s.clearAllMemories);
  const replaceFromBackup = useAtlasStore((s) => s.replaceFromBackup);
  const showToast = useAtlasStore((s) => s.showToast);

  const [busy, setBusy] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const zipInputRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const photoCount = Object.keys(photos).length;
  const litChinaCount = Object.values(regions).filter(
    (r) => r.scope === 'china' && (r.status === 'visited' || r.status === 'home')
  ).length;
  const litWorldCount = Object.values(regions).filter(
    (r) => r.scope === 'world' && (r.status === 'visited' || r.status === 'home')
  ).length;

  const handleExportZip = async () => {
    setBusy('export');
    try {
      const res = await exportAtlasZip(regions, photos, settings);
      await updateSettings({ lastBackupAt: Date.now() });
      showToast(`已打包导出 ${res.filename}（含 ${res.photoCount} 张回忆）`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打包导出失败', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const handleImportZip = async (file: File) => {
    setBusy('import');
    try {
      const res = await importAtlasZip(file);
      replaceFromBackup(res.regions, res.photos, res.settings);
      setSettingsOpen(false);
      showToast(`已完整还原归档包（${Object.keys(res.photos).length} 张回忆）`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入归档包失败', 'warn');
    } finally {
      setBusy(null);
    }
  };

  const handleSyncFolder = async () => {
    setBusy('folder');
    try {
      const res = await pickAndSyncLocalFolder(regions, photos, settings);
      await updateSettings({ localFolderName: res.folderName, lastBackupAt: Date.now() });
      showToast(`已将全部图鉴与 ${res.fileCount - 1} 个图像文件同步至本地文件夹「${res.folderName}」`, 'success');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        showToast(err instanceof Error ? err.message : '文件夹同步失败', 'warn');
      }
    } finally {
      setBusy(null);
    }
  };

  const handleLoadFolder = async () => {
    setBusy('load-folder');
    try {
      const res = await loadFromLocalFolder();
      replaceFromBackup(res.regions, res.photos);
      await updateSettings({ localFolderName: res.folderName });
      setSettingsOpen(false);
      showToast(`已从本地文件夹「${res.folderName}」载入图鉴`, 'success');
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        showToast(err instanceof Error ? err.message : '读取本地文件夹失败', 'warn');
      }
    } finally {
      setBusy(null);
    }
  };

  const lastBackupText = settings.lastBackupAt
    ? new Date(settings.lastBackupAt).toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '尚未手动备份';

  return (
    <div
      className="modal-backdrop"
      onClick={() => {
        setConfirmClear(false);
        setSettingsOpen(false);
      }}
    >
      <div
        className="paper-modal settings-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="图鉴设置与照片导入"
      >
        <div className="washi-strip washi-sage-plaid modal-top-tape" aria-hidden="true" />
        <header className="paper-modal-header">
          <div>
            <span className="modal-kicker">ATLAS WORKBENCH · 设置</span>
            <h2>图鉴偏好与本地档案管理</h2>
          </div>
          <button
            type="button"
            className="icon-close-btn"
            onClick={() => setSettingsOpen(false)}
            aria-label="关闭设置"
          >
            <X size={16} />
          </button>
        </header>

        <input
          ref={zipInputRef}
          type="file"
          accept=".zip,.atlas.zip"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleImportZip(f);
            e.target.value = '';
          }}
        />

        <div className="paper-modal-body settings-sections">
          {/* 1. Prominent Photo Import section directly in Settings (explicit user request) */}
          <section className="settings-card highlight-import-card">
            <div className="settings-card-head">
              <div>
                <h3>照片导入与自动识图点亮</h3>
                <p>批量导入旅途照片，本地读取 EXIF 经纬度自动匹配归属国家/中国城市并点亮板块</p>
              </div>
              <button
                type="button"
                className="btn-walnut-primary"
                onClick={() => openImportModal()}
              >
                <ImagePlus size={15} />
                <span>导入照片</span>
              </button>
            </div>
          </section>

          {/* 2. Experience & Aesthetic Preferences */}
          <section className="settings-card">
            <h3 className="settings-group-title">视觉、穿越动效与拟音声效</h3>

            <div className="settings-row">
              <div>
                <div className="settings-row-label">纸张与黄铜拟音声效</div>
                <div className="settings-row-sub">翻页、点亮钟鸣与罗盘穿越风声（纯本地合成）</div>
              </div>
              <button
                type="button"
                className={`toggle-wood-btn ${settings.soundEnabled ? 'on' : ''}`}
                onClick={() => updateSettings({ soundEnabled: !settings.soundEnabled })}
              >
                {settings.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                <span>{settings.soundEnabled ? '已开启' : '已静音'}</span>
              </button>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-row-label">照片入框与书桌推轨节奏</div>
                <div className="settings-row-sub">调节从地图拎起照片飞入相框的过渡速度</div>
              </div>
              <div className="seg-mini-group">
                {(
                  [
                    ['cinematic', '顺滑完整'],
                    ['fast', '轻快'],
                    ['reduced', '无动效'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`seg-mini-btn ${settings.motionMode === id ? 'active' : ''}`}
                    onClick={() => {
                      foley.playBrassClick();
                      updateSettings({ motionMode: id });
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-row-label">默认新照片装裱相框</div>
                <div className="settings-row-sub">新上传的回忆将默认套用此木质或手账相框</div>
              </div>
              <select
                className="paper-select"
                value={settings.defaultFrameStyle}
                onChange={(e) => updateSettings({ defaultFrameStyle: e.target.value as FrameStyle })}
              >
                {FRAME_STYLES.map((fs) => (
                  <option key={fs.id} value={fs.id}>
                    {fs.name}（{fs.subtitle}）
                  </option>
                ))}
              </select>
            </div>

            <div className="settings-row">
              <div>
                <div className="settings-row-label">地图航线弧光与城市标注</div>
                <div className="settings-row-sub">控制 3D 飞线弧、中国虚线足迹与已点亮地名显示</div>
              </div>
              <div className="seg-mini-group">
                <button
                  type="button"
                  className={`seg-mini-btn ${settings.showFlightArcs ? 'active' : ''}`}
                  onClick={() => updateSettings({ showFlightArcs: !settings.showFlightArcs })}
                >
                  航线：{settings.showFlightArcs ? '开' : '关'}
                </button>
                <button
                  type="button"
                  className={`seg-mini-btn ${settings.showLabelsOnMap ? 'active' : ''}`}
                  onClick={() => updateSettings({ showLabelsOnMap: !settings.showLabelsOnMap })}
                >
                  地名：{settings.showLabelsOnMap ? '开' : '关'}
                </button>
              </div>
            </div>
          </section>

          {/* 3. Offline Storage, Hard-Drive Sync & Backup */}
          <section className="settings-card">
            <h3 className="settings-group-title">纯本地离线存储与整库备份</h3>
            <p className="settings-storage-summary">
              当前离线库珍藏 <strong>{litWorldCount}</strong> 个国家/地区、
              <strong>{litChinaCount}</strong> 座中国城市、<strong>{photoCount}</strong> 张高清记忆（均以 WebP 存在本机 IndexedDB，不上传任何服务器）。最近备份：{lastBackupText}。
            </p>

            <div className="settings-action-grid">
              <button
                type="button"
                className="btn-paper-card"
                onClick={handleExportZip}
                disabled={busy !== null}
              >
                <Archive size={16} />
                <div>
                  <strong>{busy === 'export' ? '正在打包…' : '导出 .atlas.zip 完整备份'}</strong>
                  <span>含全部点亮数据与照片，换电脑一键还原</span>
                </div>
              </button>

              <button
                type="button"
                className="btn-paper-card"
                onClick={() => zipInputRef.current?.click()}
                disabled={busy !== null}
              >
                <Upload size={16} />
                <div>
                  <strong>{busy === 'import' ? '正在恢复…' : '从 .atlas.zip 恢复图鉴'}</strong>
                  <span>载入之前导出的离线旅行备份包</span>
                </div>
              </button>

              {isLocalFolderSyncSupported() && (
                <>
                  <button
                    type="button"
                    className="btn-paper-card"
                    onClick={handleSyncFolder}
                    disabled={busy !== null}
                  >
                    <FolderSync size={16} />
                    <div>
                      <strong>
                        {busy === 'folder'
                          ? '正在写入硬盘…'
                          : `同步至本机文件夹${
                              getActiveFolderName() || settings.localFolderName
                                ? `（${getActiveFolderName() || settings.localFolderName}）`
                                : ''
                            }`}
                      </strong>
                      <span>明文保存 JSON 与照片到硬盘，不怕清缓存</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    className="btn-paper-card"
                    onClick={handleLoadFolder}
                    disabled={busy !== null}
                  >
                    <RotateCcw size={16} />
                    <div>
                      <strong>从本机同步文件夹载入</strong>
                      <span>读取硬盘目录内的 atlas-manifest.json</span>
                    </div>
                  </button>
                </>
              )}
            </div>
          </section>

          {/* 4. Built-in Personal Archive & Safe Reset */}
          <section className="settings-card subtle-danger-card">
            <div className="settings-row">
              <div>
                <div className="settings-row-label">恢复内置个人档案 / 清空本机缓存</div>
                <div className="settings-row-sub">可随时重置回已打包内置的真实旅程，或清空记录重新开始</div>
              </div>
              <div className="settings-reset-btns">
                <button
                  type="button"
                  className="btn-paper-ghost small"
                  onClick={async () => {
                    await loadDemoData();
                    setSettingsOpen(false);
                  }}
                >
                  <Sparkles size={13} />
                  <span>恢复内置旅程</span>
                </button>

                {!confirmClear ? (
                  <button
                    type="button"
                    className="btn-paper-ghost small danger"
                    onClick={() => setConfirmClear(true)}
                  >
                    <Trash2 size={13} />
                    <span>清空全部记录</span>
                  </button>
                ) : (
                  <div className="confirm-inline-group">
                    <button
                      type="button"
                      className="btn-danger-solid small"
                      onClick={async () => {
                        await clearAllMemories();
                        setConfirmClear(false);
                        setSettingsOpen(false);
                      }}
                    >
                      确认清空
                    </button>
                    <button
                      type="button"
                      className="btn-paper-ghost small"
                      onClick={() => setConfirmClear(false)}
                    >
                      再想想
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
