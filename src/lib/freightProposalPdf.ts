// PDF da Proposta de Frete: cabeçalho com a logo da empresa escolhida (RODOVAR, VL, RCK ou grupo
// cadastrado), filial, cliente, tabela de rotas com valores, condições comerciais e campo de aceite.
import { COMPANY_LEGAL_PROFILES, getCompanyBrandInfo } from './freightOrderPdfGenerator';
import { findCarrierGroup } from './carrierGroups';
import { findUnit } from './operationalUnits';
import type { PdfLogo } from './companyLogoPdf';

const LOGO_PADRAO: Record<string, string> = {
  RODOVAR: '/assets/aistudio/RODOVAR-LOGO-recortado.png',
  'VL TRANSPORTES': '/assets/aistudio/image_a37f0512.png',
  'RCK FLUX LOG LTDA': '/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png',
};
import type { CarrierBrand, OperationalUnit } from '../types';

export interface PropostaItem {
  id: string;
  origem: string;
  destino: string;
  tipoCarga: string;
  veiculo: string;
  peso: string;
  quantidade: number;
  valor: number;
  valorMercadoria?: number;
  prazo: string;
  observacao: string;
}

export interface PropostaFrete {
  id?: string;
  numero?: string;
  status?: string;
  empresa: string;
  unidade: string;
  cliente: { nome: string; cnpj: string; contato: string; telefone: string; email: string; cidade: string };
  apresentacao: string;
  itens: PropostaItem[];
  condicoes: {
    validadeDias: number;
    formaPagamento: string;
    prazoPagamento: string;
    seguro: string;
    pedagio: 'INCLUSO' | 'NAO_INCLUSO';
    icms: 'INCLUSO' | 'NAO_INCLUSO' | 'ISENTO';
    carregamento: string;
    observacoes: string;
  };
  vendedorNome?: string;
  vendedorEmail?: string;
  vendedorTelefone?: string;
  criadaEm?: string;
}

export const brl = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const totalMercadoria = (itens: PropostaItem[]) => itens.reduce((s, i) => s + (Number(i.valorMercadoria) || 0), 0);
export const totalItens = (itens: PropostaItem[]) => itens.reduce((s, i) => s + (Number(i.valor) || 0) * (Number(i.quantidade) || 1), 0);
const fmtCnpj = (v: string) => {
  const d = String(v || '').replace(/\D/g, '');
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : v;
};
const dataBR = (iso?: string) => (iso ? new Date(iso) : new Date()).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const addDias = (iso: string | undefined, dias: number) => {
  const d = iso ? new Date(iso) : new Date();
  d.setDate(d.getDate() + dias);
  return d.toISOString();
};

export interface EmpresaProposta {
  nome: string;
  razaoSocial: string;
  cnpj: string;
  endereco: string;
  telefone: string;
  primary: [number, number, number];
  accent: [number, number, number];
  logoUrl?: string;
}

/** Dados da empresa emissora (com a filial, quando a filial tem CNPJ/endereço próprios). */
export function dadosEmpresa(empresa: string, unidade?: string): EmpresaProposta {
  const info = getCompanyBrandInfo(empresa as CarrierBrand, (unidade || 'BA - Salvador') as OperationalUnit);
  const legal = (COMPANY_LEGAL_PROFILES as Record<string, (typeof COMPANY_LEGAL_PROFILES)['RODOVAR']>)[empresa];
  const grupo = findCarrierGroup(empresa);
  const filial = unidade ? findUnit(unidade) : undefined;
  return {
    nome: grupo?.rotulo || empresa,
    razaoSocial: grupo?.razaoSocial || legal?.legalName || info.legalName,
    cnpj: fmtCnpj(grupo?.cnpj || legal?.cnpj || info.cnpj.replace(/^CNPJ\s*/, '')),
    endereco: filial?.endereco || grupo?.endereco || legal?.address || '',
    telefone: filial?.telefone || grupo?.telefone || legal?.phone || '',
    primary: info.primaryColor,
    accent: info.accentColor,
    logoUrl: grupo?.logoDataUrl || undefined,
  };
}

function loadImage(src: string): Promise<PdfLogo | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        // Reduz a logo (algumas têm milhares de pixels) para o PDF ficar leve para mandar por WhatsApp/e-mail
        const escala = Math.min(1, 640 / img.naturalWidth, 320 / img.naturalHeight);
        const w = Math.max(1, Math.round(img.naturalWidth * escala));
        const h = Math.max(1, Math.round(img.naturalHeight * escala));
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: c.toDataURL('image/png'), w, h });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

const PEDAGIO = { INCLUSO: 'Incluso no valor', NAO_INCLUSO: 'Não incluso (cobrado à parte)' } as const;
const ICMS = { INCLUSO: 'Incluso no valor', NAO_INCLUSO: 'Não incluso (acrescido conforme UF)', ISENTO: 'Isento / não incide' } as const;

export async function gerarPdfProposta(p: PropostaFrete): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = 210;
  const H = 297;
  const M = 14;
  const emp = dadosEmpresa(p.empresa, p.unidade);
  const filial = p.unidade ? findUnit(p.unidade) : undefined;
  const empresaPadrao = p.empresa in COMPANY_LEGAL_PROFILES;
  // Grupo cadastrado sem logo: escreve o nome no cabeçalho em vez de usar a logo da RODOVAR
  const logoSrc = emp.logoUrl || (empresaPadrao ? LOGO_PADRAO[p.empresa] : '');
  const logo = logoSrc ? await loadImage(logoSrc) : null;
  const [pr, pg, pb] = emp.primary;
  const [ar, ag, ab] = emp.accent;
  const ink: [number, number, number] = [30, 41, 59];
  const muted: [number, number, number] = [100, 116, 139];
  const emitida = p.criadaEm || new Date().toISOString();
  const validade = addDias(emitida, p.condicoes.validadeDias || 15);

  // ---------- Cabeçalho ----------
  const header = () => {
    doc.setFillColor(pr, pg, pb);
    doc.rect(0, 0, W, 40, 'F');
    doc.setFillColor(ar, ag, ab);
    doc.rect(0, 40, W, 1.6, 'F');
    if (logo) {
      const maxW = 52;
      const maxH = 24;
      const r = Math.min(maxW / logo.w, maxH / logo.h);
      const w = logo.w * r;
      const h = logo.h * r;
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(M - 3, 8, w + 6, maxH + 4, 2.5, 2.5, 'F');
      doc.addImage(logo.dataUrl, 'PNG', M, 10 + (maxH - h) / 2, w, h, 'logo-proposta');
    } else {
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(18);
      doc.text(emp.nome, M, 24);
    }
    doc.setTextColor(ar, ag, ab);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text('PROPOSTA COMERCIAL', W - M, 13, { align: 'right' });
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(17);
    doc.text('Proposta de Frete', W - M, 21, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(`Nº ${p.numero || 'RASCUNHO'}`, W - M, 28, { align: 'right' });
    doc.text(`Emitida em ${dataBR(emitida)}  ·  Válida até ${dataBR(validade)}`, W - M, 33.5, { align: 'right' });
  };

  const footer = (page: number, pages: number) => {
    doc.setDrawColor(ar, ag, ab);
    doc.setLineWidth(0.6);
    doc.line(M, H - 14, W - M, H - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    const linha1 = [emp.razaoSocial, emp.cnpj ? `CNPJ ${emp.cnpj}` : ''].filter(Boolean).join('  ·  ');
    const linha2 = [emp.endereco, emp.telefone].filter(Boolean).join('  ·  ');
    doc.text(linha1, M, H - 9.5);
    if (linha2) doc.text(linha2, M, H - 5.5);
    doc.text(`Página ${page} de ${pages}`, W - M, H - 9.5, { align: 'right' });
  };

  header();
  let y = 50;
  const ensure = (need: number) => {
    if (y + need > H - 20) {
      doc.addPage();
      header();
      y = 50;
    }
  };

  // ---------- Empresa emissora / filial ----------
  doc.setTextColor(...ink);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(emp.razaoSocial, M, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  const filialTxt = filial ? `Filial ${filial.nome}${filial.sigla ? ` (${filial.sigla})` : ''}` : p.unidade ? `Filial ${p.unidade}` : '';
  doc.text([emp.cnpj ? `CNPJ ${emp.cnpj}` : '', filialTxt].filter(Boolean).join('  ·  '), M, y + 5);
  y += 12;

  // ---------- Cartões: cliente e atendimento ----------
  const cardW = (W - 2 * M - 6) / 2;
  const card = (x: number, titulo: string, linhas: [string, string][]) => {
    const h = 9 + linhas.length * 5.2;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cardW, h, 2, 2, 'FD');
    doc.setFillColor(ar, ag, ab);
    doc.rect(x, y + 2, 1.2, h - 4, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...muted);
    doc.text(titulo.toUpperCase(), x + 5, y + 6);
    let ly = y + 11.5;
    for (const [rot, val] of linhas) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...muted);
      doc.text(rot, x + 5, ly);
      doc.setFont('helvetica', rot === 'Cliente' ? 'bold' : 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...ink);
      doc.text(doc.splitTextToSize(val || '—', cardW - 30)[0], x + 25, ly);
      ly += 5.2;
    }
    return h;
  };
  const c = p.cliente;
  const h1 = card(M, 'Para', [
    ['Cliente', c.nome],
    ['CNPJ/CPF', fmtCnpj(c.cnpj)],
    ['Contato', c.contato],
    ['Telefone', c.telefone],
    ['E-mail', c.email],
  ].filter(([r, v], i) => i === 0 || v) as [string, string][]);
  const h2 = card(M + cardW + 6, 'Atendimento comercial', [
    ['Vendedor', p.vendedorNome || ''],
    ['Telefone', p.vendedorTelefone || emp.telefone],
    ['E-mail', p.vendedorEmail || ''],
    ['Empresa', emp.nome],
  ].filter(([, v]) => v) as [string, string][]);
  y += Math.max(h1, h2) + 8;

  // ---------- Apresentação ----------
  if (p.apresentacao.trim()) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(...ink);
    const linhas = doc.splitTextToSize(p.apresentacao.trim(), W - 2 * M);
    ensure(linhas.length * 4.6 + 4);
    doc.text(linhas, M, y);
    y += linhas.length * 4.6 + 5;
  }

  // ---------- Tabela de rotas ----------
  const secao = (t: string) => {
    ensure(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(pr, pg, pb);
    doc.text(t, M, y);
    doc.setDrawColor(ar, ag, ab);
    doc.setLineWidth(0.8);
    doc.line(M, y + 1.8, M + 16, y + 1.8);
    y += 7;
  };
  secao('Rotas e valores do frete');
  const cols = [
    { k: '#', w: 7, a: 'left' as const },
    { k: 'Rota', w: 50, a: 'left' as const },
    { k: 'Carga / veículo', w: 40, a: 'left' as const },
    { k: 'Prazo', w: 18, a: 'left' as const },
    { k: 'Qtd', w: 10, a: 'right' as const },
    { k: 'Valor', w: 23, a: 'right' as const },
    { k: 'Total', w: 26, a: 'right' as const },
  ];
  // Respiro de 4 mm dos dois lados: o "Total" e os valores nunca encostam na borda da tabela
  const PAD = 4;
  const CX = M + PAD;
  const tableHeader = () => {
    doc.setFillColor(pr, pg, pb);
    doc.roundedRect(M, y, W - 2 * M, 8, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(255, 255, 255);
    let x = CX;
    for (const col of cols) {
      doc.text(col.k, col.a === 'right' ? x + col.w : x, y + 5.3, { align: col.a });
      x += col.w;
    }
    y += 8;
  };
  tableHeader();
  p.itens.forEach((it, idx) => {
    doc.setFontSize(8.3);
    const rota = doc.splitTextToSize(`${it.origem}`, cols[1].w - 3).concat(doc.splitTextToSize(`até ${it.destino}`, cols[1].w - 3));
    const carga = doc.splitTextToSize([it.tipoCarga, it.veiculo, it.peso ? `Peso: ${it.peso}` : '', it.valorMercadoria ? `Mercadoria: ${brl(it.valorMercadoria)}` : ''].filter(Boolean).join(' · ') || '—', cols[2].w - 3);
    const obs = it.observacao ? doc.splitTextToSize(`Obs.: ${it.observacao}`, W - 2 * M - 14) : [];
    const lines = Math.max(rota.length, carga.length);
    const rowH = Math.max(10, lines * 3.9 + 5) + obs.length * 3.6;
    if (y + rowH > H - 20) {
      doc.addPage();
      header();
      y = 50;
      tableHeader();
    }
    if (idx % 2 === 0) {
      doc.setFillColor(248, 250, 252);
      doc.rect(M, y, W - 2 * M, rowH, 'F');
    }
    let x = CX;
    const ty = y + 5;
    doc.setTextColor(...muted);
    doc.setFont('helvetica', 'bold');
    doc.text(String(idx + 1).padStart(2, '0'), x, ty);
    x += cols[0].w;
    doc.setTextColor(...ink);
    doc.setFont('helvetica', 'bold');
    doc.text(rota[0], x, ty);
    doc.setFont('helvetica', 'normal');
    if (rota.length > 1) doc.text(rota.slice(1), x, ty + 3.9);
    x += cols[1].w;
    doc.text(carga, x, ty);
    x += cols[2].w;
    doc.text(doc.splitTextToSize(it.prazo || '—', cols[3].w - 2), x, ty);
    x += cols[3].w;
    doc.text(String(it.quantidade || 1), x + cols[4].w, ty, { align: 'right' });
    x += cols[4].w;
    doc.text(brl(it.valor), x + cols[5].w, ty, { align: 'right' });
    x += cols[5].w;
    doc.setFont('helvetica', 'bold');
    doc.text(brl(it.valor * (it.quantidade || 1)), x + cols[6].w, ty, { align: 'right' });
    if (obs.length) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.6);
      doc.setTextColor(...muted);
      doc.text(obs, CX + cols[0].w, y + lines * 3.9 + 5);
    }
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(M, y + rowH, W - M, y + rowH);
    y += rowH;
  });

  // ---------- Total ----------
  ensure(20);
  y += 4;
  const tw = 72;
  doc.setFillColor(ar, ag, ab);
  doc.roundedRect(W - M - tw, y, tw, 14, 2, 2, 'F');
  doc.setTextColor(pr, pg, pb);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('VALOR TOTAL DA PROPOSTA', W - M - tw + 4, y + 5.5);
  doc.setFontSize(13);
  doc.text(brl(totalItens(p.itens)), W - M - 4, y + 11, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text(`${p.itens.length} ${p.itens.length === 1 ? 'rota' : 'rotas'}  ·  valores em reais (R$)`, M, y + 6);
  const mercadoria = totalMercadoria(p.itens);
  if (mercadoria > 0) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...ink);
    doc.text(`Valor da mercadoria declarado: ${brl(mercadoria)}`, M, y + 11);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(...muted);
    doc.text('As notas fiscais do carregamento devem somar este valor (base do seguro).', M, y + 15);
  }
  y += 22;

  // ---------- Condições comerciais ----------
  const k = p.condicoes;
  const conds: [string, string][] = [
    ['Validade da proposta', `${k.validadeDias} dias (até ${dataBR(validade)})`],
    ['Forma de pagamento', k.formaPagamento],
    ['Prazo de pagamento', k.prazoPagamento],
    ['Seguro da carga', k.seguro],
    ['Pedágio', PEDAGIO[k.pedagio]],
    ['ICMS', ICMS[k.icms]],
    ['Carga e descarga', k.carregamento],
  ].filter(([, v]) => v) as [string, string][];
  secao('Condições comerciais');
  const colW = (W - 2 * M - 6) / 2;
  for (let i = 0; i < conds.length; i += 2) {
    const par = conds.slice(i, i + 2);
    const alturas = par.map(([, v]) => doc.splitTextToSize(v, colW - 4).length);
    const rh = Math.max(...alturas) * 4.2 + 7;
    ensure(rh + 2);
    par.forEach(([rot, val], j) => {
      const x = M + j * (colW + 6);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.roundedRect(x, y, colW, rh, 1.5, 1.5, 'S');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...muted);
      doc.text(rot.toUpperCase(), x + 3, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...ink);
      doc.text(doc.splitTextToSize(val, colW - 6), x + 3, y + 8.6);
    });
    y += rh + 2.5;
  }

  if (k.observacoes.trim()) {
    y += 3;
    secao('Observações');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(...ink);
    for (const linha of doc.splitTextToSize(k.observacoes.trim(), W - 2 * M)) {
      ensure(5);
      doc.text(linha, M, y);
      y += 4.4;
    }
  }

  // ---------- Aceite ----------
  ensure(40);
  y += 8;
  secao('Aceite da proposta');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...muted);
  doc.text('Ao assinar, o cliente concorda com as rotas, valores e condições descritos nesta proposta.', M, y);
  y += 20;
  const sigW = (W - 2 * M - 16) / 2;
  doc.setDrawColor(...ink);
  doc.setLineWidth(0.3);
  doc.line(M, y, M + sigW, y);
  doc.line(M + sigW + 16, y, W - M, y);
  doc.setFontSize(8);
  doc.setTextColor(...ink);
  doc.setFont('helvetica', 'bold');
  doc.text(c.nome, M, y + 4.5);
  doc.text(emp.razaoSocial, M + sigW + 16, y + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...muted);
  doc.text('Cliente — nome, assinatura e data', M, y + 8.5);
  doc.text(p.vendedorNome ? `${p.vendedorNome} — Comercial` : 'Comercial', M + sigW + 16, y + 8.5);

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    footer(i, pages);
  }
  const nomeArq = `Proposta-${p.numero || 'rascunho'}-${(c.nome || 'cliente').replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40)}.pdf`;
  doc.save(nomeArq);
}
