// Etiqueta térmica 100 × 150 mm (padrão de envio/logística) para os volumes do Centro Logístico.
// Feita para impressora térmica direta ou de transferência: só preto, sem cinza, barras nítidas.
import { code128Svg } from './code128';

export interface ThermalLabelVolume {
  codigo: string;
  cliente: string;
  clienteDoc?: string;
  destino: string;
  origem: string;
  descricao?: string;
  quantidade: number;
  pesoKg: number;
  endereco?: string;
  cte?: string;
  nfe?: string;
  protocolo?: string;
  entradaEmFormatado?: string;
  unidadeNome: string;
}

export interface ThermalLabelOptions {
  /** 'uma' = uma etiqueta; 'todas' = uma por volume (1/N, 2/N…). */
  copias: 'uma' | 'todas';
  impressoPor?: string;
  agora?: Date;
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Tamanho da fonte do destino: nomes longos encolhem para caber numa linha de 92 mm. */
export function destinoFontPt(destino: string): number {
  const n = String(destino || '').length;
  return n <= 12 ? 34 : n <= 18 ? 28 : n <= 24 ? 22 : 18;
}

export function labelCount(v: ThermalLabelVolume, o: ThermalLabelOptions): number {
  return o.copias === 'todas' ? Math.max(1, Math.min(500, Math.round(v.quantidade) || 1)) : 1;
}

export function buildThermalLabelHtml(v: ThermalLabelVolume, o: ThermalLabelOptions): string {
  const total = labelCount(v, o);
  const qtd = Math.max(1, Math.round(v.quantidade) || 1);
  const agora = (o.agora || new Date()).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  const barcode = code128Svg(v.codigo);
  const dest = String(v.destino || '—').toUpperCase();
  const one = (n: number) => `
<section class="lbl">
  <header><div><b class="brand">RODOVAR</b><span>CENTRO LOGÍSTICO · ${esc(v.unidadeNome)}</span></div><div class="vol"><small>VOLUME</small><strong>${o.copias === 'todas' ? `${n}/${total}` : `${qtd} vol`}</strong></div></header>
  <div class="dest"><small>DESTINO</small><div class="city" style="font-size:${destinoFontPt(dest)}pt">${esc(dest)}</div><div class="cli">${esc(v.cliente)}${v.clienteDoc ? ` · ${esc(v.clienteDoc)}` : ''}</div></div>
  <div class="mid"><div class="addr"><small>ENDEREÇO NO GALPÃO</small><strong>${esc(v.endereco || 'REC')}</strong></div><div class="org"><small>ORIGEM</small><b>${esc(v.origem || '—')}</b><small>PESO TOTAL</small><b>${esc(Math.round(v.pesoKg).toLocaleString('pt-BR'))} kg</b></div></div>
  <div class="bar">${barcode}<div class="code">${esc(v.codigo)}</div></div>
  <div class="grid">
    <div><small>FRETE</small><b>${esc(v.protocolo || 'AVULSO')}</b></div>
    <div><small>CT-e</small><b>${esc(v.cte || '—')}</b></div>
    <div><small>NF-e</small><b>${esc(v.nfe || '—')}</b></div>
    <div class="wide"><small>MERCADORIA</small><b>${esc(v.descricao || '—')}</b></div>
  </div>
  <footer><span>Entrada ${esc(v.entradaEmFormatado || '—')}</span><span>Impresso ${esc(agora)}${o.impressoPor ? ` · ${esc(o.impressoPor)}` : ''}</span></footer>
</section>`;
  const pages = Array.from({ length: total }, (_, i) => one(i + 1)).join('');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiqueta ${esc(v.codigo)}</title><style>
@page{size:100mm 150mm;margin:0}
*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#e5e7eb;font-family:Arial,Helvetica,sans-serif;color:#000}
.tool{position:sticky;top:0;z-index:2;display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px;background:#0b0e12;color:#fff;font-size:12px}
.tool b{color:#FFD400}.tool button{border:0;border-radius:10px;background:#FFD400;color:#0b0e12;font-weight:800;font-size:13px;padding:9px 16px;cursor:pointer}
.sheet{padding:14px 0}
.lbl{width:100mm;height:150mm;margin:0 auto 14px;background:#fff;padding:3mm;display:flex;flex-direction:column;gap:2mm;overflow:hidden;page-break-after:always;break-after:page;box-shadow:0 6px 20px rgba(0,0,0,.18)}
.lbl:last-child{page-break-after:auto;break-after:auto}
small{display:block;font-size:6.5pt;font-weight:700;letter-spacing:.12em}
header{display:flex;justify-content:space-between;align-items:stretch;background:#000;color:#fff;border-radius:2mm;padding:2mm 3mm}
header .brand{display:block;font-size:17pt;font-weight:900;letter-spacing:.08em;line-height:1}
header span{display:block;font-size:6.5pt;font-weight:700;letter-spacing:.06em;margin-top:1mm}
header .vol{text-align:right;border-left:1px solid #fff;padding-left:3mm}header .vol strong{display:block;font-size:15pt;line-height:1.05}
.dest{border:.6mm solid #000;border-radius:2mm;padding:1.5mm 3mm}
.dest .city{font-weight:900;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dest .cli{font-size:9pt;font-weight:700;margin-top:.8mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mid{display:grid;grid-template-columns:1.15fr 1fr;gap:2mm}
.addr{background:#000;color:#fff;border-radius:2mm;padding:1.5mm 3mm;display:flex;flex-direction:column;justify-content:center}
.addr strong{font:900 26pt/1 'Courier New',monospace;letter-spacing:.02em}
.org{border:.4mm solid #000;border-radius:2mm;padding:1.2mm 2.5mm;font-size:9pt}.org b{display:block;margin-bottom:.6mm;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bar{flex:1;min-height:30mm;display:flex;flex-direction:column;padding:0 1mm}
.bar svg{flex:1;width:100%;min-height:24mm}
.code{text-align:center;font:900 15pt/1.1 'Courier New',monospace;letter-spacing:.12em;margin-top:.8mm}
.grid{display:grid;grid-template-columns:repeat(3,1fr);border:.4mm solid #000;border-radius:2mm}
.grid div{padding:1mm 2mm;border-right:.3mm solid #000;font-size:8.5pt;min-width:0}.grid div:nth-child(3){border-right:0}
.grid b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grid .wide{grid-column:1/-1;border-right:0;border-top:.3mm solid #000}
footer{display:flex;justify-content:space-between;font-size:6.5pt;font-weight:700}
@media print{html,body{background:#fff}.tool{display:none}.sheet{padding:0}.lbl{margin:0;box-shadow:none}}
</style></head><body>
<div class="tool"><span><b>Etiqueta 100 × 150 mm</b> · ${total} ${total === 1 ? 'etiqueta' : 'etiquetas'} · Na impressora escolha o papel 100 × 150 mm (4 × 6"), margens <b>Nenhuma</b> e escala <b>100%</b>.</span><button type="button" onclick="window.print()">Imprimir</button></div>
<main class="sheet">${pages}</main>
<script>window.addEventListener('load',function(){setTimeout(function(){window.focus();window.print()},350)})</script>
</body></html>`;
}
