// PDF do relatório de pagamentos: resumo do mês + relatório de entrega de cada frete,
// com o canhoto e o CT-e (fotos entram no PDF; arquivos PDF originais são baixados junto).
import type { FreightDocumentFile, FreightRecord } from '../../types';
import { getAuthHeaders } from '../../lib/serverApi';
import { getFileDataFromIndexedDB } from '../../lib/freightDatabase';
import { getCarrierLogoPngDataUrl } from '../../lib/carrierLogos';

export interface PaymentReportRow {
  freight: FreightRecord;
  pagoEm: string; // dd/mm/aaaa
  obs: string;
}

const brl = (v?: number) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ascii = (v: unknown) => String(v ?? '').replace(/[→]/g, '>').replace(/[✔✓]/g, 'OK').replace(/[^\x09\x0A\x0D\x20-\x7E -ÿ]/g, '');

export async function resolveDocData(doc?: FreightDocumentFile): Promise<{ data: string; mime: string } | null> {
  if (!doc) return null;
  try {
    let data = doc.dataUrl || (await getFileDataFromIndexedDB(doc.id)) || '';
    if (data && !data.startsWith('data:')) {
      const url = new URL(data, window.location.origin);
      if (url.origin !== window.location.origin) return null;
      const r = await fetch(url.href, { headers: getAuthHeaders(), credentials: 'include' });
      if (!r.ok) return null;
      const blob = await r.blob();
      data = await new Promise<string>((res) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result || ''));
        fr.onerror = () => res('');
        fr.readAsDataURL(blob);
      });
    }
    if (!data) return null;
    const mime = /^data:([^;,]+)/.exec(data)?.[1] || doc.mimeType || '';
    return { data, mime };
  } catch {
    return null;
  }
}

/** Converte qualquer imagem para JPEG (jsPDF lê sempre) e devolve o tamanho. */
function toJpeg(dataUrl: string): Promise<{ data: string; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const g = c.getContext('2d');
      if (!g) return resolve(null);
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      resolve({ data: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function buildPaymentReportPdf(opts: {
  title: string;
  periodLabel: string;
  notes: string;
  rows: PaymentReportRow[];
  generatedBy: string;
  withAttachments: boolean;
  onProgress?: (msg: string) => void;
}): Promise<{ blob: Blob; extraPdfs: { name: string; data: string }[] }> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = 210;
  const M = 14;
  const extraPdfs: { name: string; data: string }[] = [];
  const logo = await getCarrierLogoPngDataUrl('RODOVAR').catch(() => '');

  const header = (subtitle: string) => {
    doc.setFillColor(17, 21, 28);
    doc.rect(0, 0, W, 26, 'F');
    doc.setFillColor(250, 204, 21);
    doc.rect(0, 26, W, 1.2, 'F');
    if (logo) {
      try {
        doc.addImage(logo, 'PNG', M, 6, 34, 14);
      } catch {
        /* sem logo */
      }
    }
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(ascii(opts.title), W - M, 12, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(ascii(subtitle), W - M, 18.5, { align: 'right' });
    doc.setTextColor(15, 23, 42);
  };
  const footer = () => {
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(ascii(`Gerado por ${opts.generatedBy} em ${new Date().toLocaleString('pt-BR')} - RODOVAR CONECTA`), M, 290);
      doc.text(`${i}/${pages}`, W - M, 290, { align: 'right' });
    }
  };

  // ---- Página 1: resumo ----
  header(opts.periodLabel);
  const total = opts.rows.reduce((a, r) => a + (r.freight.valorTotal || 0), 0);
  const adt = opts.rows.reduce((a, r) => a + (r.freight.valorAdiantamento || 0), 0);
  const sld = opts.rows.reduce((a, r) => a + (r.freight.valorSaldo || 0), 0);
  let y = 36;
  const kpis: [string, string][] = [
    ['Fretes pagos', String(opts.rows.length)],
    ['Total pago', brl(total)],
    ['Adiantamentos', brl(adt)],
    ['Saldos', brl(sld)],
  ];
  const kw = (W - 2 * M - 9) / 4;
  kpis.forEach(([l, v], i) => {
    const x = M + i * (kw + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, kw, 18, 2, 2, 'FD');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(l.toUpperCase(), x + 3, y + 6);
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(v, x + 3, y + 14);
    doc.setFont('helvetica', 'normal');
  });
  y += 26;
  if (opts.notes.trim()) {
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(ascii(opts.notes.trim()), W - 2 * M);
    doc.text(lines, M, y);
    y += lines.length * 4.4 + 4;
  }
  const cols: [string, number][] = [['Protocolo', 22], ['Pago em', 20], ['Cliente', 46], ['Rota', 50], ['Motorista', 30], ['Valor', 14]];
  const drawHead = () => {
    doc.setFillColor(17, 21, 28);
    doc.rect(M, y, W - 2 * M, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    let x = M + 2;
    for (const [c, w] of cols) {
      doc.text(c, c === 'Valor' ? x + w + 6 : x, y + 4.8, c === 'Valor' ? { align: 'right' } : undefined);
      x += w;
    }
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    y += 7;
  };
  drawHead();
  opts.rows.forEach((r, i) => {
    if (y > 272) {
      doc.addPage();
      header(opts.periodLabel);
      y = 34;
      drawHead();
    }
    const f = r.freight;
    if (i % 2) {
      doc.setFillColor(248, 250, 252);
      doc.rect(M, y, W - 2 * M, 6.5, 'F');
    }
    doc.setFontSize(7.6);
    const vals = [f.code, r.pagoEm, f.cliente, `${f.origem} > ${f.destino}`, f.motoristaNome || f.favorecido, brl(f.valorTotal)];
    let x = M + 2;
    vals.forEach((v, ci) => {
      const w = cols[ci][1];
      const t = doc.splitTextToSize(ascii(v), w - 1.5)[0] || '';
      doc.text(t, ci === 5 ? x + w + 6 : x, y + 4.4, ci === 5 ? { align: 'right' } : undefined);
      x += w;
    });
    y += 6.5;
  });

  // ---- Um relatório de entrega por frete ----
  for (const [idx, r] of opts.rows.entries()) {
    const f = r.freight;
    opts.onProgress?.(`Relatório ${idx + 1} de ${opts.rows.length} (${f.code})`);
    doc.addPage();
    header(`Relatório de entrega - ${f.code}`);
    y = 36;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(ascii(f.cliente || 'Cliente'), M, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(ascii(`${f.origem} > ${f.destino}`), M, y + 6);
    doc.setTextColor(15, 23, 42);
    y += 13;
    const facts: [string, string][] = [
      ['Empresa', f.empresaMarca || 'RODOVAR'],
      ['Unidade', f.unidadeOperacional || '-'],
      ['Coleta', f.dataColeta || '-'],
      ['Entrega', f.dataEntrega || '-'],
      ['Entrega confirmada', f.entregaConfirmadaEm || (f.entregaConfirmada ? 'Sim' : '-')],
      ['Motorista', f.motoristaNome || f.favorecido || '-'],
      ['Favorecido', f.favorecido || '-'],
      ['Regra', f.regraLabel || '-'],
      ['Adiantamento', `${brl(f.valorAdiantamento)} ${f.adiantamentoPagoEm ? `(pago ${f.adiantamentoPagoEm})` : ''}`],
      ['Saldo', `${brl(f.valorSaldo)} ${f.saldoPagoEm ? `(pago ${f.saldoPagoEm})` : ''}`],
      ['Valor total', brl(f.valorTotal)],
      ['Pagamento concluído', r.pagoEm],
      ['CT-e', f.docs?.cte?.fileName || 'Não anexado'],
      ['Canhoto', f.docs?.comprovanteEntrega?.fileName || 'Não anexado'],
    ];
    const cw = (W - 2 * M - 4) / 2;
    facts.forEach(([l, v], i) => {
      const x = M + (i % 2) * (cw + 4);
      const yy = y + Math.floor(i / 2) * 11;
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(x, yy, cw, 9.5, 1.5, 1.5, 'S');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(l.toUpperCase(), x + 2.5, yy + 3.6);
      doc.setFontSize(8.6);
      doc.setTextColor(15, 23, 42);
      doc.text(doc.splitTextToSize(ascii(v), cw - 5)[0] || '', x + 2.5, yy + 7.6);
    });
    y += Math.ceil(facts.length / 2) * 11 + 3;
    const obs = [r.obs, f.observacoes].filter((s) => s && s.trim()).join('\n');
    if (obs) {
      doc.setFontSize(8.6);
      doc.setFont('helvetica', 'bold');
      doc.text('Observações', M, y + 3);
      doc.setFont('helvetica', 'normal');
      const lines = doc.splitTextToSize(ascii(obs), W - 2 * M).slice(0, 8);
      doc.text(lines, M, y + 8);
      y += lines.length * 4 + 10;
    }

    if (!opts.withAttachments) continue;
    for (const [label, d] of [['Canhoto de entrega', f.docs?.comprovanteEntrega], ['CT-e', f.docs?.cte]] as const) {
      if (!d) continue;
      const res = await resolveDocData(d);
      if (!res) {
        doc.setFontSize(8.5);
        doc.setTextColor(180, 83, 9);
        if (y > 270) {
          doc.addPage();
          header(`Relatório de entrega - ${f.code}`);
          y = 36;
        }
        doc.text(ascii(`${label}: arquivo indisponível no servidor (${d.fileName}).`), M, y + 4);
        doc.setTextColor(15, 23, 42);
        y += 8;
        continue;
      }
      if (res.mime === 'application/pdf') {
        extraPdfs.push({ name: `${f.code.replace(/[^\w-]+/g, '')}-${label.startsWith('CT') ? 'CTe' : 'canhoto'}-${d.fileName}`, data: res.data });
        if (y > 270) {
          doc.addPage();
          header(`Relatório de entrega - ${f.code}`);
          y = 36;
        }
        doc.setFontSize(8.5);
        doc.text(ascii(`${label}: arquivo PDF original (${d.fileName}) baixado junto com este relatório.`), M, y + 4);
        y += 8;
        continue;
      }
      const img = await toJpeg(res.data);
      if (!img) continue;
      const maxW = W - 2 * M;
      let h = (img.h / img.w) * maxW;
      let w = maxW;
      const room = 282 - (y + 8);
      if (h > room) {
        if (room < 90) {
          doc.addPage();
          header(`${label} - ${f.code}`);
          y = 34;
        }
        const avail = 282 - (y + 8);
        if (h > avail) {
          w = (avail / h) * w;
          h = avail;
        }
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.text(ascii(`${label} - ${d.fileName}`), M, y + 4);
      doc.setFont('helvetica', 'normal');
      doc.addImage(img.data, 'JPEG', M + (maxW - w) / 2, y + 6, w, h);
      y += h + 10;
    }
  }
  footer();
  return { blob: doc.output('blob'), extraPdfs };
}
