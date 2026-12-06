// Relatório de entregas do cliente (com canhotos): abre uma página pronta para imprimir ou salvar em PDF.
// As imagens dos canhotos são baixadas com a sessão do usuário e embutidas no relatório.
import { getAuthHeaders } from '../../lib/serverApi';

type Row = {
  id: string;
  protocol: string;
  empresaMarca?: string;
  situacao: string;
  situacaoLabel: string;
  origem: string;
  destino: string;
  dataColetaIso: string;
  entregaPrevistaIso: string;
  entregaComprovadaEm: string;
  motorista: string;
  placa: string;
  tipoCarga: string;
  pesoKg: number;
  cte: string;
  valorCentavos: number | null;
};
type Canhoto = { id: string; fileName: string; mimeType: string; isImage: boolean; enviadoEm: string; enviadoPor: string; conferido: boolean; conferidoPor: string };

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const LOGOS: Record<string, string> = {
  RODOVAR: '/assets/aistudio/RODOVAR-LOGO-recortado.png',
  'RCK FLUX LOG LTDA': '/assets/aistudio/Logotipo_RCK_Amarelo_e_Preto__1__b43a3c12.png',
  'VL TRANSPORTES': '/assets/aistudio/image_a37f0512.png',
};

const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};
const fmtDateTime = (v?: string) => {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime()))
      return d.toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? fmtDate(v) : v;
};
const brl = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

async function toDataUrl(url: string, auth: boolean): Promise<string> {
  try {
    const r = await fetch(url, auth ? { headers: getAuthHeaders() } : undefined);
    if (!r.ok) return '';
    const blob = await r.blob();
    return await new Promise<string>((resolve) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ''));
      fr.onerror = () => resolve('');
      fr.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

export async function openDeliveryReport(opts: {
  win: Window;
  cliente: { nome: string; nomeFantasia?: string; cnpj?: string; contato?: string; telefone?: string; endereco?: string };
  fretes: Row[];
  periodoLabel: string;
  showValues: boolean;
  geradoPor: string;
  formatDoc: (v: string) => string;
}) {
  const { win, cliente, periodoLabel, showValues, geradoPor, formatDoc } = opts;
  const fretes = opts.fretes.filter((f) => f.situacao === 'CONCLUIDO' || !!f.entregaComprovadaEm);
  win.document.title = 'Gerando relatório…';
  win.document.body.innerHTML = '<p style="font:600 16px Inter,Arial,sans-serif;padding:32px;color:#334155">Gerando relatório de entregas, aguarde…</p>';

  const logoCache: Record<string, string> = {};
  const logoFor = async (brand?: string) => {
    const key = brand && LOGOS[brand] ? brand : 'RODOVAR';
    if (!(key in logoCache)) logoCache[key] = await toDataUrl(LOGOS[key], false);
    return logoCache[key];
  };
  const mainLogo = await logoFor('RODOVAR');

  const blocks: string[] = [];
  let totalCanhotos = 0;
  for (const f of fretes) {
    let canhotos: Canhoto[] = [];
    try {
      const r = await fetch(`/api/clientes/frete/${encodeURIComponent(f.id)}`, { headers: getAuthHeaders() });
      if (r.ok) canhotos = (await r.json()).canhotos || [];
    } catch {
      /* segue sem canhoto */
    }
    totalCanhotos += canhotos.length;
    const imgs: string[] = [];
    for (const c of canhotos) {
      const meta = `<div class="cmeta"><b>${esc(c.fileName)}</b><span>Anexado ${esc(fmtDateTime(c.enviadoEm))}${c.enviadoPor ? ` por ${esc(c.enviadoPor)}` : ''}</span>${c.conferido ? `<span class="ok">✔ Conferido${c.conferidoPor ? ` por ${esc(c.conferidoPor)}` : ''}</span>` : '<span class="warn">Aguardando conferência</span>'}</div>`;
      if (c.isImage) {
        const data = await toDataUrl(`/api/clientes/canhoto/${encodeURIComponent(f.id)}/${encodeURIComponent(c.id)}`, true);
        imgs.push(`<figure class="canhoto">${data ? `<img src="${data}" alt="Canhoto ${esc(f.protocol)}">` : '<div class="noimg">Imagem indisponível</div>'}${meta}</figure>`);
      } else {
        imgs.push(`<figure class="canhoto file"><div class="noimg">📄 Documento ${esc((c.mimeType || '').split('/')[1]?.toUpperCase() || 'arquivo')}<small>disponível no portal</small></div>${meta}</figure>`);
      }
    }
    const logo = await logoFor(f.empresaMarca);
    blocks.push(`
      <section class="frete">
        <header>
          <div class="fh-left">
            ${logo ? `<img class="flogo" src="${logo}" alt="${esc(f.empresaMarca || 'RODOVAR')}">` : ''}
            <div><h3>${esc(f.protocol)}</h3><p>${esc(f.origem)} → ${esc(f.destino)}</p></div>
          </div>
          <span class="badge">Entregue</span>
        </header>
        <div class="facts">
          <div><small>Coleta</small><b>${esc(fmtDate(f.dataColetaIso))}</b></div>
          <div><small>Entrega comprovada</small><b>${esc(fmtDateTime(f.entregaComprovadaEm))}</b></div>
          <div><small>Previsão</small><b>${esc(fmtDate(f.entregaPrevistaIso))}</b></div>
          <div><small>CT-e</small><b>${esc(f.cte || '—')}</b></div>
          <div><small>Motorista</small><b>${esc(f.motorista || '—')}</b></div>
          <div><small>Placa</small><b>${esc(f.placa || '—')}</b></div>
          <div><small>Carga</small><b>${esc(f.tipoCarga || '—')}${f.pesoKg ? ` · ${esc(f.pesoKg.toLocaleString('pt-BR'))} kg` : ''}</b></div>
          ${showValues && f.valorCentavos !== null ? `<div><small>Valor</small><b>${esc(brl(f.valorCentavos))}</b></div>` : ''}
        </div>
        <h4>Canhoto(s) de entrega</h4>
        ${imgs.length ? `<div class="canhotos">${imgs.join('')}</div>` : '<p class="muted">Canhoto ainda não anexado pelo Monitoramento.</p>'}
      </section>`);
  }

  const now = new Date();
  const geradoEm = now.toLocaleString('pt-BR', { timeZone: 'America/Bahia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', ' às');
  const nome = cliente.nomeFantasia || cliente.nome;
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Relatório de entregas — ${esc(nome)} — ${esc(fmtDate(now.toISOString()))}</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#eef1f5;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0f172a;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{max-width:900px;margin:0 auto;background:#fff;min-height:100vh}
.toolbar{position:sticky;top:0;z-index:5;display:flex;gap:8px;justify-content:flex-end;padding:10px 16px;background:#0b1015}
.toolbar button{border:0;border-radius:10px;padding:10px 16px;font:800 13px Inter,Arial;cursor:pointer}
.toolbar .p{background:#FFD400;color:#0b1015}.toolbar .c{background:#ffffff1a;color:#fff}
.hero{background:radial-gradient(120% 160% at 0% 0%,#1D2630 0%,#0B1015 60%,#05080B 100%);color:#fff;padding:26px 32px;position:relative}
.hero:after{content:"";position:absolute;left:0;right:0;bottom:0;height:4px;background:linear-gradient(90deg,#FFD400,#E9BE00)}
.hero-top{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.hero .logo{background:#fff;border-radius:12px;padding:8px 14px;height:54px;display:flex;align-items:center}.hero .logo img{height:36px}
.hero h1{margin:16px 0 2px;font-size:24px;letter-spacing:-.02em}.hero p{margin:0;color:#cbd5e1;font-size:13px}
.kicker{color:#FFD400;font-weight:900;font-size:11px;letter-spacing:.2em;text-transform:uppercase}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;padding:18px 32px;border-bottom:1px solid #e2e8f0;background:#f8fafc}
.meta div{font-size:12px}.meta small{display:block;color:#64748b;font-weight:700;text-transform:uppercase;font-size:10px;letter-spacing:.06em}.meta b{font-size:13px}
.kpis{display:flex;gap:10px;padding:16px 32px;flex-wrap:wrap}.kpis div{flex:1;min-width:120px;border:1px solid #e2e8f0;border-radius:14px;padding:10px 14px}.kpis b{display:block;font-size:22px}.kpis small{color:#64748b;font-weight:700;font-size:11px}
.content{padding:4px 32px 32px}
.frete{border:1px solid #e2e8f0;border-radius:18px;margin-top:18px;overflow:hidden;break-inside:avoid;page-break-inside:avoid}
.frete header{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;background:#f8fafc;border-bottom:1px solid #e2e8f0}
.fh-left{display:flex;align-items:center;gap:12px;min-width:0}.flogo{height:30px;max-width:120px;object-fit:contain;background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:3px 6px}
.frete h3{margin:0;font-size:17px}.frete header p{margin:2px 0 0;color:#475569;font-size:12.5px}
.badge{background:#dcfce7;color:#166534;border:1px solid #86efac;font-weight:900;font-size:11px;border-radius:999px;padding:4px 10px;white-space:nowrap}
.facts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:14px 18px}
.facts small{display:block;color:#64748b;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.05em}.facts b{font-size:12.5px;overflow-wrap:anywhere}
.frete h4{margin:0;padding:0 18px 8px;font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:#64748b}
.canhotos{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:0 18px 18px}
.canhoto{margin:0;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;background:#fff}
.canhoto img{display:block;width:100%;max-height:420px;object-fit:contain;background:#f1f5f9}
.noimg{display:grid;place-items:center;min-height:120px;background:#f1f5f9;color:#475569;font-weight:800;font-size:13px;text-align:center}.noimg small{display:block;font-weight:600;color:#94a3b8}
.cmeta{padding:8px 10px;font-size:11px;display:flex;flex-direction:column;gap:2px}.cmeta b{font-size:11.5px;overflow-wrap:anywhere}.cmeta span{color:#475569}.cmeta .ok{color:#15803d;font-weight:800}.cmeta .warn{color:#b45309;font-weight:800}
.muted{color:#64748b;font-size:12.5px;padding:0 18px 16px;margin:0}
.empty{padding:40px;text-align:center;color:#64748b}
footer.doc{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:16px 32px 28px;color:#64748b;font-size:11px;border-top:1px solid #e2e8f0}
@media (max-width:640px){.hero,.meta,.kpis,.content,footer.doc{padding-left:16px;padding-right:16px}.facts{grid-template-columns:repeat(2,minmax(0,1fr))}.canhotos{grid-template-columns:1fr}}
@media print{body{background:#fff}.toolbar{display:none}.page{max-width:none}@page{size:A4;margin:10mm}}
</style></head><body><div class="page">
<div class="toolbar"><button class="c" onclick="window.close()">Fechar</button><button class="p" onclick="window.print()">Imprimir / Salvar PDF</button></div>
<div class="hero"><div class="hero-top"><div class="logo">${mainLogo ? `<img src="${mainLogo}" alt="RODOVAR">` : '<b style="color:#0b1015">RODOVAR</b>'}</div><div style="text-align:right"><div class="kicker">Relatório de entregas</div><p>Gerado em ${esc(geradoEm)}</p></div></div>
<h1>${esc(nome)}</h1><p>${esc(cliente.nome !== nome ? cliente.nome + ' · ' : '')}${esc(cliente.cnpj ? formatDoc(cliente.cnpj) : 'CNPJ não informado')}</p></div>
<div class="meta">
<div><small>Período</small><b>${esc(periodoLabel)}</b></div>
<div><small>Contato</small><b>${esc(cliente.contato || '—')}</b></div>
<div><small>Telefone</small><b>${esc(cliente.telefone || '—')}</b></div>
<div><small>Emitido por</small><b>${esc(geradoPor)}</b></div>
</div>
<div class="kpis"><div><b>${fretes.length}</b><small>entregas no relatório</small></div><div><b>${totalCanhotos}</b><small>canhotos anexados</small></div><div><b>${fretes.filter((f) => !f.entregaComprovadaEm).length}</b><small>sem data comprovada</small></div></div>
<div class="content">${blocks.length ? blocks.join('') : '<div class="empty">Nenhuma entrega concluída no filtro escolhido.</div>'}</div>
<footer class="doc"><span>RODOVAR CONECTA · documento gerado pelo portal em ${esc(geradoEm)}</span><span>Uso interno e do cliente · conferir canhotos originais em caso de divergência</span></footer>
</div></body></html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
}
