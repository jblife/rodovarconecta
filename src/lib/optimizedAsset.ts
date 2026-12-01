import { OPTIMIZED_ASSETS } from './optimizedAssetManifest';

/**
 * Troca uma imagem pesada de /assets pela versão WebP leve gerada por scripts/optimize-images.py.
 * 'thumb' = até 480px (miniaturas, cartões); 'banner' = até 1600px (faixas e capas).
 * Imagens enviadas pelo usuário (data:) ou sem versão otimizada são devolvidas como estão.
 */
export function optimizedAsset(src: string | undefined | null, size: 'thumb' | 'banner' = 'banner'): string {
  const value = String(src || '');
  if (!value.startsWith('/assets/')) return value;
  const entry = OPTIMIZED_ASSETS[decodeURI(value.split('?')[0])];
  if (!entry) return value;
  return (size === 'thumb' ? entry['480'] : entry['1600'] || entry['480']) || value;
}
