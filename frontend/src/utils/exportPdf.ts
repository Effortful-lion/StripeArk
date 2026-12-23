import type { TripPlan } from '@/types/protocol';
import { renderTripPlanCanvas } from './exportPng';

/**
 * 行程 PDF 导出（零依赖手写 PDF 文件）：
 * 把 exportPng 的同一份 1080 宽长图按 A4（595.28×841.89 pt）分页切片，每页嵌入 JPEG 图片（DCTDecode）。
 */

const PAGE_W = 595.28;
const PAGE_H = 841.89;

function asciiBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function dataUrlBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export function buildTripPlanPdfBytes(plan: TripPlan): Uint8Array {
  const full = renderTripPlanCanvas(plan);
  const imgW = full.width;
  const totalH = full.height;
  const sliceH = Math.round((imgW * PAGE_H) / PAGE_W); // 每张 A4 对应的像素高度（约 1528）

  const pages: { jpeg: Uint8Array; w: number; h: number; hpt: number }[] = [];
  for (let y = 0; y < totalH; y += sliceH) {
    const sh = Math.min(sliceH, totalH - y);
    const slice = document.createElement('canvas');
    slice.width = imgW;
    slice.height = sh;
    const g = slice.getContext('2d');
    if (!g) throw new Error('当前浏览器不支持 Canvas 导出');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, imgW, sh);
    g.drawImage(full, 0, y, imgW, sh, 0, 0, imgW, sh);
    const jpeg = dataUrlBytes(slice.toDataURL('image/jpeg', 0.9));
    pages.push({ jpeg, w: imgW, h: sh, hpt: sh * (PAGE_W / imgW) });
  }
  if (pages.length === 0) throw new Error('行程为空，无法导出 PDF');

  const nPages = pages.length;
  const totalObjects = 2 + nPages * 3;
  const chunks: Uint8Array[] = [];
  let pos = 0;
  const add = (part: Uint8Array | string) => {
    const b = typeof part === 'string' ? asciiBytes(part) : part;
    chunks.push(b);
    pos += b.length;
  };

  const offsets: number[] = new Array(totalObjects + 1).fill(0);

  add('%PDF-1.4\n');
  add(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  // 1 Catalog
  offsets[1] = pos;
  add('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2 Pages
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  offsets[2] = pos;
  add(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${nPages} >>\nendobj\n`);

  for (let i = 0; i < nPages; i += 1) {
    const p = pages[i];
    const pageId = 3 + i * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;

    offsets[pageId] = pos;
    add(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    const y = PAGE_H - p.hpt;
    const content = `q\n${PAGE_W} 0 0 ${p.hpt.toFixed(2)} 0 ${y.toFixed(2)} cm\n/Im0 Do\nQ\n`;
    offsets[contentId] = pos;
    add(`${contentId} 0 obj\n<< /Length ${content.length} >>\nstream\n`);
    add(content);
    add('endstream\nendobj\n');

    offsets[imageId] = pos;
    add(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`
    );
    add(p.jpeg);
    add('\nendstream\nendobj\n');
  }

  const xrefPos = pos;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= totalObjects; id += 1) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  xref += `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  add(xref);

  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export function exportTripPlanPdf(plan: TripPlan): void {
  const bytes = buildTripPlanPdfBytes(plan);
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `行迹-${plan.city}-${plan.travel_days}天行程.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
