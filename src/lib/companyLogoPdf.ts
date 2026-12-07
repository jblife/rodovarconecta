// Logos das empresas (RODOVAR, VL Transportes, RCK Flux Log) para recibos e relatórios em PDF.
export type CompanyBrand = 'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA';
export const COMPANY_BRANDS: { value: CompanyBrand; label: string }[] = [
  { value: 'RODOVAR', label: 'RODOVAR' },
  { value: 'VL TRANSPORTES', label: 'VL Transportes' },
  { value: 'RCK FLUX LOG LTDA', label: 'RCK Flux Log' },
];
const LOGO_URL: Record<CompanyBrand, string> = {
  RODOVAR: '/assets/aistudio/RODOVAR-LOGO-recortado.png',
  'VL TRANSPORTES': '/assets/aistudio/image_a37f0512.png',
  'RCK FLUX LOG LTDA': '/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png',
};
export const normalizeBrand = (v?: string): CompanyBrand => (v === 'VL TRANSPORTES' || v === 'RCK FLUX LOG LTDA' ? v : 'RODOVAR');
export const brandLabel = (v?: string) => COMPANY_BRANDS.find((b) => b.value === normalizeBrand(v))!.label;

export interface PdfLogo { dataUrl: string; w: number; h: number }
const cache = new Map<CompanyBrand, Promise<PdfLogo | null>>();
/** Carrega a logo como PNG (dataURL) com as proporções, para usar no jsPDF.addImage. */
export function loadCompanyLogo(brand?: string): Promise<PdfLogo | null> {
  const b = normalizeBrand(brand);
  if (!cache.has(b)) {
    cache.set(
      b,
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          try {
            const c = document.createElement('canvas');
            c.width = img.naturalWidth;
            c.height = img.naturalHeight;
            c.getContext('2d')!.drawImage(img, 0, 0);
            resolve({ dataUrl: c.toDataURL('image/png'), w: img.naturalWidth, h: img.naturalHeight });
          } catch {
            resolve(null);
          }
        };
        img.onerror = () => resolve(null);
        img.src = LOGO_URL[b];
      })
    );
  }
  return cache.get(b)!;
}

/** Desenha a logo num cartão branco (fica legível em cabeçalho escuro). Retorna a largura usada. */
export function drawLogo(doc: any, logo: PdfLogo | null, x: number, y: number, maxW: number, maxH: number): number {
  if (!logo) return 0;
  const ratio = Math.min(maxW / logo.w, maxH / logo.h);
  const w = logo.w * ratio;
  const h = logo.h * ratio;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x - 2, y - 1.5, w + 4, maxH + 3, 2, 2, 'F');
  doc.addImage(logo.dataUrl, 'PNG', x, y + (maxH - h) / 2, w, h);
  return w + 4;
}
