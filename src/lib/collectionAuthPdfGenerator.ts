import jsPDF from 'jspdf';
import type { CollectionAuthorizationRecord } from '../types';
import { COLLECTION_AUTH_STATUS_META } from './freightClassificationLabels';

const OFFICIAL_LOGO_URL = '/assets/aistudio/Captura_de_tela_2026-08-17_210433_a79ccd2b.png';

function formatDateBr(iso?: string): string {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

async function loadLogoOnBlackCanvas(
  url: string
): Promise<{ dataUrl: string; aspectRatio: number } | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao carregar logo'));
      el.src = url;
    });
    const w = img.naturalWidth || 420;
    const h = img.naturalHeight || 140;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return {
      dataUrl: canvas.toDataURL('image/png'),
      aspectRatio: w / Math.max(1, h),
    };
  } catch {
    return null;
  }
}

export async function generateCollectionAuthorizationPdf(
  auth: CollectionAuthorizationRecord
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;
  const headerHeight = 45;

  const logoData = await loadLogoOnBlackCanvas(OFFICIAL_LOGO_URL);

  // Cabeçalho preto sólido (#000000) combinando perfeitamente com a logo oficial RODOVAR
  doc.setFillColor(0, 0, 0);
  doc.rect(0, 0, pageWidth, headerHeight, 'F');
  // Faixa dupla institucional em Ouro RODOVAR (#FFD400) + filete grafite (#334155)
  doc.setFillColor(255, 212, 0); // #FFD400
  doc.rect(0, headerHeight, pageWidth, 2.4, 'F');
  doc.setFillColor(51, 65, 85); // #334155
  doc.rect(0, headerHeight + 2.4, pageWidth, 0.7, 'F');

  // Logo oficial à esquerda integrada ao fundo preto
  let textStartX = margin;
  if (logoData) {
    const logoHeightMm = 15.5;
    const logoWidthMm = Math.min(44, Math.max(35, logoHeightMm * logoData.aspectRatio));
    const logoY = (headerHeight - logoHeightMm) / 2;
    doc.addImage(logoData.dataUrl, 'PNG', margin, logoY, logoWidthMm, logoHeightMm);
    // Linha vertical Ouro RODOVAR separando a logo do bloco institucional
    doc.setDrawColor(255, 212, 0);
    doc.setLineWidth(0.55);
    doc.line(margin + logoWidthMm + 4, 9, margin + logoWidthMm + 4, headerHeight - 9);
    textStartX = margin + logoWidthMm + 8.5;
  } else {
    doc.setTextColor(255, 212, 0);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('RODOVAR', margin, 17);
    textStartX = margin + 30;
  }

  // Badge de protocolo à direita em Ouro RODOVAR (#FFD400) com texto preto (#080B0D) de alto contraste
  const badgeWidth = 48;
  const badgeX = pageWidth - margin - badgeWidth;
  doc.setFillColor(255, 212, 0); // #FFD400
  doc.setDrawColor(255, 255, 255);
  doc.setLineWidth(0.35);
  doc.roundedRect(badgeX, 8.5, badgeWidth, 28, 2.5, 2.5, 'FD');

  doc.setTextColor(8, 11, 13); // #080B0D
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.9);
  doc.text('AUTORIZAÇÃO DE COLETA', badgeX + badgeWidth / 2, 14, { align: 'center' });

  doc.setFontSize(11.2);
  doc.text(auth.protocol, badgeX + badgeWidth / 2, 21.2, { align: 'center' });

  const statusLabel = COLLECTION_AUTH_STATUS_META[auth.status]?.label || auth.status;
  doc.setFillColor(8, 11, 13); // #080B0D pill escuro dentro do badge ouro
  doc.roundedRect(badgeX + 4, 24.8, badgeWidth - 8, 6.2, 1.5, 1.5, 'F');
  doc.setFontSize(7.4);
  doc.setTextColor(255, 212, 0); // #FFD400
  doc.text(statusLabel, badgeX + badgeWidth / 2, 29, { align: 'center' });

  // Bloco institucional central com cálculo dinâmico de altura (sem sobreposição de linhas)
  const centerMaxWidth = Math.max(54, badgeX - textStartX - 6);
  let headerCursorY = 11.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 212, 0); // #FFD400
  const companyNameLines = doc.splitTextToSize(
    'RODOVAR LOGÍSTICA E TRANSPORTES',
    centerMaxWidth
  );
  doc.text(companyNameLines, textStartX, headerCursorY, { lineHeightFactor: 1.25 });
  headerCursorY += companyNameLines.length * 4.7 + 1.6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(255, 255, 255);
  const subtitleLines = doc.splitTextToSize(
    'COMPROVANTE INTERNO DE AUTORIZAÇÃO DE COLETA — CARRO DA CASA',
    centerMaxWidth
  );
  doc.text(subtitleLines, textStartX, headerCursorY, { lineHeightFactor: 1.25 });
  headerCursorY += subtitleLines.length * 3.9 + 1.8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.4);
  doc.setTextColor(203, 213, 225); // #CBD5E1
  const metaLines = doc.splitTextToSize(
    'CNPJ: 49.908.710/0001-03 • Frota Própria • Controle Interno',
    centerMaxWidth
  );
  doc.text(metaLines, textStartX, Math.min(headerHeight - 3.5, headerCursorY), {
    lineHeightFactor: 1.2,
  });

  let y = headerHeight + 10;

  const ensurePageSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 24) {
      doc.addPage();
      doc.setFillColor(255, 212, 0);
      doc.rect(0, 0, pageWidth, 2.2, 'F');
      y = 14;
    }
  };

  const drawSectionHeader = (title: string) => {
    ensurePageSpace(16);
    // Cabeçalho de seção neutro executivo (#F8FAFC) com barra esquerda preta + ouro RODOVAR
    doc.setFillColor(248, 250, 252); // #F8FAFC
    doc.setDrawColor(203, 213, 225); // #CBD5E1
    doc.setLineWidth(0.35);
    doc.roundedRect(margin, y, contentWidth, 8.2, 1.5, 1.5, 'FD');

    doc.setFillColor(8, 11, 13); // #080B0D barra esquerda principal
    doc.rect(margin, y, 2.2, 8.2, 'F');
    doc.setFillColor(255, 212, 0); // #FFD400 filete dourado adjacente
    doc.rect(margin + 2.2, y, 1.2, 8.2, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.4);
    doc.setTextColor(15, 23, 42); // #0F172A
    doc.text(title, margin + 6, y + 5.5);
    y += 12.2;
  };

  const drawFieldRow = (label1: string, val1: string, label2?: string, val2?: string) => {
    const colWidth = label2 ? contentWidth / 2 - 5 : contentWidth;
    const leftText = doc.splitTextToSize(val1 || '—', colWidth);
    const rightText = label2 ? doc.splitTextToSize(val2 || '—', colWidth) : [];
    const maxLines = Math.max(leftText.length, rightText.length, 1);
    const blockHeight = 5 + maxLines * 4.8 + 3.5;

    ensurePageSpace(blockHeight);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(71, 85, 105); // #475569 slate-600
    doc.text(label1.toUpperCase(), margin, y);
    if (label2) {
      doc.text(label2.toUpperCase(), margin + contentWidth / 2 + 3, y);
    }

    y += 4.6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.4);
    doc.setTextColor(15, 23, 42); // #0F172A
    doc.text(leftText, margin, y, { lineHeightFactor: 1.38 });
    if (label2) {
      doc.text(rightText, margin + contentWidth / 2 + 3, y, { lineHeightFactor: 1.38 });
    }

    y += maxLines * 4.9 + 3.6;
  };

  drawSectionHeader('1. DADOS DA SOLICITAÇÃO E CLIENTE');
  drawFieldRow(
    'Solicitante',
    `${auth.solicitanteNome} (${auth.solicitanteSetor})`,
    'Data / Horário da Coleta',
    `${formatDateBr(auth.dataColetaIso)} às ${auth.horarioColeta}`
  );
  drawFieldRow('Cliente', auth.cliente, 'CNPJ / CPF Cliente', auth.clienteCnpj || 'Não informado');
  const urgencyLabels: Record<string, string> = {
    NORMAL: 'Normal',
    ALTA: 'Alta',
    CRITICA: 'Crítica',
  };
  drawFieldRow(
    'Urgência',
    urgencyLabels[auth.urgencia] || auth.urgencia,
    'Frete / Rota Vinculada',
    `${auth.freteVinculadoProtocol || 'Coleta Avulsa'}${
      auth.rotaVinculadaProtocol ? ` • ${auth.rotaVinculadaProtocol}` : ''
    }`
  );

  drawSectionHeader('2. ENDEREÇOS E CARGA');
  drawFieldRow('Origem / Endereço de Coleta', `${auth.origemCidadeUf} — ${auth.enderecoColeta}`);
  drawFieldRow('Destino / Endereço de Entrega', `${auth.destinoCidadeUf} — ${auth.enderecoEntrega}`);
  drawFieldRow(
    'Material / Carga',
    auth.material,
    'Peso / Volumes',
    `${auth.pesoKg.toLocaleString('pt-BR')} kg • ${auth.volumes} vol.${
      auth.volumeM3 ? ` • ${auth.volumeM3} m³` : ''
    }`
  );

  drawSectionHeader('3. VEÍCULO DA FROTA RODOVAR E MOTORISTA');
  drawFieldRow(
    'Veículo Autorizado (Frota Própria)',
    `${auth.veiculoPlaca} — ${auth.veiculoModelo}`,
    'Motorista Escalado',
    auth.motoristaNome || 'A confirmar'
  );
  drawFieldRow(
    'CPF Motorista',
    auth.motoristaCpf || '—',
    'Telefone Motorista',
    auth.motoristaTelefone || '—'
  );

  if (auth.observacoes) {
    drawSectionHeader('4. OBSERVAÇÕES OPERACIONAIS');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.2);
    doc.setTextColor(30, 41, 59);
    const obsLines = doc.splitTextToSize(auth.observacoes, contentWidth);
    ensurePageSpace(obsLines.length * 4.9 + 6);
    doc.text(obsLines, margin, y, { lineHeightFactor: 1.38 });
    y += obsLines.length * 4.9 + 5;
  }

  drawSectionHeader('5. AUDITORIA DE APROVAÇÃO E RESERVA DO VEÍCULO');
  drawFieldRow(
    'Aprovador Responsável',
    auth.aprovadoPorNome
      ? `${auth.aprovadoPorNome}${auth.aprovadoPorCargo ? ` (${auth.aprovadoPorCargo})` : ''}`
      : 'Pendente de aprovação formal',
    'Data / Hora da Decisão',
    auth.aprovadoEmFormatado || '—'
  );
  if (auth.motivoDecisao) {
    drawFieldRow('Observação / Parecer do Aprovador', auth.motivoDecisao);
  }

  // Quadro de aviso legal obrigatório em Ouro Suave (#FFFBEB / #EAB308)
  const disclaimer =
    'Esta autorização interna de coleta refere-se exclusivamente ao controle interno de liberação e reserva de veículo próprio da Frota Rodovar. Ela NÃO substitui documentos fiscais obrigatórios (CT-e, MDF-e, NF-e) nem autorizações legais de transporte aplicáveis.';
  const discLines = doc.splitTextToSize(disclaimer, contentWidth - 8);
  const legalBoxHeight = 9 + discLines.length * 4.2 + 3;

  ensurePageSpace(legalBoxHeight + 12);
  const legalBoxY = Math.max(y + 4, pageHeight - 48);

  doc.setFillColor(255, 251, 235); // #FFFBEB
  doc.setDrawColor(234, 179, 8); // #EAB308
  doc.setLineWidth(0.5);
  doc.roundedRect(margin, legalBoxY, contentWidth, legalBoxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.4);
  doc.setTextColor(113, 63, 18); // #713F12
  doc.text('AVISO LEGAL E FISCAL OBRIGATÓRIO', margin + 4, legalBoxY + 5.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(66, 32, 6); // #422006
  doc.text(discLines, margin + 4, legalBoxY + 10.6, { lineHeightFactor: 1.32 });

  // Rodapé institucional em slate
  doc.setDrawColor(203, 213, 225); // #CBD5E1
  doc.setLineWidth(0.35);
  doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
  doc.setFontSize(7.6);
  doc.setTextColor(100, 116, 139); // #64748B
  doc.text(
    `Documento gerado pelo sistema RODOVAR CONECTA em ${new Date().toLocaleString('pt-BR')} • Protocolo ${auth.protocol}`,
    pageWidth / 2,
    pageHeight - 9,
    { align: 'center' }
  );

  doc.save(`Autorizacao-Coleta-${auth.protocol}.pdf`);
}
