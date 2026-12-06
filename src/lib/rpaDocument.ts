// RPA — Recibo de Pagamento a Autônomo: monta o documento (HTML A4) com os dados da empresa escolhida
// (RODOVAR, RCK ou VL), do motorista, do frete, da rota completa e dos valores escolhidos.
import type { ActiveCarrierBrand, UnifiedFreightRecord } from '../types/index.ts';
import { brl, deliveryLegs, reaisPorExtenso, totalAjudantes, totalChapas } from './freightExtras.ts';

export interface RpaCompany {
  brand: ActiveCarrierBrand;
  legalName: string;
  cnpj: string;
  ie: string;
  address: string;
  phone: string;
  logoUrl: string;
}

export type RpaParcela = 'TOTAL' | 'ADIANTAMENTO' | 'SALDO';

export interface RpaOptions {
  company: RpaCompany;
  modo: 'JUNTO' | 'SEPARADO';
  parcela: RpaParcela;
  incluirFrete: boolean;
  incluirChapas: boolean;
  incluirAjudantes: boolean;
  descontosCentavos: number;
  descontosDescricao: string;
  emitidoPor: string;
  emitidoEm: Date;
  cidadeEmissao?: string;
}

export interface RpaLine {
  descricao: string;
  detalhe?: string;
  valorCentavos: number;
}

export interface RpaPage {
  numero: string;
  titulo: string;
  linhas: RpaLine[];
  brutoCentavos: number;
  descontosCentavos: number;
  liquidoCentavos: number;
  entregaFoco?: number;
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const fmtCnpj = (raw: string) => {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length === 14 ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}` : raw;
};
const fmtCpf = (raw?: string) => {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : raw || '—';
};
const dateBr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

/** Percentual de adiantamento escrito nas condições ("70% Adiantamento / 30% Saldo"). Padrão 70%. */
export function adiantamentoPercent(condicoes?: string): number {
  const m = /(\d{1,3})\s*%\s*(?:de\s+)?adiant/i.exec(String(condicoes || ''));
  const p = m ? Number(m[1]) : 70;
  return p > 0 && p <= 100 ? p : 70;
}

function parcelaFactor(f: UnifiedFreightRecord, parcela: RpaParcela) {
  if (parcela === 'TOTAL') return { fator: 1, rotulo: '' };
  const p = adiantamentoPercent(f.condicoesPagamento);
  return parcela === 'ADIANTAMENTO' ? { fator: p / 100, rotulo: ` · adiantamento ${p}%` } : { fator: (100 - p) / 100, rotulo: ` · saldo ${100 - p}%` };
}

/** Valor do frete ao motorista em cada entrega (por entrega, se informado; senão dividido igualmente). */
export function legValuesForDriver(f: UnifiedFreightRecord): number[] {
  const legs = deliveryLegs(f);
  const total = f.valorContratadoCentavos || 0;
  if (f.valoresEntregaModo === 'POR_ENTREGA' && legs.some((l) => l.valorMotoristaCentavos > 0)) return legs.map((l) => l.valorMotoristaCentavos);
  const base = Math.floor(total / legs.length);
  return legs.map((_, i) => base + (i === 0 ? total - base * legs.length : 0));
}

/** Páginas do RPA: uma só (tudo junto) ou uma por entrega. */
export function buildRpaPages(f: UnifiedFreightRecord, o: RpaOptions): RpaPage[] {
  const legs = deliveryLegs(f);
  const legValues = legValuesForDriver(f);
  const { fator, rotulo } = parcelaFactor(f, o.parcela);
  const eq = f.equipeApoio && f.equipeApoio.pagoPor !== 'CLIENTE' ? f.equipeApoio : undefined;
  const extraLines = (): RpaLine[] => {
    const out: RpaLine[] = [];
    if (o.incluirChapas && eq && eq.chapas > 0) out.push({ descricao: 'Chapas (descarga)', detalhe: `${eq.chapas} × ${brl(eq.valorChapaCentavos)}`, valorCentavos: totalChapas(eq) });
    if (o.incluirAjudantes && eq && eq.ajudantes > 0) out.push({ descricao: 'Ajudantes', detalhe: `${eq.ajudantes} × ${brl(eq.valorAjudanteCentavos)}`, valorCentavos: totalAjudantes(eq) });
    return out;
  };
  const base = `RPA-${f.protocol}`;
  const finish = (numero: string, titulo: string, linhas: RpaLine[], descontos: number, entregaFoco?: number): RpaPage => {
    const bruto = linhas.reduce((a, l) => a + l.valorCentavos, 0);
    const desc = Math.min(Math.max(0, descontos), bruto);
    return { numero, titulo, linhas, brutoCentavos: bruto, descontosCentavos: desc, liquidoCentavos: bruto - desc, entregaFoco };
  };

  if (o.modo === 'SEPARADO' && legs.length > 1) {
    return legs.map((leg, i) => {
      const linhas: RpaLine[] = [];
      if (o.incluirFrete) linhas.push({ descricao: `Frete — entrega ${leg.ordem}: ${leg.cidadeUf || 'destino'}${rotulo}`, detalhe: leg.endereco || undefined, valorCentavos: Math.round(legValues[i] * fator) });
      if (i === 0) linhas.push(...extraLines());
      return finish(`${base}-${String(i + 1).padStart(2, '0')}`, `Entrega ${leg.ordem} de ${legs.length}`, linhas, i === 0 ? o.descontosCentavos : 0, leg.ordem);
    });
  }
  const linhas: RpaLine[] = [];
  if (o.incluirFrete) {
    if (legs.length > 1) legs.forEach((leg, i) => linhas.push({ descricao: `Frete — entrega ${leg.ordem}: ${leg.cidadeUf || 'destino'}${rotulo}`, detalhe: leg.endereco || undefined, valorCentavos: Math.round(legValues[i] * fator) }));
    else linhas.push({ descricao: `Frete ${f.origemCidadeUf} → ${f.destinoCidadeUf}${rotulo}`, valorCentavos: Math.round((f.valorContratadoCentavos || 0) * fator) });
  }
  linhas.push(...extraLines());
  return [finish(base, legs.length > 1 ? `${legs.length} entregas em um recibo` : 'Recibo único', linhas, o.descontosCentavos)];
}

const RPA_CSS = `
*{box-sizing:border-box}body{margin:0;font-family:Inter,'Segoe UI',Arial,sans-serif;color:#0f1419;background:#e9ecf1;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;min-height:297mm;margin:12px auto;background:#fff;padding:14mm 14mm 12mm;position:relative;box-shadow:0 10px 30px rgba(0,0,0,.12);page-break-after:always;display:flex;flex-direction:column}
.page:last-child{page-break-after:auto}
.band{position:absolute;left:0;right:0;top:0;height:6px;background:linear-gradient(90deg,#0b0f14 0%,#0b0f14 62%,#ffd400 62%)}
.head{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;padding-bottom:12px;border-bottom:1px solid #e5e7eb}
.brand{display:flex;gap:14px;align-items:center}.brand img{height:46px;max-width:150px;object-fit:contain}
.brand h1{margin:0;font-size:14px;font-weight:800;letter-spacing:.02em}.brand p{margin:2px 0 0;font-size:10px;color:#4b5563;line-height:1.45}
.doc{min-width:190px;text-align:right}.doc .kick{font-size:9px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;color:#a16207}
.doc h2{margin:2px 0 6px;font-size:17px;font-weight:900;line-height:1.15}.doc .num{display:inline-block;background:#0b0f14;color:#ffd400;font-weight:800;font-size:11px;padding:4px 10px;border-radius:6px;font-family:ui-monospace,Consolas,monospace}
.doc small{display:block;margin-top:6px;font-size:10px;color:#4b5563}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.card{border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px}.card h3{margin:0 0 6px;font-size:9px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6b7280}
.kv{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;font-size:10.5px}.kv span{color:#6b7280}.kv b{font-weight:700;word-break:break-word}
.big{font-size:13px;font-weight:800;margin:0 0 4px}
.route{margin-top:10px;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px}
.route h3{margin:0 0 8px;font-size:9px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6b7280}
.stops{list-style:none;margin:0;padding:0;position:relative}
.stops li{position:relative;padding:0 0 8px 22px;font-size:10.5px}.stops li:last-child{padding-bottom:0}
.stops li:before{content:'';position:absolute;left:5px;top:3px;width:9px;height:9px;border-radius:50%;border:2px solid #0b0f14;background:#fff}
.stops li.ent:before{background:#ffd400}.stops li.foco{font-weight:800}.stops li.foco:before{box-shadow:0 0 0 3px rgba(255,212,0,.45)}
.stops li:after{content:'';position:absolute;left:10px;top:14px;bottom:0;width:1px;background:#cbd2dc}.stops li:last-child:after{display:none}
.stops em{font-style:normal;font-size:9px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#6b7280;margin-right:6px}
.stops small{display:block;color:#6b7280;font-size:9.5px}
table{width:100%;border-collapse:collapse;margin-top:12px;font-size:10.5px}
th{background:#0b0f14;color:#fff;text-align:left;font-size:9px;letter-spacing:.1em;text-transform:uppercase;padding:7px 10px}th:last-child{text-align:right}
td{padding:7px 10px;border-bottom:1px solid #eef0f3;vertical-align:top}td:last-child{text-align:right;font-weight:700;white-space:nowrap}
td small{display:block;color:#6b7280;font-size:9.5px}
.tot{display:grid;grid-template-columns:1fr 240px;gap:12px;margin-top:10px;align-items:stretch}
.ext{border:1px dashed #cbd2dc;border-radius:10px;padding:10px 12px;font-size:10.5px}.ext span{display:block;font-size:9px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#6b7280;margin-bottom:4px}
.sum{border-radius:10px;overflow:hidden;border:1px solid #e5e7eb}.sum div{display:flex;justify-content:space-between;padding:6px 12px;font-size:10.5px}
.sum .liq{background:#0b0f14;color:#fff;font-size:13px;font-weight:900;padding:10px 12px}.sum .liq b{color:#ffd400}
.decl{margin-top:12px;font-size:10px;line-height:1.55;color:#374151}
.sign{margin-top:auto;padding-top:26px;display:grid;grid-template-columns:1fr 1fr;gap:28px;font-size:10px;text-align:center}
.sign div{border-top:1px solid #0b0f14;padding-top:6px}.sign small{display:block;color:#6b7280}
.foot{margin-top:14px;padding-top:8px;border-top:1px solid #e5e7eb;display:flex;justify-content:space-between;font-size:9px;color:#6b7280}
@media print{body{background:#fff}.page{margin:0;box-shadow:none;width:auto;min-height:calc(297mm - 0.1mm)}@page{size:A4;margin:0}}
`;

export function buildRpaHtml(f: UnifiedFreightRecord, o: RpaOptions): string {
  const pages = buildRpaPages(f, o);
  const legs = deliveryLegs(f);
  const c = o.company;
  const contratado = f.favorecidoPagamento || f.motoristaNome || '—';
  const emitido = o.emitidoEm.toLocaleString('pt-BR', { timeZone: 'America/Bahia', dateStyle: 'short', timeStyle: 'short' });
  const dataExtenso = o.emitidoEm.toLocaleDateString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: 'long', year: 'numeric' });
  const coletas = [{ cidadeUf: f.origemCidadeUf, endereco: f.enderecoColeta }, ...(f.multiStopColetas || [])];

  const page = (p: RpaPage, idx: number) => `
  <section class="page">
    <div class="band"></div>
    <header class="head">
      <div class="brand">
        ${c.logoUrl ? `<img src="${esc(c.logoUrl)}" alt="${esc(c.legalName)}"/>` : ''}
        <div>
          <h1>${esc(c.legalName)}</h1>
          <p>CNPJ ${esc(fmtCnpj(c.cnpj))}${c.ie ? ` · IE ${esc(c.ie)}` : ''}<br/>${esc(c.address)}<br/>${esc(c.phone)}</p>
        </div>
      </div>
      <div class="doc">
        <div class="kick">Recibo de Pagamento a Autônomo</div>
        <h2>RPA</h2>
        <span class="num">${esc(p.numero)}</span>
        <small>${esc(p.titulo)}${pages.length > 1 ? ` · ${idx + 1}/${pages.length}` : ''}<br/>Emitido em ${esc(emitido)}</small>
      </div>
    </header>

    <div class="grid2">
      <div class="card">
        <h3>Contratado (autônomo)</h3>
        <p class="big">${esc(contratado)}</p>
        <div class="kv">
          <span>CPF</span><b>${esc(fmtCpf(f.motoristaCpf))}</b>
          ${f.motoristaNome && f.favorecidoPagamento && f.favorecidoPagamento !== f.motoristaNome ? `<span>Motorista</span><b>${esc(f.motoristaNome)}</b>` : ''}
          <span>Telefone</span><b>${esc(f.motoristaTelefone || '—')}</b>
          <span>Veículo</span><b>${esc([f.placaVeiculo, f.placaCarreta].filter(Boolean).join(' · ') || '—')}</b>
          ${f.transportadorNome ? `<span>Transportador</span><b>${esc(f.transportadorNome)}</b>` : ''}
        </div>
      </div>
      <div class="card">
        <h3>Serviço de transporte</h3>
        <p class="big">Frete ${esc(f.protocol)}</p>
        <div class="kv">
          <span>Cliente</span><b>${esc(f.clienteNomeFantasia || f.cliente)}</b>
          <span>Carga</span><b>${esc(f.tipoCarga || '—')}${f.pesoKg ? ` · ${esc(f.pesoKg.toLocaleString('pt-BR'))} kg` : ''}${f.volumes ? ` · ${esc(f.volumes)} vol.` : ''}</b>
          <span>Coleta</span><b>${esc(dateBr(f.dataColetaIso))}${f.janelaColetaInicio ? ` às ${esc(f.janelaColetaInicio)}` : ''}</b>
          <span>Entrega prev.</span><b>${esc(dateBr(f.dataEntregaPrevistaIso))}</b>
          ${f.cteControle?.numero ? `<span>CT-e</span><b>${esc(f.cteControle.numero)}</b>` : ''}
          <span>Descarga</span><b>${f.cargaLivreDescarga === true ? 'Livre de descarga (cliente)' : f.cargaLivreDescarga === false ? 'Por conta da transportadora' : 'Não informado'}</b>
        </div>
      </div>
    </div>

    <div class="route">
      <h3>Rota completa · ${coletas.length} coleta(s) e ${legs.length} entrega(s)</h3>
      <ol class="stops">
        ${coletas.map((s, i) => `<li><em>Coleta ${i + 1}</em>${esc(s.cidadeUf || '—')}${s.endereco ? `<small>${esc(s.endereco)}</small>` : ''}</li>`).join('')}
        ${legs.map((l) => `<li class="ent${p.entregaFoco === l.ordem ? ' foco' : ''}"><em>Entrega ${l.ordem}</em>${esc(l.cidadeUf || '—')}${l.endereco ? `<small>${esc(l.endereco)}</small>` : ''}</li>`).join('')}
      </ol>
    </div>

    <table>
      <thead><tr><th>Discriminação dos valores</th><th>Valor</th></tr></thead>
      <tbody>
        ${p.linhas.length ? p.linhas.map((l) => `<tr><td>${esc(l.descricao)}${l.detalhe ? `<small>${esc(l.detalhe)}</small>` : ''}</td><td>${esc(brl(l.valorCentavos))}</td></tr>`).join('') : '<tr><td>Nenhum valor selecionado</td><td>—</td></tr>'}
      </tbody>
    </table>

    <div class="tot">
      <div class="ext">
        <span>Valor líquido por extenso</span>
        ${esc(reaisPorExtenso(p.liquidoCentavos))}
        ${f.chavePix || f.bancoPagamento ? `<span style="margin-top:8px">Dados para pagamento</span>${f.chavePix ? `PIX ${esc(f.tipoChavePix || '')}: <b>${esc(f.chavePix)}</b>` : ''}${f.bancoPagamento ? `<br/>Banco: ${esc(f.bancoPagamento)}` : ''}` : ''}
        ${f.condicoesPagamento ? `<span style="margin-top:8px">Condições</span>${esc(f.condicoesPagamento)}` : ''}
      </div>
      <div class="sum">
        <div><span>Valor bruto</span><b>${esc(brl(p.brutoCentavos))}</b></div>
        <div><span>Descontos${o.descontosDescricao && p.descontosCentavos ? ` (${esc(o.descontosDescricao)})` : ''}</span><b>− ${esc(brl(p.descontosCentavos))}</b></div>
        <div class="liq"><span>Valor líquido</span><b>${esc(brl(p.liquidoCentavos))}</b></div>
      </div>
    </div>

    <p class="decl">Recebi de <b>${esc(c.legalName)}</b>, CNPJ ${esc(fmtCnpj(c.cnpj))}, a importância líquida de <b>${esc(brl(p.liquidoCentavos))}</b> (${esc(reaisPorExtenso(p.liquidoCentavos))}), referente à prestação de serviço autônomo de transporte rodoviário de cargas do frete <b>${esc(f.protocol)}</b>, conforme a discriminação acima, dando plena e geral quitação dos valores descritos.</p>

    <div class="sign">
      <div>${esc(contratado)}<small>Contratado · CPF ${esc(fmtCpf(f.motoristaCpf))}</small></div>
      <div>${esc(c.legalName)}<small>Contratante · ${esc(o.emitidoPor)}</small></div>
    </div>

    <footer class="foot">
      <span>${esc(o.cidadeEmissao || 'Salvador/BA')}, ${esc(dataExtenso)}</span>
      <span>RODOVAR CONECTA · ${esc(p.numero)}</span>
    </footer>
  </section>`;

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"/><title>${esc(pages[0]?.numero || 'RPA')}</title><style>${RPA_CSS}</style></head><body>${pages.map(page).join('')}</body></html>`;
}
