import { RLAND_LOGO } from '../constants/logo';
import type { ReceiptData } from '../types/ledger';
import { inr2 } from './ledger';

const RECEIPT_FONT = 'Manrope, "Noto Sans Devanagari", "Segoe UI", Arial, sans-serif';

export const UDHAAR_REMINDER_HI =
  'आपसे अनुरोध है कि कृपया बकाया राशि का भुगतान जल्द से जल्द करने की कृपा करें। आपके सहयोग के लिए धन्यवाद।';

export const PAYMENT_THANKYOU_HI =
  'आपका भुगतान सफलतापूर्वक प्राप्त हो गया है। समय पर भुगतान और आपके सहयोग के लिए हार्दिक धन्यवाद।';

export function receiptNoticeText(give: boolean): string {
  return give ? UDHAAR_REMINDER_HI : PAYMENT_THANKYOU_HI;
}

async function loadLogoImage(): Promise<HTMLImageElement | null> {
  try {
    await document.fonts.ready;
  } catch {
    // ignore font readiness failure
  }

  return new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = RLAND_LOGO;
  });
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  fontWeight: number,
  maxLines = 4,
): string[] {
  ctx.font = `${fontWeight} ${fontSize}px ${RECEIPT_FONT}`;
  const words = String(text).split(/\s+/).filter(Boolean);
  if (!words.length) return ['—'];
  const out: string[] = [];
  let line = '';
  for (const wd of words) {
    const test = line ? `${line} ${wd}` : wd;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = wd;
      if (out.length >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out.slice(0, maxLines);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const bin = atob(dataUrl.split(',')[1]);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          resolve(new Blob([bytes], { type: 'image/png' }));
        } catch (err) {
          reject(err);
        }
      }, 'image/png');
    } else {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const bin = atob(dataUrl.split(',')[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        resolve(new Blob([bytes], { type: 'image/png' }));
      } catch (err) {
        reject(err);
      }
    }
  });
}

/**
 * Draws the official white, navy-blue and gold R.LAND receipt layout onto a canvas.
 * Shared across PNG generation (tight fitted height) and A4 PDF generation.
 */
function renderReceiptLayout(
  ctx: CanvasRenderingContext2D,
  R: ReceiptData,
  logoImg: HTMLImageElement | null,
  opts: {
    canvasW: number;
    cardX: number;
    cardY: number;
    cardW: number;
    cardH: number;
    partyLines: string[];
    contactLines: string[];
    detailRows: { label: string; lines: string[]; accent?: string; rowH: number }[];
    noticeLines: string[];
    noticeBoxH: number;
  },
) {
  const { cardX, cardY, cardW, cardH, partyLines, contactLines, detailRows, noticeLines, noticeBoxH } =
    opts;
  const innerL = cardX + 46;
  const innerR = cardX + cardW - 46;
  const contentW = innerR - innerL;

  const drawText = (
    s: string,
    px: number,
    py: number,
    sz: number,
    w: number,
    col: string,
    al: CanvasTextAlign = 'left',
  ) => {
    ctx.font = `${w} ${sz}px ${RECEIPT_FONT}`;
    ctx.fillStyle = col;
    ctx.textAlign = al;
    ctx.fillText(s, px, py);
  };

  ctx.save();
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#D5DEE8';
  ctx.stroke();
  ctx.clip();

  // 1. Navy Blue & Gold Header with R.LAND Logo
  let y = cardY;
  const headerH = 166;
  const goldBarH = 7;
  ctx.fillStyle = '#10243A';
  ctx.fillRect(cardX, y, cardW, headerH);
  ctx.fillStyle = '#F2B705';
  ctx.fillRect(cardX, y + headerH, cardW, goldBarH);

  let brandX = innerL;
  if (logoImg) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(logoImg, innerL, y + 23, 120, 120);
    brandX = innerL + 144;
  }
  drawText('R.LAND', brandX, y + 84, 48, 800, '#FFFFFF');
  drawText('Udhaar & Loan Ledger', brandX, y + 124, 22, 600, '#F2C230');
  drawText('OFFICIAL RECEIPT', innerR, y + 90, 28, 800, '#FFFFFF', 'right');
  drawText(
    R.give ? 'UDHAAR GIVEN' : 'PAYMENT RECEIVED',
    innerR,
    y + 124,
    18,
    700,
    R.give ? '#F2C230' : '#7CE0B2',
    'right',
  );
  y += headerH + goldBarH;

  // 2. Party / Business Name first, Person / Contact Name directly below
  y += 36;
  drawText(R.contactPerson ? 'PARTY / BUSINESS' : 'PARTY NAME', innerL, y, 18, 700, '#5B6B7D');
  drawText('MOBILE', innerR, y, 18, 700, '#5B6B7D', 'right');
  y += 38;

  partyLines.forEach((line, idx) => {
    drawText(line, innerL, y + idx * 40, 34, 800, '#10243A');
  });
  drawText(R.mobile, innerR, y, 25, 700, '#24415D', 'right');
  y += (partyLines.length - 1) * 40;

  if (contactLines.length > 0) {
    y += 34;
    contactLines.forEach((line, idx) => {
      drawText(
        idx === 0 ? `Contact Person: ${line}` : line,
        innerL,
        y + idx * 32,
        24,
        600,
        '#425468',
      );
    });
    y += (contactLines.length - 1) * 32;
  }
  y += 28;

  const drawDivider = () => {
    ctx.strokeStyle = '#E1E6EC';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerL, y);
    ctx.lineTo(innerR, y);
    ctx.stroke();
  };

  // 3. Transaction Details (Reference No, Transaction Type, Date, Payment Mode, Note)
  for (const row of detailRows) {
    drawDivider();
    drawText(row.label, innerL, y + 48, 22, 600, '#5B6B7D');
    row.lines.forEach((line, idx) => {
      drawText(line, innerR, y + 48 + idx * 34, 25, 700, row.accent || '#10243A', 'right');
    });
    y += row.rowH;
  }

  // 4. Amount Highlight Band
  drawDivider();
  const amtY = y + 22;
  const amtH = 112;
  drawRoundedRect(ctx, innerL, amtY, contentW, amtH, 14);
  ctx.fillStyle = R.give ? '#F4F6F9' : '#E7F6EF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = R.give ? '#D8E0E9' : '#B7E2CE';
  ctx.stroke();

  drawText('Transaction Amount', innerL + 28, amtY + 48, 21, 600, '#5B6B7D');
  drawText(
    R.give ? 'Udhaar Given' : 'Payment Received',
    innerL + 28,
    amtY + 80,
    19,
    700,
    R.give ? '#9A6414' : '#1E7F5C',
  );
  drawText(
    inr2(R.amount),
    innerR - 28,
    amtY + 73,
    48,
    800,
    R.give ? '#10243A' : '#156A4C',
    'right',
  );
  y = amtY + amtH + 22;

  // 5. Separate Highlighted Current Outstanding Balance Section
  const balH = 132;
  drawRoundedRect(ctx, innerL, y, contentW, balH, 16);
  ctx.fillStyle = R.now > 0 ? '#FDF8E8' : '#E8F6EF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = R.now > 0 ? '#E8CF82' : '#B4E0CA';
  ctx.stroke();

  drawText('Current Outstanding Balance', innerL + 28, y + 46, 22, 700, '#10243A');
  drawText(
    `वर्तमान बकाया राशि · After txn: ${inr2(R.after)}`,
    innerL + 28,
    y + 84,
    19,
    600,
    '#5B6B7D',
  );
  drawText(
    inr2(R.now),
    innerR - 28,
    y + 78,
    44,
    800,
    R.now > 0 ? '#9A6414' : '#156A4C',
    'right',
  );
  y += balH + 22;

  // 6. Polite Hindi Reminder (Udhaar Given) or Thank-You Confirmation (Payment Received)
  drawRoundedRect(ctx, innerL, y, contentW, noticeBoxH, 14);
  ctx.fillStyle = R.give ? '#F8FAFC' : '#F1FAF5';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = R.give ? '#DDE5EE' : '#CBEAD9';
  ctx.stroke();

  noticeLines.forEach((line, idx) => {
    drawText(
      line,
      cardX + cardW / 2,
      y + 42 + idx * 34,
      21,
      600,
      R.give ? '#10243A' : '#156A4C',
      'center',
    );
  });
  y += noticeBoxH + 24;

  // 7. Professional R.LAND Footer
  ctx.strokeStyle = '#F2B705';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerL, y);
  ctx.lineTo(innerR, y);
  ctx.stroke();

  drawText('R.LAND · Udhaar & Loan Ledger', cardX + cardW / 2, y + 38, 21, 800, '#10243A', 'center');
  drawText(
    'This is a computer-generated receipt. Thank you for your business.',
    cardX + cardW / 2,
    y + 68,
    18,
    500,
    '#5B6B7D',
    'center',
  );

  ctx.restore();
}

function measureReceiptLayout(R: ReceiptData, cardW: number) {
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas 2D context unavailable');

  const contentW = cardW - 92;
  const partyLines = wrapLines(mctx, R.party, contentW - 260, 34, 800, 2);
  const contactLines = R.contactPerson
    ? wrapLines(mctx, R.contactPerson, contentW - 180, 24, 600, 2)
    : [];

  const rawRows: { label: string; value: string; accent?: string }[] = [
    { label: 'Reference No.', value: R.no },
    {
      label: 'Transaction Type',
      value: R.give ? 'Udhaar Given' : 'Payment Received',
      accent: R.give ? '#9A6414' : '#1E7F5C',
    },
    { label: 'Date', value: R.dateTxt },
    { label: 'Payment Mode', value: R.mode || '—' },
    { label: 'Note', value: R.note || '—' },
  ];

  const detailRows = rawRows.map((row) => {
    const lines = wrapLines(mctx, row.value, 540, 25, 700, 4);
    const rowH = 48 + (lines.length - 1) * 34 + 26;
    return { label: row.label, lines, accent: row.accent, rowH };
  });

  const noticeLines = wrapLines(mctx, receiptNoticeText(R.give), contentW - 56, 21, 600, 4);
  const noticeBoxH = 42 + (noticeLines.length - 1) * 34 + 28;

  const headerTotal = 166 + 7;
  const partyBlockH =
    36 +
    38 +
    (partyLines.length - 1) * 40 +
    (contactLines.length > 0 ? 34 + (contactLines.length - 1) * 32 : 0) +
    28;
  const detailsTotal = detailRows.reduce((sum, r) => sum + r.rowH, 0);
  const amountTotal = 22 + 112 + 22;
  const balanceTotal = 132 + 22;
  const noticeTotal = noticeBoxH + 24;
  const footerTotal = 94;

  const cardH =
    headerTotal + partyBlockH + detailsTotal + amountTotal + balanceTotal + noticeTotal + footerTotal;

  return { partyLines, contactLines, detailRows, noticeLines, noticeBoxH, cardH };
}

/**
 * Generates a crisp white, navy-blue & gold PNG receipt image (1080px wide, dynamic height)
 * using actual saved transaction and party details.
 */
export async function generateReceiptPngBlob(R: ReceiptData): Promise<Blob> {
  const logoImg = await loadLogoImage();

  const W = 1080;
  const margin = 36;
  const cardW = W - margin * 2;
  const measured = measureReceiptLayout(R, cardW);
  const H = measured.cardH + margin * 2;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  renderReceiptLayout(ctx, R, logoImg, {
    ...measured,
    canvasW: W,
    cardX: margin,
    cardY: margin,
    cardW,
  });

  return canvasToPngBlob(canvas);
}

function jpegToPdf(jpg: Uint8Array, w: number, h: number): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const offs: number[] = [];
  let off = 0;

  const push = (b: string | Uint8Array) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(new Uint8Array(u));
    off += u.length;
  };

  push('%PDF-1.4\n');
  offs[1] = off;
  push('1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n');
  offs[2] = off;
  push('2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n');
  offs[3] = off;
  push(
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</Im0 4 0 R>>>>/Contents 5 0 R>>endobj\n',
  );
  offs[4] = off;
  push(
    `4 0 obj<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`,
  );
  push(jpg);
  push('\nendstream\nendobj\n');
  const c = 'q 595.28 0 0 841.89 0 0 cm /Im0 Do Q';
  offs[5] = off;
  push(`5 0 obj<</Length ${c.length}>>stream\n${c}\nendstream\nendobj\n`);
  const x = off;
  push(
    `xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5]
      .map((i) => `${String(offs[i]).padStart(10, '0')} 00000 n \n`)
      .join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`,
  );
  return new Blob(parts, { type: 'application/pdf' });
}

export async function generateReceiptPdfBlob(R: ReceiptData): Promise<Blob> {
  const logoImg = await loadLogoImage();

  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  const cardX = 80;
  const cardY = 80;
  const cardW = W - 160;
  const measured = measureReceiptLayout(R, cardW);

  renderReceiptLayout(ctx, R, logoImg, {
    ...measured,
    canvasW: W,
    cardX,
    cardY,
    cardW,
    cardH: Math.min(measured.cardH, H - 160),
  });

  const bin = atob(canvas.toDataURL('image/jpeg', 0.92).split(',')[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return jpegToPdf(bytes, W, H);
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
