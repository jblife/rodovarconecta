// Código de barras Code 128 (conjunto B) em SVG — lido por qualquer leitor de código de barras comum.

/** Larguras barra/espaço de cada símbolo (0–105) e o símbolo de parada (106). */
export const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];
const START_B = 104;
const STOP = 106;

/** Valores dos símbolos (início B, dados, verificador, parada). Troca caracteres fora do ASCII visível por '?'. */
export function code128Values(text: string): number[] {
  const chars = Array.from(String(text || '')).map((c) => {
    const code = c.charCodeAt(0);
    return code >= 32 && code <= 126 ? code - 32 : 31; // 31 = '?'
  });
  let sum = START_B;
  chars.forEach((v, i) => (sum += v * (i + 1)));
  return [START_B, ...chars, sum % 103, STOP];
}

/** Sequência de módulos (true = barra preta) incluindo a zona de silêncio de 10 módulos de cada lado. */
export function code128Modules(text: string): boolean[] {
  const out: boolean[] = Array(10).fill(false);
  for (const v of code128Values(text)) {
    const p = CODE128_PATTERNS[v];
    for (let i = 0; i < p.length; i++) for (let k = 0; k < Number(p[i]); k++) out.push(i % 2 === 0);
  }
  return out.concat(Array(10).fill(false));
}

/** SVG do código de barras; estica para a largura do contêiner sem suavizar as barras. */
export function code128Svg(text: string, heightUnits = 60): string {
  const mods = code128Modules(text);
  let rects = '';
  for (let i = 0; i < mods.length; ) {
    if (!mods[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < mods.length && mods[j]) j++;
    rects += `<rect x="${i}" y="0" width="${j - i}" height="${heightUnits}"/>`;
    i = j;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${mods.length} ${heightUnits}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Código de barras ${text.replace(/[<>&"]/g, '')}"><g fill="#000">${rects}</g></svg>`;
}
