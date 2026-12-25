import type { MemoryPhoto, RegionProperties } from '../types/atlas';
import { formatCoords } from '../engine/geoLoader';
import { dbGetBlob } from '../storage/db';

/**
 * Renders a high-resolution framed commemorative postcard PNG locally on Canvas
 * with crisp UTF-8 Chinese typography and warm wood/cotton-paper craft.
 */
export async function exportMemoryPostcardPng(
  photo: MemoryPhoto,
  meta: RegionProperties
): Promise<void> {
  const blob = await dbGetBlob(photo.fullKey);
  if (!blob) throw new Error('无法读取原图数据');

  const img = await createImageBitmap(blob);
  const W = 1600;
  const H = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // 1. Warm natural oak desk backdrop
  const deskGrad = ctx.createLinearGradient(0, 0, W, H);
  deskGrad.addColorStop(0, '#EFE8DC');
  deskGrad.addColorStop(0.5, '#E7DDD0');
  deskGrad.addColorStop(1, '#DDD0BD');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle wood grain lines
  ctx.strokeStyle = 'rgba(130, 104, 76, 0.055)';
  ctx.lineWidth = 1.4;
  for (let y = 8; y < H; y += 11) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(W * 0.35, y + Math.sin(y) * 3, W * 0.7, y - Math.cos(y) * 3, W, y + 1);
    ctx.stroke();
  }

  // 2. Centered cotton-paper archival postcard sheet
  const cardX = 110;
  const cardY = 84;
  const cardW = W - 220;
  const cardH = H - 168;

  ctx.save();
  ctx.shadowColor = 'rgba(56, 42, 28, 0.22)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#F7F3EA';
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.restore();

  // Outer wooden trim border depending on selected frameStyle
  const frameColor =
    photo.frameStyle === 'oak'
      ? '#BA966F'
      : photo.frameStyle === 'walnut'
      ? '#5C4332'
      : photo.frameStyle === 'film35'
      ? '#2F2924'
      : '#D8CEBD';
  const frameBorder = photo.frameStyle === 'walnut' || photo.frameStyle === 'oak' ? 28 : 10;

  ctx.save();
  ctx.strokeStyle = frameColor;
  ctx.lineWidth = frameBorder;
  ctx.strokeRect(
    cardX + frameBorder / 2,
    cardY + frameBorder / 2,
    cardW - frameBorder,
    cardH - frameBorder
  );
  ctx.restore();

  // 3. Draw photo centered inside wide museum mat keeping original aspect ratio
  const matPadX = 88;
  const matTop = 76;
  const matBottom = 216;
  const availW = cardW - matPadX * 2;
  const availH = cardH - matTop - matBottom;
  const scale = Math.min(availW / img.width, availH / img.height);
  const drawW = Math.round(img.width * scale);
  const drawH = Math.round(img.height * scale);
  const drawX = Math.round(cardX + (cardW - drawW) / 2);
  const drawY = Math.round(cardY + matTop + (availH - drawH) / 2);

  // Inner beveled mat recess shadow
  ctx.save();
  ctx.fillStyle = '#E4DDD0';
  ctx.fillRect(drawX - 6, drawY - 6, drawW + 12, drawH + 12);
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.strokeStyle = 'rgba(72, 56, 40, 0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(drawX, drawY, drawW, drawH);
  ctx.restore();
  img.close();

  // 4. Refined Chinese & coordinate footer typography (zero mojibake)
  const footerY = cardY + cardH - 138;
  ctx.fillStyle = '#382F26';
  ctx.font = '600 34px "Noto Serif SC", "Songti SC", "Microsoft YaHei", serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(photo.caption || meta.shortName, cardX + matPadX, footerY);

  ctx.fillStyle = '#7A6855';
  ctx.font = '400 21px "Noto Sans SC", "Microsoft YaHei", sans-serif';
  const subParts = [
    `${meta.shortName}${meta.enName ? ` · ${meta.enName}` : ''}`,
    photo.takenAt || '',
    formatCoords(meta.center),
  ].filter(Boolean);
  ctx.fillText(subParts.join('   |   '), cardX + matPadX, footerY + 50);

  if (photo.storyBack) {
    ctx.fillStyle = '#6B5C4D';
    ctx.font = '400 18px "KaiTi", "STKaiti", "Noto Serif SC", serif';
    const excerpt =
      photo.storyBack.length > 54 ? photo.storyBack.slice(0, 54) + '…' : photo.storyBack;
    ctx.fillText(excerpt, cardX + matPadX, footerY + 86);
  }

  // 5. Right-side circular sepia postmark stamp
  const sx = cardX + cardW - matPadX - 66;
  const sy = footerY + 46;
  ctx.save();
  ctx.strokeStyle = 'rgba(138, 102, 66, 0.62)';
  ctx.fillStyle = 'rgba(138, 102, 66, 0.72)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(sx, sy, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(sx, sy, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '600 13px Georgia, serif';
  ctx.fillText('ATLAS POST', sx, sy - 18);
  ctx.font = '600 14px Georgia, monospace';
  ctx.fillText((photo.takenAt || '2026').replace(/-/g, '.'), sx, sy + 1);
  ctx.font = '600 15px "Noto Serif SC", "Microsoft YaHei", serif';
  ctx.fillText(meta.shortName.slice(0, 4), sx, sy + 21);
  ctx.restore();

  // Trigger download
  const outBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('导出明信片失败'))), 'image/png');
  });
  const url = URL.createObjectURL(outBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `旅迹明信片-${meta.shortName}-${photo.takenAt || '记忆'}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
