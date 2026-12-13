// Cliente das Requisições de pagamento (Chapa, descarga, Munk…) + comprovante profissional.
import { getAuthHeaders } from './serverApi';
import { getCarrierLogoPngDataUrl } from './carrierLogos';
import { findCarrierGroup } from './carrierGroups';

export type PaymentRequisitionType =
  | 'CHAPA'
  | 'DESCARGA'
  | 'MUNK'
  | 'DIARIA'
  | 'PEDAGIO'
  | 'MANUTENCAO'
  | 'ABASTECIMENTO'
  | 'OUTROS';

export type PaymentRequisitionStatus = 'ENVIADA' | 'EM_ANALISE' | 'DEVOLVIDA' | 'PAGA' | 'RECUSADA' | 'CANCELADA';

export interface PaymentRequisitionFile {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'imagem' | 'pdf';
}

export interface PaymentRequisition {
  id: string;
  numero: string;
  tipo: PaymentRequisitionType;
  titulo: string;
  descricao: string;
  cteNumero?: string;
  local?: string;
  dataServico?: string;
  urgente: boolean;
  valorCentavos: number;
  beneficiario: { nome: string; documento?: string; chavePix?: string; dadosBancarios?: string; telefone?: string };
  anexos: PaymentRequisitionFile[];
  status: PaymentRequisitionStatus;
  solicitante: { id: string; name: string; department?: string; roleTitle?: string };
  responsavel?: { id: string; name: string };
  createdAtIso: string;
  updatedAtIso: string;
  pagamento?: {
    pagoEmIso: string;
    dataPagamento: string;
    forma: string;
    valorPagoCentavos: number;
    observacao?: string;
    pagoPor: { id: string; name: string };
    comprovante?: PaymentRequisitionFile;
    codigoAutenticacao: string;
  };
  motivo?: string;
  /** Empresa do grupo que paga (RODOVAR, VL, RCK ou filial cadastrada) */
  empresa?: string;
  historico: { atIso: string; byName: string; acao: string; nota?: string }[];
}

export const REQUISITION_TYPE_META: Record<PaymentRequisitionType, { label: string; hint: string; color: string }> = {
  CHAPA: { label: 'Chapa', hint: 'Ajudante de carga e descarga', color: '#F59E0B' },
  DESCARGA: { label: 'Descarga de frete', hint: 'Taxa de descarga no cliente', color: '#0EA5E9' },
  MUNK: { label: 'Munk', hint: 'Caminhão guindauto / içamento', color: '#EF4444' },
  DIARIA: { label: 'Diária / Estadia', hint: 'Espera, pernoite ou diária', color: '#8B5CF6' },
  PEDAGIO: { label: 'Pedágio', hint: 'Vale-pedágio ou reembolso', color: '#10B981' },
  MANUTENCAO: { label: 'Manutenção', hint: 'Borracharia, mecânica, peças', color: '#64748B' },
  ABASTECIMENTO: { label: 'Abastecimento', hint: 'Combustível e Arla', color: '#F97316' },
  OUTROS: { label: 'Outros', hint: 'Demais pagamentos operacionais', color: '#334155' },
};

export const REQUISITION_STATUS_META: Record<PaymentRequisitionStatus, { label: string; bg: string; fg: string }> = {
  ENVIADA: { label: 'Aguardando Financeiro', bg: '#FEF3C7', fg: '#92400E' },
  EM_ANALISE: { label: 'Em análise', bg: '#DBEAFE', fg: '#1E40AF' },
  DEVOLVIDA: { label: 'Devolvida p/ ajuste', bg: '#FFEDD5', fg: '#9A3412' },
  PAGA: { label: 'Paga', bg: '#DCFCE7', fg: '#166534' },
  RECUSADA: { label: 'Recusada', bg: '#FEE2E2', fg: '#991B1B' },
  CANCELADA: { label: 'Cancelada', bg: '#F1F5F9', fg: '#475569' },
};

export const formatCents = (cents: number) =>
  (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatDateBr = (iso?: string) => {
  if (!iso) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

async function readJson(res: Response) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Não foi possível concluir. Tente novamente.');
  return data;
}

export async function apiDeletePaymentRequisition(id: string, senha: string, motivo: string): Promise<void> {
  await readJson(
    await fetch(`/api/requisicoes-pagamento/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ senha, motivo }),
    })
  );
}

export async function apiListPaymentRequisitions(): Promise<{ canProcess: boolean; canViewAll: boolean; canDelete: boolean; items: PaymentRequisition[] }> {
  const data = await readJson(await fetch('/api/requisicoes-pagamento', { headers: getAuthHeaders() }));
  return { canProcess: !!data.canProcess, canViewAll: !!data.canViewAll, canDelete: !!data.canDelete, items: Array.isArray(data.items) ? data.items : [] };
}

export async function apiCreatePaymentRequisition(payload: Record<string, unknown>): Promise<PaymentRequisition> {
  const data = await readJson(
    await fetch('/api/requisicoes-pagamento', {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.item;
}

export async function apiPaymentRequisitionAction(id: string, payload: Record<string, unknown>): Promise<PaymentRequisition> {
  const data = await readJson(
    await fetch(`/api/requisicoes-pagamento/${encodeURIComponent(id)}/acao`, {
      method: 'POST',
      headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
  );
  return data.item;
}

export async function fetchRequisitionFileBlob(reqId: string, fileId: string): Promise<Blob> {
  const res = await fetch(`/api/requisicoes-pagamento/${encodeURIComponent(reqId)}/arquivos/${encodeURIComponent(fileId)}`, {
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Arquivo indisponível.');
  return res.blob();
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Falha ao ler arquivo.'));
    r.readAsDataURL(blob);
  });

/** Lê o arquivo; fotos são reduzidas (lado maior 1600px, JPEG) para caber no envio e no comprovante. */
export async function prepareUpload(file: File): Promise<{ dataUrl: string; fileName: string; sizeBytes: number; isImage: boolean }> {
  const isImage = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (!isImage && file.type !== 'application/pdf') throw new Error('Envie fotos (JPG, PNG, WEBP) ou PDF.');
  if (!isImage) {
    if (file.size > 8 * 1024 * 1024) throw new Error('PDF acima de 8 MB.');
    return { dataUrl: await blobToDataUrl(file), fileName: file.name, sizeBytes: file.size, isImage };
  }
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Imagem inválida.'));
      el.src = bitmapUrl;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) throw new Error('Não foi possível processar a imagem.');
    ctx2d.fillStyle = '#fff';
    ctx2d.fillRect(0, 0, canvas.width, canvas.height);
    ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const sizeBytes = Math.round(((dataUrl.length - dataUrl.indexOf(',') - 1) * 3) / 4);
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'foto';
    return { dataUrl, fileName: `${baseName}.jpg`, sizeBytes, isImage };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Abre o comprovante profissional (logo, dados, fotos do serviço e comprovante bancário) pronto para imprimir/salvar em PDF. */
export async function openProfessionalReceipt(item: PaymentRequisition): Promise<void> {
  const win = window.open('', '_blank');
  if (!win) throw new Error('O navegador bloqueou a nova janela. Permita pop-ups para gerar o comprovante.');
  win.document.write('<p style="font-family:Arial;padding:24px">Gerando comprovante…</p>');
  const p = item.pagamento;
  const empresa = item.empresa || 'RODOVAR';
  const logo = findCarrierGroup(empresa)?.logoDataUrl || (await getCarrierLogoPngDataUrl(empresa as any).catch(() => ''));
  let bankImage: { src: string; label: string } | null = null;
  const images: { src: string; label: string }[] = [];
  const pdfs: string[] = [];
  const all = [...(p?.comprovante ? [{ f: p.comprovante, label: 'Comprovante bancário' }] : []), ...item.anexos.map((f) => ({ f, label: 'Registro do serviço' }))];
  for (const { f, label } of all) {
    if (f.kind === 'imagem') {
      try {
        const img = { src: await blobToDataUrl(await fetchRequisitionFileBlob(item.id, f.id)), label: f.fileName };
        if (f === p?.comprovante) bankImage = img;
        else images.push(img);
      } catch {
        /* ignora imagem indisponível */
      }
    } else pdfs.push(`${label}: ${f.fileName}`);
  }
  const meta = REQUISITION_TYPE_META[item.tipo];
  const paid = item.status === 'PAGA' && p;
  const row = (k: string, v?: string) => (v ? `<div class="kv"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>` : '');
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Comprovante ${esc(item.numero)}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a}
.page{width:210mm;min-height:297mm;margin:16px auto 80px;background:#fff;padding:11mm 12mm 10mm;position:relative;overflow:hidden;box-shadow:0 10px 40px #0002}
.band{position:absolute;left:0;right:0;top:0;height:8px;background:linear-gradient(90deg,#FFD400,#F59E0B 60%,#111827)}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;border-bottom:2px solid #0f172a;padding-bottom:10px}
header img{height:46px}header .doc{text-align:right}header .doc h1{margin:0;font-size:18px;letter-spacing:.06em}
header .doc small{display:block;color:#64748b;font-size:11px;margin-top:2px}
.hero{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:10px 0;padding:11px 16px;border-radius:14px;background:#0f172a;color:#fff}
.hero .lbl{font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#FFD400;font-weight:800}
.hero .val{font-size:28px;font-weight:900;letter-spacing:-.02em;margin-top:2px}
.hero .type{display:inline-block;margin-top:6px;padding:3px 10px;border-radius:99px;font-size:11px;font-weight:800;background:${meta.color};color:#fff}
.stamp{border:3px solid ${paid ? '#16a34a' : '#f59e0b'};color:${paid ? '#16a34a' : '#b45309'};padding:6px 14px;border-radius:10px;font-weight:900;font-size:20px;letter-spacing:.1em;transform:rotate(-6deg);background:#fff}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.card{border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px}
.card h2{margin:0 0 6px;font-size:10px;letter-spacing:.12em;text-transform:uppercase;color:#64748b}
.kv{display:flex;justify-content:space-between;gap:10px;font-size:11.5px;padding:2px 0;border-bottom:1px dashed #eef2f7}
.kv:last-child{border-bottom:0}.kv span{color:#64748b}.kv strong{text-align:right;overflow-wrap:anywhere}
.desc{font-size:12px;line-height:1.5;white-space:pre-wrap;margin:0}
.attach{display:grid;grid-template-columns:1.25fr 1fr;gap:10px;margin-top:10px;break-inside:avoid}
.attach.single{grid-template-columns:1fr}
.bank{display:flex;flex-direction:column}
.bank .frame{flex:1;display:flex;align-items:center;justify-content:center;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:6px;height:88mm;overflow:hidden}
.bank img{max-width:100%;max-height:100%;object-fit:contain;display:block}
.bank small,.thumbs small{display:block;font-size:9.5px;color:#64748b;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.thumbs{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.thumbs figure{margin:0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background:#f8fafc}
.thumbs img{width:100%;height:27mm;object-fit:cover;display:block}
.thumbs figcaption{font-size:9px;color:#475569;padding:2px 5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.more{display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#475569;border:1px dashed #cbd5e1;border-radius:8px;height:27mm}
.auth{margin-top:12px;display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-top:2px solid #0f172a;padding-top:10px;font-size:11px}
.auth code{font-size:13px;font-weight:800;letter-spacing:.08em;background:#fef9c3;padding:4px 8px;border-radius:6px}
.sign{text-align:center;min-width:60mm}.sign div{border-top:1px solid #0f172a;margin-top:26px;padding-top:4px}
.toolbar{position:fixed;right:20px;bottom:20px;z-index:10;display:flex;gap:8px;padding:8px;border-radius:14px;background:#0f172a;box-shadow:0 10px 30px #0004}
.toolbar button{border:0;border-radius:10px;padding:10px 16px;font-weight:800;font-size:13px;cursor:pointer;background:#FFD400;color:#0f172a}
.toolbar button+button{background:#fff}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
@media print{html,body{background:#fff;margin:0}.page{margin:0;box-shadow:none;width:210mm;min-height:0;height:auto;padding:9mm 11mm 8mm}.toolbar{display:none!important}.attach{break-inside:auto}.bank .frame{height:72mm}.thumbs img,.more{height:22mm}.card,.hero{break-inside:avoid}@page{size:A4 portrait;margin:0}}
</style></head><body>
<div class="toolbar"><button onclick="imprimirComprovante()">Imprimir / Salvar PDF</button><button onclick="window.close()">Fechar</button></div>
<div class="page"><div class="band"></div>
<header>${logo ? `<img src="${logo}" alt="${esc(empresa)}">` : `<strong>${esc(empresa)}</strong>`}
<div class="doc"><h1>COMPROVANTE DE PAGAMENTO</h1><small>Requisição ${esc(item.numero)} · Emitido em ${esc(formatDateBr(new Date().toISOString()))}</small></div></header>
<section class="hero"><div><div class="lbl">Valor ${paid ? 'pago' : 'solicitado'}</div>
<div class="val">${esc(formatCents(paid ? p!.valorPagoCentavos : item.valorCentavos))}</div>
<span class="type">${esc(meta.label)}</span></div>
<div class="stamp">${paid ? 'PAGO' : esc(REQUISITION_STATUS_META[item.status].label.toUpperCase())}</div></section>
<div class="grid">
<div class="card"><h2>Favorecido</h2>${row('Nome', item.beneficiario.nome)}${row('CPF/CNPJ', item.beneficiario.documento)}${row('Chave PIX', item.beneficiario.chavePix)}${row('Dados bancários', item.beneficiario.dadosBancarios)}${row('Telefone', item.beneficiario.telefone)}</div>
<div class="card"><h2>Pagamento</h2>${paid ? `${row('Data do pagamento', formatDateBr(p!.dataPagamento))}${row('Forma', p!.forma)}${row('Pago por', p!.pagoPor.name + ' · Financeiro')}${row('Registrado em', formatDateBr(p!.pagoEmIso))}${row('Observação', p!.observacao)}` : row('Situação', REQUISITION_STATUS_META[item.status].label)}</div>
<div class="card"><h2>Serviço</h2>${row('Tipo', meta.label)}${row('Referência', item.titulo)}${row('CT-e', item.cteNumero)}${row('Local', item.local)}${row('Data do serviço', item.dataServico ? formatDateBr(item.dataServico) : '')}${row('Prioridade', item.urgente ? 'Urgente' : 'Normal')}</div>
<div class="card"><h2>Solicitação</h2>${row('Solicitante', item.solicitante.name)}${row('Setor', item.solicitante.department)}${row('Aberta em', formatDateBr(item.createdAtIso))}${row('Analisada por', item.responsavel?.name)}</div>
</div>
<div class="card" style="margin-top:10px"><h2>Descrição</h2><p class="desc">${esc(item.descricao)}</p></div>
${bankImage || images.length ? `<div class="attach${bankImage && images.length ? '' : ' single'}">${bankImage ? `<div class="card bank"><h2>Comprovante bancário</h2><div class="frame"><img src="${bankImage.src}" alt="Comprovante bancário"></div><small>${esc(bankImage.label)}</small></div>` : ''}${images.length ? `<div class="card"><h2>Registros do serviço (${images.length})</h2><div class="thumbs">${images.slice(0, images.length > 6 ? 5 : 6).map((im) => `<figure><img src="${im.src}" alt=""><figcaption>${esc(im.label)}</figcaption></figure>`).join('')}${images.length > 6 ? `<div class="more">+${images.length - 5} foto(s)</div>` : ''}</div></div>` : ''}</div>` : ''}
${pdfs.length ? `<p style="font-size:11px;color:#475569;margin-top:8px">Arquivos em PDF vinculados: ${pdfs.map(esc).join(' · ')}</p>` : ''}
<div class="auth"><div>Código de autenticação<br><code>${esc(p?.codigoAutenticacao || 'PENDENTE')}</code><br><span style="color:#64748b">Documento gerado pelo RODOVAR CONECTA. Confira o código no sistema.</span></div>
<div class="sign"><div>${esc(p?.pagoPor.name || 'Financeiro RODOVAR')}<br><small>Financeiro</small></div></div></div>
</div><script>function imprimirComprovante(){var imgs=[].slice.call(document.images);Promise.all(imgs.map(function(i){return i.complete?Promise.resolve():new Promise(function(r){i.onload=i.onerror=r;})})).then(function(){window.print();});}</script></body></html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
