// Ajuste de datas antigas (2024/2025 → 2027) em comunicados e documentos salvos no navegador.
// Extraído do App.tsx (divisão em módulos, dez/2026). Mesma lógica.
import type { Announcement, CorporateDocument } from '../types';
import { INITIAL_DOCUMENTS } from '../data/initialData';
export const normalizeYearStr = (str?: string): string => {
  if (!str) return '';
  return str.replace(/\b(2024|2025|2026)\b/g, '2027');
};

export const normalizeAnnouncementTo2027 = (ann: Announcement): Announcement => {
  const safeAnn = ann && typeof ann === 'object' ? ann : ({} as Announcement);
  const upperTitle = String(safeAnn.title || '').toUpperCase();
  let pdfUrl = safeAnn.pdfUrl;
  let defaultAttName = '01_Comunicados_e_Testes_2027.pdf';
  let defaultAttSize = '420 KB';

  if (safeAnn.id === 'ann-1' || upperTitle.includes('RECESSO')) {
    pdfUrl = '/assets/aistudio/02_Recesso_e_Continuidade_2027_ffe95a1d.pdf';
    defaultAttName = '02_Recesso_e_Continuidade_2027.pdf';
    defaultAttSize = '1.4 MB';
  } else if (safeAnn.id === 'ann-2' || upperTitle.includes('DIREÇÃO DEFENSIVA') || upperTitle.includes('DIRECAO DEFENSIVA')) {
    pdfUrl = '/assets/aistudio/03_Direcao_Defensiva_2027_500e5359.pdf';
    defaultAttName = '03_Direcao_Defensiva_2027.pdf';
    defaultAttSize = '3.2 MB';
  } else if (safeAnn.id === 'ann-3' || upperTitle.includes('MANUAL') || upperTitle.includes('BENEFÍCIOS')) {
    pdfUrl = '/assets/aistudio/07_Funcoes_Profissionais_2027_461a1f82.pdf';
    defaultAttName = '07_Funcoes_Profissionais_2027.pdf';
    defaultAttSize = '2.1 MB';
  } else {
    pdfUrl = pdfUrl || '/assets/aistudio/01_Comunicados_e_Testes_2027_4d007e46.pdf';
    defaultAttName = '01_Comunicados_e_Testes_2027.pdf';
    defaultAttSize = '420 KB';
  }

  const cleanTitle = normalizeYearStr(safeAnn.title);
  return {
    ...safeAnn,
    title: cleanTitle,
    summary: normalizeYearStr(safeAnn.summary),
    content: normalizeYearStr(safeAnn.content),
    dateFormatted: normalizeYearStr(safeAnn.dateFormatted || '27/10/2027'),
    createdAtIso: normalizeYearStr(safeAnn.createdAtIso),
    pdfUrl,
    likes: Array.isArray(safeAnn.likes) ? safeAnn.likes : [],
    readReceipts: (Array.isArray(safeAnn.readReceipts) ? safeAnn.readReceipts : [])
      .filter((r) => r && typeof r === 'object')
      .map((r) => ({
        ...r,
        confirmedAt: normalizeYearStr(r.confirmedAt),
      })),
    comments: (Array.isArray(safeAnn.comments) ? safeAnn.comments : [])
      .filter((c) => c && typeof c === 'object')
      .map((c) => ({
        ...c,
        createdAt: normalizeYearStr(c.createdAt),
      })),
    attachments: [
      {
        name: defaultAttName,
        size: defaultAttSize,
        type: 'PDF',
        url: pdfUrl,
      },
    ],
  };
};

export const normalizeDocumentsTo2027 = (docs: CorporateDocument[]): CorporateDocument[] => {
  const initialMap = new Map(INITIAL_DOCUMENTS.map((d) => [d.id, d]));
  const updatedExisting = (Array.isArray(docs) ? docs : [])
    .filter((d): d is CorporateDocument => Boolean(d && typeof d === 'object' && d.id))
    .map((d) => {
      const canonical = initialMap.get(d.id);
      if (canonical) {
        return {
          ...d,
          title: canonical.title,
          category: canonical.category,
          version: canonical.version,
          updatedAt: canonical.updatedAt,
          fileType: 'PDF' as const,
          size: canonical.size,
          description: canonical.description,
          contentPreview: canonical.contentPreview,
          pdfUrl: canonical.pdfUrl,
        };
      }
      return {
        ...d,
        title: normalizeYearStr(d.title),
        updatedAt: normalizeYearStr(d.updatedAt),
        fileType: 'PDF' as const,
        pdfUrl: d.pdfUrl || '/assets/aistudio/06_Comprovantes_e_Guias_de_Trabalho_2027_d375a1ec.pdf',
      };
    });
  const existingIds = new Set(updatedExisting.map((d) => d.id));
  const missingInitial = INITIAL_DOCUMENTS.filter((d) => !existingIds.has(d.id));
  return [...updatedExisting, ...missingInitial];
};
