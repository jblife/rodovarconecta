// Centro Logístico: janelas de entrada, saída, transferência, recebimento e ficha do volume.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, Camera, CheckCircle2, Clock3, Copy, FileText, Loader2, MapPin, Package, Plus, Printer, Search, Sparkles, Trash2, Truck, X } from 'lucide-react';
import { buildThermalLabelHtml } from '../../lib/thermalLabel';
import { getAuthHeaders } from '../../lib/serverApi';
import { LC_STATUS_LABEL, LC_UNITS, allPositions, lcLayout, lcUnit, otherUnit, suggestAddress, type LcUnitId } from '../../lib/logisticsCenter';
import { RADAR_STYLE, compressPhoto, horas, kg, lcReq, type LcDashboard, type LcFreightOption, type LcTransferRow, type LcVolumeRow } from './lcApi';

const input = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FFD400]';

export function Modal({ title, subtitle, icon, onClose, children, wide, footer }: { title: string; subtitle?: React.ReactNode; icon?: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 lc-fade" onClick={onClose}>
      <div className={`bg-[#F5F7FA] w-full ${wide ? 'sm:max-w-6xl' : 'sm:max-w-3xl'} max-h-[96dvh] sm:max-h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl shadow-2xl lc-rise`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <header className="relative shrink-0 px-5 sm:px-6 py-4 flex items-center gap-3 text-white bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.18),transparent_45%),linear-gradient(120deg,#07090c,#151b24)]">
          <span className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-[#FFD400] via-[#FFD400]/50 to-transparent" aria-hidden="true" />
          {icon && <span className="w-11 h-11 shrink-0 rounded-2xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center [&>svg]:!text-[#FFD400]">{icon}</span>}
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-black truncate">{title}</h2>
            {subtitle && <div className="text-xs text-slate-400 truncate">{subtitle}</div>}
          </div>
          <button type="button" onClick={onClose} className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-400 hover:text-white hover:bg-white/10" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </header>
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6 space-y-4">{children}</div>
        {footer && <footer className="shrink-0 bg-white border-t border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center gap-2">{footer}</footer>}
      </div>
    </div>
  );
}

/** Cartão branco com título pequeno — usado nas janelas do Centro Logístico. */
function Panel({ title, icon, right, children, className = '' }: { title: string; icon?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,.04)] p-4 ${className}`}>
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-[11px] font-black uppercase tracking-[0.14em] text-slate-500 flex items-center gap-1.5">{icon}{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

/** Foto protegida: busca com a sessão e mostra como imagem local. */
export function LcPhoto({ id, className = '' }: { id: string; className?: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let url = '';
    fetch(`/api/centro-logistico/fotos/${encodeURIComponent(id)}`, { credentials: 'include', headers: getAuthHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b) {
          url = URL.createObjectURL(b);
          setSrc(url);
        }
      })
      .catch(() => undefined);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  return src ? (
    <a href={src} target="_blank" rel="noreferrer"><img src={src} alt="Foto do registro" className={`object-cover rounded-lg border border-slate-200 ${className}`} /></a>
  ) : (
    <span className={`inline-block bg-slate-100 rounded-lg animate-pulse ${className}`} />
  );
}

function PhotoPicker({ photos, setPhotos, label = 'Fotos (até 6)' }: { photos: string[]; setPhotos: (p: string[]) => void; label?: string }) {
  const [busy, setBusy] = useState(false);
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const next = [...photos];
    for (const f of Array.from(files).slice(0, 6 - photos.length)) {
      try {
        next.push(await compressPhoto(f));
      } catch {
        /* ignora arquivo ilegível */
      }
    }
    setPhotos(next.slice(0, 6));
    setBusy(false);
  };
  return (
    <div>
      <p className="text-xs font-black text-slate-700 mb-1.5">{label}</p>
      <div className="flex flex-wrap gap-2">
        {photos.map((p, i) => (
          <span key={i} className="relative">
            <img src={p} alt="" className="w-20 h-20 object-cover rounded-xl border border-slate-200" />
            <button type="button" onClick={() => setPhotos(photos.filter((_, k) => k !== i))} className="absolute -top-1.5 -right-1.5 bg-white rounded-full border border-slate-300 p-0.5" aria-label="Remover foto"><X className="w-3 h-3" /></button>
          </span>
        ))}
        {photos.length < 6 && (
          <label className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 grid place-items-center text-slate-500 cursor-pointer hover:border-[#e9be00] hover:text-[#8a6a00]">
            {busy ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
            <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => void add(e.target.files)} />
          </label>
        )}
      </div>
    </div>
  );
}

/** Ruas do galpão onde o caminhão encosta para descarregar ou carregar. */
export const LC_RUAS = ['RUA A', 'RUA B', 'RUA C', 'RUA D'];

/** Campo com o nome em cima (mais fácil de entender do que só o texto de exemplo). */
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-black text-slate-700 mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-slate-500 mt-0.5">{hint}</span>}
    </label>
  );
}

function VehicleFields({ v, set }: { v: Record<string, string>; set: (k: string, val: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field label="Nome do motorista *">
        <input className={input} placeholder="Ex.: João da Silva" value={v.motorista || ''} onChange={(e) => set('motorista', e.target.value)} />
      </Field>
      <Field label="CPF ou CNH do motorista">
        <input className={input} placeholder="Só os números" value={v.motoristaDoc || ''} onChange={(e) => set('motoristaDoc', e.target.value)} />
      </Field>
      <Field label="Placa do caminhão *">
        <input className={input} placeholder="Ex.: ABC1D23" value={v.placa || ''} onChange={(e) => set('placa', e.target.value.toUpperCase())} />
      </Field>
      <Field label="Tipo de veículo">
        <input className={input} placeholder="Ex.: carreta baú, truck, van" value={v.veiculo || ''} onChange={(e) => set('veiculo', e.target.value)} />
      </Field>
      <Field label="Transportadora ou dono do caminhão">
        <input className={input} placeholder="Ex.: Transportes Silva" value={v.transportadora || ''} onChange={(e) => set('transportadora', e.target.value)} />
      </Field>
      <Field label="Rua onde o caminhão encostou">
        <select className={input} value={v.doca || ''} onChange={(e) => set('doca', e.target.value)}>
          <option value="">Escolha a rua…</option>
          {LC_RUAS.map((d) => <option key={d} value={d}>{d.replace('RUA', 'Rua')}</option>)}
        </select>
      </Field>
    </div>
  );
}

interface Item {
  key: string;
  freightId?: string;
  protocolo?: string;
  cliente: string;
  clienteDoc: string;
  descricao: string;
  quantidade: string;
  pesoKg: string;
  destino: string;
  origem: string;
  cte: string;
  nfe: string;
  endereco: string;
}
const emptyItem = (): Item => ({ key: Math.random().toString(36).slice(2), cliente: '', clienteDoc: '', descricao: '', quantidade: '1', pesoKg: '', destino: '', origem: '', cte: '', nfe: '', endereco: '' });

/** Entrada: veículo descarregou no galpão. Puxa cliente, CT-e, NF-e e destino do frete. */
export function EntradaModal({ unit, dash, onClose, onDone }: { unit: LcUnitId; dash: LcDashboard; onClose: () => void; onDone: (msg: string) => void }) {
  const [tipo, setTipo] = useState('COLETA');
  const [veh, setVeh] = useState<Record<string, string>>({});
  const [origem, setOrigem] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [obs, setObs] = useState('');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<LcFreightOption[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const occ = useMemo(() => Object.fromEntries(dash.layout.flatMap((z) => z.posicoes.map((p) => [p.id, p.volumes]))), [dash.layout]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      lcReq<{ rows: LcFreightOption[] }>(`/api/centro-logistico/fretes?q=${encodeURIComponent(q)}`).then((j) => setFound(j.rows)).catch(() => setFound([]));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const addFreight = (f: LcFreightOption) => {
    setItems((list) => [...list, { ...emptyItem(), freightId: f.id, protocolo: f.protocol, cliente: f.cliente, clienteDoc: f.clienteDoc, descricao: f.tipoCarga, quantidade: String(f.volumes || 1), pesoKg: String(f.pesoKg || ''), destino: f.destino, origem: f.origem, cte: f.cte, nfe: f.nfe }]);
    if (!veh.motorista && f.motorista) setVeh((v) => ({ ...v, motorista: f.motorista, placa: f.placa }));
    if (!origem) setOrigem(f.origem);
  };
  const upd = (key: string, k: keyof Item, val: string) => setItems((list) => list.map((i) => (i.key === key ? { ...i, [k]: val } : i)));

  const submit = async () => {
    setError('');
    if (!veh.motorista?.trim() || !veh.placa?.trim()) return setError('Informe motorista e placa.');
    if (!items.length) return setError('Adicione pelo menos uma mercadoria.');
    setBusy(true);
    try {
      const r = await lcReq<{ volumes: LcVolumeRow[] }>('/api/centro-logistico/entrada', {
        unidade: unit,
        tipo,
        ...veh,
        origem,
        observacao: obs,
        fotos: photos,
        volumes: items.map((i) => ({ ...i, quantidade: Number(i.quantidade) || 1, pesoKg: Number(String(i.pesoKg).replace(',', '.')) || 0 })),
      });
      onDone(`Entrada registrada: ${r.volumes.map((v) => `${v.codigo} → ${v.endereco || 'recebimento'}`).join(', ')}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao registrar a entrada.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal wide title={`Registrar entrada — ${lcUnit(unit).nome}`} icon={<ArrowDownToLine className="w-5 h-5 text-emerald-600" />} onClose={onClose}>
      <p className="text-xs text-slate-600 bg-[#fffbea] border border-[#f5e08a] rounded-xl px-3 py-2">
        Use esta tela sempre que <b>chegar mercadoria no galpão</b>. São 3 passos: quem trouxe, o que chegou e as fotos. No fim, clique em <b>Confirmar entrada</b>.
      </p>
      <section className="space-y-2">
        <h3 className="text-sm font-black text-slate-900">Como a mercadoria chegou?</h3>
        <div className="flex flex-wrap gap-2">
          {[['COLETA', 'Motorista trouxe da coleta'], ['CLIENTE_ENTREGOU', 'Cliente veio deixar'], ['TRANSFERENCIA', 'Chegou de outra filial'], ['DEVOLUCAO', 'Voltou (devolução)']].map(([v, l]) => (
            <button key={v} type="button" onClick={() => setTipo(v)} className={`px-3 py-1.5 rounded-xl text-xs font-black border ${tipo === v ? 'bg-slate-900 text-[#FFD400] border-slate-900' : 'bg-white border-slate-300 text-slate-700'}`}>{l}</button>
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-black text-slate-900">1. Quem trouxe a carga</h3>
        <VehicleFields v={veh} set={(k, val) => setVeh((p) => ({ ...p, [k]: val }))} />
        <Field label="De onde veio a carga?">
          <input className={input} placeholder="Ex.: Feira de Santana/BA ou nome do cliente" value={origem} onChange={(e) => setOrigem(e.target.value)} />
        </Field>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-black text-slate-900">2. O que chegou</h3>
        <p className="text-[11px] text-slate-500">Procure o frete pelo número (RDV), nome do cliente, CT-e, placa ou cidade e toque no <b>+</b>. Cliente, CT-e, nota e destino já vêm preenchidos.</p>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
          <input className={`${input} pl-9`} placeholder="Ex.: RDV-012, Ambev, CT-e 8101 ou Recife" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {found.length > 0 && (
          <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
            {found.slice(0, 8).map((f) => (
              <button key={f.id} type="button" onClick={() => addFreight(f)} className="w-full text-left px-3 py-2 text-xs hover:bg-[#fffbea] flex items-center gap-2">
                <Plus className="w-3.5 h-3.5 text-[#8a6a00]" />
                <b className="font-mono text-[#B8860B]">{f.protocol}</b> <b>{f.cliente}</b>
                <span className="text-slate-500">{f.origem} → {f.destino}{f.cte ? ` · CT-e ${f.cte}` : ''}</span>
              </button>
            ))}
          </div>
        )}
        {items.map((i) => (
          <div key={i.key} className="rounded-2xl border border-slate-200 p-3 space-y-2 bg-slate-50/60">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black text-slate-800">{i.protocolo ? <><span className="font-mono text-[#B8860B]">{i.protocolo}</span> · ligada ao frete</> : 'Mercadoria sem frete no sistema'}</p>
              <button type="button" onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))} className="text-red-600" aria-label="Remover mercadoria"><Trash2 className="w-4 h-4" /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Cliente *"><input className={input} placeholder="Nome do cliente" value={i.cliente} onChange={(e) => upd(i.key, 'cliente', e.target.value)} /></Field>
              <Field label="CNPJ ou CPF do cliente"><input className={input} placeholder="Só os números" value={i.clienteDoc} onChange={(e) => upd(i.key, 'clienteDoc', e.target.value)} /></Field>
              <Field label="Vai para qual cidade? *"><input className={input} placeholder="Ex.: Recife/PE" value={i.destino} onChange={(e) => upd(i.key, 'destino', e.target.value)} /></Field>
              <Field label="O que é a mercadoria?"><input className={input} placeholder="Ex.: caixas de tecido" value={i.descricao} onChange={(e) => upd(i.key, 'descricao', e.target.value)} /></Field>
              <Field label="Quantos volumes?"><input className={input} placeholder="Ex.: 10" value={i.quantidade} onChange={(e) => upd(i.key, 'quantidade', e.target.value)} inputMode="numeric" /></Field>
              <Field label="Peso total (kg)"><input className={input} placeholder="Ex.: 350" value={i.pesoKg} onChange={(e) => upd(i.key, 'pesoKg', e.target.value)} inputMode="decimal" /></Field>
              <Field label="Número do CT-e"><input className={input} placeholder="Se tiver" value={i.cte} onChange={(e) => upd(i.key, 'cte', e.target.value)} /></Field>
              <Field label="Número da nota (NF-e)"><input className={input} placeholder="Se tiver" value={i.nfe} onChange={(e) => upd(i.key, 'nfe', e.target.value)} /></Field>
            </div>
            <p className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1">
              <MapPin className="w-3 h-3" /> Onde guardar no galpão (o sistema escolhe pela cidade de destino): <b className="font-mono">{i.destino ? suggestAddress(unit, i.destino, occ) : 'informe a cidade'}</b>
              <select className="ml-2 px-2 py-1 rounded-lg border border-slate-300 text-[11px]" value={i.endereco} onChange={(e) => upd(i.key, 'endereco', e.target.value)}>
                <option value="">Deixar o sistema escolher</option>
                {allPositions(unit).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </p>
          </div>
        ))}
        <button type="button" onClick={() => setItems((l) => [...l, emptyItem()])} className="px-3 py-1.5 rounded-xl border border-dashed border-slate-400 text-xs font-bold inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Mercadoria sem frete no sistema</button>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-black text-slate-900">3. Fotos e observações</h3>
        <PhotoPicker photos={photos} setPhotos={setPhotos} label="Tire fotos do caminhão, da carga, do lacre e da nota (até 6)" />
        <Field label="Alguma observação?">
          <textarea className={input} rows={2} placeholder="Ex.: lacre rompido, caixa amassada, faltou volume" value={obs} onChange={(e) => setObs(e.target.value)} />
        </Field>
      </section>
      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold">Cancelar</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-60">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Confirmar entrada ({items.length})</button>
      </div>
    </Modal>
  );
}

function VolumePicker({ volumes, sel, setSel, filter }: { volumes: LcVolumeRow[]; sel: string[]; setSel: (s: string[]) => void; filter?: (v: LcVolumeRow) => boolean }) {
  const [q, setQ] = useState('');
  const list = volumes.filter((v) => (!filter || filter(v)) && (!q || [v.codigo, v.cliente, v.destino, v.cte, v.protocolo, v.endereco].join(' ').toLowerCase().includes(q.toLowerCase())));
  const allOn = list.length > 0 && list.every((v) => sel.includes(v.id));
  const toggleAll = () => setSel(allOn ? sel.filter((id) => !list.some((v) => v.id === id)) : [...new Set([...sel, ...list.map((v) => v.id)])]);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input className={`${input} pl-9`} placeholder="Código, cliente, destino, CT-e, endereço…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button type="button" onClick={toggleAll} disabled={!list.length} className="px-3 rounded-xl border border-slate-300 bg-white text-xs font-bold whitespace-nowrap disabled:opacity-40">{allOn ? 'Limpar' : `Marcar ${q ? 'filtrados' : 'todos'}`}</button>
      </div>
      <div className="max-h-[340px] overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
        {list.length === 0 && <p className="text-xs text-slate-500 p-4 text-center">Nenhum volume disponível{q ? ' com esse filtro' : ''}.</p>}
        {list.map((v) => {
          const on = sel.includes(v.id);
          return (
            <label key={v.id} className={`flex items-center gap-3 px-3 py-2.5 text-xs cursor-pointer transition ${on ? 'bg-[#fffbea]' : 'hover:bg-slate-50'}`}>
              <input type="checkbox" checked={on} onChange={() => setSel(on ? sel.filter((x) => x !== v.id) : [...sel, v.id])} className="w-4 h-4 accent-[#c49a00]" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><b className="font-mono text-slate-900">{v.codigo}</b>{v.radar && v.radar !== 'ok' && <span className={`px-1.5 rounded text-[10px] font-black ${RADAR_STYLE[v.radar].chip}`}>{horas(v.permanenciaHoras)}</span>}</span>
                <span className="block truncate text-slate-600">{v.cliente} → <b className="text-slate-900">{v.destino}</b></span>
              </span>
              <span className="text-right shrink-0">
                <span className="block font-mono font-black text-slate-800">{v.endereco || '—'}</span>
                <span className="block text-slate-500">{kg(v.pesoKg)}</span>
              </span>
            </label>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-600">{sel.length} volume(s) selecionado(s) · {kg(volumes.filter((v) => sel.includes(v.id)).reduce((n, v) => n + v.pesoKg, 0))}</p>
    </div>
  );
}

/** Saída: veículo carregou e saiu do galpão. */
export function SaidaModal({ unit, dash, preselected, onClose, onDone }: { unit: LcUnitId; dash: LcDashboard; preselected: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [sel, setSel] = useState<string[]>(preselected);
  const [veh, setVeh] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('rodovar:lc:ultimo-veiculo-saida') || '{}');
    } catch {
      return {};
    }
  });
  const [destino, setDestino] = useState('');
  const [motivo, setMotivo] = useState('ENTREGA');
  const [photos, setPhotos] = useState<string[]>([]);
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chosen = dash.volumes.filter((v) => sel.includes(v.id));
  const pesoTotal = chosen.reduce((n, v) => n + v.pesoKg, 0);
  const volTotal = chosen.reduce((n, v) => n + (v.quantidade || 1), 0);
  const destinos = [...new Set(chosen.map((v) => v.destino).filter(Boolean))];
  const clientes = [...new Set(chosen.map((v) => v.cliente).filter(Boolean))];
  const motivos: [string, string, string][] = [['ENTREGA', 'Entrega ao cliente', 'Vai direto para o destinatário'], ['REDESPACHO', 'Redespacho', 'Segue com parceiro'], ['DEVOLUCAO', 'Devolução', 'Volta ao remetente']];
  const missing = [!sel.length && 'volumes', !veh.motorista?.trim() && 'motorista', !veh.placa?.trim() && 'placa'].filter(Boolean) as string[];
  const submit = async () => {
    setError('');
    if (missing.length) return setError(`Falta informar: ${missing.join(', ')}.`);
    setBusy(true);
    try {
      await lcReq('/api/centro-logistico/saida', { volumeIds: sel, ...veh, destino: destino || (destinos.length === 1 ? destinos[0] : ''), motivo, fotos: photos, observacao: obs });
      try {
        localStorage.setItem('rodovar:lc:ultimo-veiculo-saida', JSON.stringify({ transportadora: veh.transportadora || '', veiculo: veh.veiculo || '' }));
      } catch {
        /* sem armazenamento local */
      }
      onDone(`Saída registrada: ${sel.length} volume(s) no veículo ${veh.placa}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao registrar a saída.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      wide
      title={`Registrar saída — ${lcUnit(unit).nome}`}
      subtitle="Escolha os volumes que subiram no caminhão, informe quem levou e confirme."
      icon={<ArrowUpFromLine className="w-5 h-5" />}
      onClose={onClose}
      footer={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs mr-auto">
            <span className="px-2.5 py-1 rounded-full bg-slate-900 text-[#FFD400] font-black tabular-nums">{sel.length} volume(s)</span>
            <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-bold tabular-nums">{volTotal} vol · {kg(pesoTotal)}</span>
            {missing.length > 0 ? <span className="text-amber-700 font-bold">Falta: {missing.join(', ')}</span> : <span className="text-emerald-700 font-bold inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> Pronto para registrar</span>}
          </div>
          <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-bold">Cancelar</button>
          <button type="button" disabled={busy} onClick={() => void submit()} className="px-5 py-2.5 rounded-xl bg-[#FFD400] text-slate-950 text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-60 hover:brightness-105">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpFromLine className="w-4 h-4" />} Registrar saída</button>
        </>
      }
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <Panel title="1 · Volumes no caminhão" icon={<Package className="w-3.5 h-3.5" />} right={<span className="text-[11px] font-bold text-slate-500">{dash.volumes.filter((v) => v.status !== 'AVARIADO').length} disponíveis</span>}>
          <VolumePicker volumes={dash.volumes} sel={sel} setSel={setSel} filter={(v) => v.status !== 'AVARIADO'} />
          {chosen.length > 0 && (
            <div className="mt-3 rounded-xl bg-[#fffbea] border border-[#f5e08a] px-3 py-2 text-[11px] text-slate-700">
              <b>Resumo:</b> {clientes.length} cliente(s) · destino{destinos.length > 1 ? 's' : ''}: <b>{destinos.join(', ') || '—'}</b>
            </div>
          )}
        </Panel>
        <div className="space-y-4">
          <Panel title="2 · Quem levou" icon={<Truck className="w-3.5 h-3.5" />}>
            <VehicleFields v={veh} set={(k, val) => setVeh((p) => ({ ...p, [k]: val }))} />
          </Panel>
          <Panel title="3 · Para onde e por quê" icon={<MapPin className="w-3.5 h-3.5" />}>
            <div className="grid grid-cols-3 gap-2">
              {motivos.map(([v, t, h]) => (
                <button key={v} type="button" aria-pressed={motivo === v} onClick={() => setMotivo(v)} className={`rounded-xl border px-3 py-2 text-left transition ${motivo === v ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white hover:border-slate-400'}`}>
                  <b className={`block text-xs ${motivo === v ? 'text-[#FFD400]' : 'text-slate-900'}`}>{t}</b>
                  <span className={`block text-[10px] ${motivo === v ? 'text-slate-300' : 'text-slate-500'}`}>{h}</span>
                </button>
              ))}
            </div>
            <Field label="Destino da viagem" hint={destinos.length === 1 ? `Se ficar vazio, usa ${destinos[0]} (destino dos volumes).` : 'Se ficar vazio, cada volume usa o próprio destino.'}>
              <input className={`${input} mt-2`} placeholder={destinos.length === 1 ? destinos[0] : 'Ex.: Maceió/AL'} value={destino} onChange={(e) => setDestino(e.target.value)} />
            </Field>
          </Panel>
          <Panel title="4 · Fotos e observações" icon={<Camera className="w-3.5 h-3.5" />}>
            <PhotoPicker photos={photos} setPhotos={setPhotos} label="Carga, lacre e placa (até 6)" />
            <textarea className={`${input} mt-3`} rows={2} placeholder="Observações (lacre nº, conferente…)" value={obs} onChange={(e) => setObs(e.target.value)} />
          </Panel>
        </div>
      </div>
      {error && <p role="alert" className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
    </Modal>
  );
}

/** Transferência para a outra unidade (romaneio). */
export function TransferModal({ unit, dash, preselected, onClose, onDone }: { unit: LcUnitId; dash: LcDashboard; preselected: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const dest = otherUnit(unit);
  const [sel, setSel] = useState<string[]>(preselected);
  const [veh, setVeh] = useState<Record<string, string>>({});
  const [prev, setPrev] = useState(() => new Date(Date.now() + 40 * 3600_000 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16));
  const [photos, setPhotos] = useState<string[]>([]);
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setError('');
    if (!sel.length) return setError('Selecione os volumes.');
    if (!veh.motorista?.trim() || !veh.placa?.trim()) return setError('Informe motorista e placa.');
    setBusy(true);
    try {
      const r = await lcReq<{ transferencia: { codigo: string } }>('/api/centro-logistico/transferencias', { volumeIds: sel, ...veh, previsaoChegadaIso: new Date(prev).toISOString(), fotos: photos, observacao: obs });
      onDone(`${r.transferencia.codigo} criada: ${sel.length} volume(s) a caminho de ${dest.nome}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao criar a transferência.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal wide title={`Transferência ${lcUnit(unit).cidadeUf} → ${dest.cidadeUf}`} icon={<ArrowRightLeft className="w-5 h-5 text-violet-600" />} onClose={onClose}>
      <p className="text-xs text-slate-600">Dica: a zona <b>TRF</b> do mapa guarda o que já está separado para {dest.nome}.</p>
      <VolumePicker volumes={dash.volumes} sel={sel} setSel={setSel} filter={(v) => v.status !== 'AVARIADO'} />
      <h3 className="text-sm font-black text-slate-900">Veículo da transferência</h3>
      <VehicleFields v={veh} set={(k, val) => setVeh((p) => ({ ...p, [k]: val }))} />
      <label className="block text-xs font-bold text-slate-700">Previsão de chegada em {dest.cidadeUf}<input type="datetime-local" className={`${input} mt-1`} value={prev} onChange={(e) => setPrev(e.target.value)} /></label>
      <PhotoPicker photos={photos} setPhotos={setPhotos} label="Fotos do carregamento e do lacre" />
      <textarea className={input} rows={2} placeholder="Observações (lacre nº, etc.)" value={obs} onChange={(e) => setObs(e.target.value)} />
      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold">Cancelar</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="px-4 py-2 rounded-xl bg-violet-600 text-white text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-60">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRightLeft className="w-4 h-4" />} Enviar transferência</button>
      </div>
    </Modal>
  );
}

/** Recebimento da transferência com conferência volume a volume (ok / avariado / falta). */
export function ReceberModal({ t, onClose, onDone }: { t: LcTransferRow; onClose: () => void; onDone: (msg: string) => void }) {
  const [state, setState] = useState<Record<string, 'OK' | 'AVARIA' | 'FALTA'>>(() => Object.fromEntries(t.volumes.map((v) => [v.id, 'OK'])));
  const [desc, setDesc] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [obs, setObs] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const counts = Object.values(state).reduce((a, s) => ({ ...a, [s]: (a[s] || 0) + 1 }), {} as Record<string, number>);
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      await lcReq(`/api/centro-logistico/transferencias/${t.id}/receber`, {
        recebidos: Object.keys(state).filter((id) => state[id] === 'OK'),
        avariados: Object.keys(state).filter((id) => state[id] === 'AVARIA'),
        descricaoAvaria: desc,
        fotos: photos,
        observacao: obs,
      });
      onDone(`${t.codigo} recebida: ${counts.OK || 0} ok, ${counts.AVARIA || 0} avariado(s), ${counts.FALTA || 0} falta(s).`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao receber.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Conferir chegada — ${t.codigo}`} icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />} onClose={onClose}>
      <p className="text-xs text-slate-600">Veículo <b>{t.placa}</b> · motorista {t.motorista} · saiu {t.saidaEmFormatado}. Marque cada volume conforme chegou.</p>
      <div className="rounded-xl border border-slate-200 divide-y divide-slate-100">
        {t.volumes.map((v) => (
          <div key={v.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
            <b className="font-mono">{v.codigo}</b>
            <span className="flex-1 min-w-[140px] truncate">{v.cliente} → {v.destino}</span>
            {(['OK', 'AVARIA', 'FALTA'] as const).map((s) => (
              <button key={s} type="button" onClick={() => setState((p) => ({ ...p, [v.id]: s }))} className={`px-2 py-1 rounded-lg font-black border ${state[v.id] === s ? (s === 'OK' ? 'bg-emerald-600 text-white border-emerald-600' : s === 'AVARIA' ? 'bg-amber-500 text-white border-amber-500' : 'bg-red-600 text-white border-red-600') : 'bg-white border-slate-300 text-slate-600'}`}>{s === 'OK' ? 'Chegou' : s === 'AVARIA' ? 'Avariado' : 'Falta'}</button>
            ))}
          </div>
        ))}
      </div>
      {(counts.AVARIA || 0) > 0 && <input className={input} placeholder="Descreva a avaria" value={desc} onChange={(e) => setDesc(e.target.value)} />}
      <PhotoPicker photos={photos} setPhotos={setPhotos} label="Fotos da chegada (lacre, carga)" />
      <textarea className={input} rows={2} placeholder="Observações" value={obs} onChange={(e) => setObs(e.target.value)} />
      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold">Cancelar</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-60">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />} Confirmar recebimento</button>
      </div>
    </Modal>
  );
}

/** Etiqueta térmica 100 × 150 mm do volume (uma ou uma por volume). */
export function printLabel(v: LcVolumeRow, copias: 'uma' | 'todas' = 'uma') {
  const w = window.open('', '_blank', 'width=520,height=820');
  if (!w) return false;
  w.document.write(buildThermalLabelHtml({ ...v, unidadeNome: lcUnit(v.unidade).nome }, { copias }));
  w.document.close();
  return true;
}

function InfoItem({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">{label}</span>
      <span className={`block text-sm font-bold text-slate-900 break-words ${mono ? 'font-mono' : ''}`}>{value || '—'}</span>
    </div>
  );
}

/** Mapa para escolher a nova posição: ruas e áreas com ocupação ao vivo e a posição recomendada. */
function PositionPicker({ unit, current, suggested, layout, value, onPick }: { unit: LcUnitId; current: string; suggested: string; layout?: LcDashboard['layout']; value: string; onPick: (p: string) => void }) {
  const zones = useMemo(() => {
    const live = new Map((layout || []).flatMap((z) => z.posicoes.map((p) => [p.id, p.volumes] as const)));
    return lcLayout(unit).map((z) => {
      let shown = z.posicoes;
      if (z.posicoes.length > 12) {
        let last = 3;
        z.posicoes.forEach((p, i) => { if ((live.get(p) || 0) > 0) last = i; });
        shown = z.posicoes.slice(0, Math.min(z.posicoes.length, last + 3));
      }
      return { ...z, shown, live };
    });
  }, [unit, layout]);
  const tone: Record<string, string> = {
    RECEBIMENTO: 'from-sky-500/15 to-sky-500/5 border-sky-200',
    ARMAZENAGEM: 'from-slate-500/10 to-slate-500/5 border-slate-200',
    TRANSFERENCIA: 'from-violet-500/15 to-violet-500/5 border-violet-200',
    AVARIAS: 'from-red-500/15 to-red-500/5 border-red-200',
    EXPEDICAO: 'from-amber-400/25 to-amber-400/5 border-amber-200',
  };
  return (
    <div ref={(el) => { if (el && !el.dataset.shown) { el.dataset.shown = "1"; requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "start" })); } }} className="mt-3 scroll-mt-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-[0_10px_30px_-18px_rgba(15,23,42,.5)]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">Toque na nova posição</p>
        <div className="flex flex-wrap gap-2 text-[10px] font-bold text-slate-500">
          <span className="inline-flex items-center gap-1"><i className="w-3 h-3 rounded bg-white border border-slate-300" /> livre</span>
          <span className="inline-flex items-center gap-1"><i className="w-3 h-3 rounded bg-slate-200" /> ocupada</span>
          <span className="inline-flex items-center gap-1"><i className="w-3 h-3 rounded bg-[#FFD400]" /> recomendada</span>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {zones.map((z) => (
          <div key={z.id} className={`rounded-xl border bg-gradient-to-br p-2 ${tone[z.tipo] || tone.ARMAZENAGEM} ${z.tipo === 'ARMAZENAGEM' ? 'sm:col-span-2' : ''}`}>
            <div className="flex items-baseline justify-between gap-2 mb-1.5">
              <p className="text-[11px] font-black text-slate-900">{z.nome}</p>
              <p className="text-[10px] text-slate-500 truncate">{z.descricao}</p>
            </div>
            <div className={`grid gap-1 ${z.tipo === 'ARMAZENAGEM' ? 'grid-cols-6 sm:grid-cols-12' : 'grid-cols-4 sm:grid-cols-6'}`}>
              {z.shown.map((p) => {
                const n = z.live.get(p) || 0;
                const isCur = p === current;
                const isSel = p === value;
                const isRec = p === suggested && !isCur;
                return (
                  <button
                    key={p}
                    type="button"
                    disabled={isCur}
                    onClick={() => onPick(p)}
                    title={`${p}${n ? ` · ${n} volume(s)` : ' · livre'}${isRec ? ' · recomendada' : ''}`}
                    className={`relative h-9 rounded-lg border text-[10px] font-black font-mono transition ${
                      isSel ? 'bg-slate-900 border-slate-900 text-[#FFD400] ring-2 ring-[#FFD400]/60 scale-105'
                      : isCur ? 'bg-slate-100 border-dashed border-slate-300 text-slate-400 cursor-default'
                      : isRec ? 'bg-[#FFD400] border-[#e0b800] text-slate-950 hover:brightness-95'
                      : n ? 'bg-slate-200 border-slate-300 text-slate-700 hover:bg-slate-300'
                      : 'bg-white border-slate-300 text-slate-600 hover:border-slate-900 hover:text-slate-900'
                    }`}
                  >
                    {p.replace(/^[A-Z]+-/, '')}
                    {n > 0 && <span className="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-slate-900 text-white text-[8px] leading-[14px]">{n}</span>}
                    {isRec && <Sparkles className="absolute -top-1 -left-1 w-3 h-3 text-slate-900" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Atual: <b className="font-mono">{current || 'REC'}</b>{value && <> → nova: <b className="font-mono text-slate-900">{value}</b>. Toque em <b>Mover</b> para confirmar.</>}</p>
    </div>
  );
}

/** Ficha do volume: dados, histórico com fotos, mover, avaria, etiqueta. */
export function VolumeDrawer({ id, layout, onClose, onChanged, readOnly = false }: { id: string; layout?: LcDashboard['layout']; onClose: () => void; onChanged: () => void; readOnly?: boolean }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [data, setData] = useState<{ row: LcVolumeRow; entrada?: any; saida?: any; transferencia?: any } | null>(null);
  const [pos, setPos] = useState('');
  const [aDesc, setADesc] = useState('');
  const [aPhotos, setAPhotos] = useState<string[]>([]);
  const [showAvaria, setShowAvaria] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const load = () => lcReq<any>(`/api/centro-logistico/volumes/${encodeURIComponent(id)}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, [id]);
  const act = async (url: string, body: unknown, msg: string) => {
    setBusy(true);
    setError('');
    setOk('');
    try {
      await lcReq(url, body);
      await load();
      onChanged();
      setShowAvaria(false);
      setPickerOpen(false);
      setPos('');
      setADesc('');
      setAPhotos([]);
      setOk(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha.');
    } finally {
      setBusy(false);
    }
  };
  const v = data?.row;
  // Modo consulta (Expedição e Comercial): vê tudo, mas não move nem registra avaria
  const editable = !readOnly && v && ['RECEBIDO', 'ARMAZENADO', 'SEPARADO', 'AVARIADO'].includes(v.status);
  const sugestao = v ? suggestAddress(v.unidade, v.destino, {}) : '';
  const copy = async () => {
    if (!v) return;
    try {
      await navigator.clipboard.writeText(v.codigo);
      setOk('Código copiado.');
    } catch {
      setError('Não foi possível copiar.');
    }
  };
  return (
    <Modal
      title={v ? `Volume ${v.codigo}` : 'Volume'}
      subtitle={v ? `${v.cliente} · ${v.origem} → ${v.destino}` : 'Carregando…'}
      icon={<MapPin className="w-5 h-5" />}
      onClose={onClose}
      footer={
        v && (
          <>
            <button type="button" onClick={() => void copy()} className="mr-auto px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold inline-flex items-center gap-1.5"><Copy className="w-3.5 h-3.5" /> Copiar código</button>
            {v.quantidade > 1 && <button type="button" onClick={() => printLabel(v, 'todas') || setError('Libere as janelas pop-up para imprimir.')} className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold inline-flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> {v.quantidade} etiquetas (1 por volume)</button>}
            <button type="button" onClick={() => printLabel(v, 'uma') || setError('Libere as janelas pop-up para imprimir.')} className="px-4 py-2.5 rounded-xl bg-[#FFD400] text-slate-950 text-xs font-black inline-flex items-center gap-1.5 hover:brightness-105"><Printer className="w-4 h-4" /> Etiqueta 10 × 15 cm</button>
          </>
        )
      }
    >
      {!v ? (
        <p className="text-sm text-slate-500 p-6 text-center"><Loader2 className="inline w-4 h-4 animate-spin" /> Carregando…</p>
      ) : (
        <>
          <section className="rounded-2xl bg-white border border-slate-200 p-4 grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] items-center">
            <div className="rounded-2xl bg-slate-950 text-white px-5 py-3 text-center min-w-[150px]">
              <span className="block text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">Endereço</span>
              <span className="block font-mono text-3xl font-black text-[#FFD400] leading-tight">{v.endereco || 'REC'}</span>
              <span className="block text-[10px] text-slate-400">{lcUnit(v.unidade).nome}</span>
            </div>
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black px-2.5 py-1 rounded-full bg-slate-900 text-[#FFD400]">{LC_STATUS_LABEL[v.status]}</span>
                {v.radar && <span className={`text-xs font-black px-2.5 py-1 rounded-full ${RADAR_STYLE[v.radar].chip}`}>No galpão há {horas(v.permanenciaHoras)}</span>}
                {v.avaria && <span className="text-xs font-black px-2.5 py-1 rounded-full bg-red-100 text-red-800 inline-flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Avariado</span>}
              </div>
              <p className="text-2xl font-black text-slate-900 leading-tight truncate">{v.destino}</p>
              <p className="text-xs text-slate-500">{v.quantidade} vol · {kg(v.pesoKg)} · {v.descricao || 'mercadoria'}</p>
              {editable && sugestao && sugestao !== v.endereco && <p className="text-[11px] text-slate-600 flex items-center gap-1"><Sparkles className="w-3.5 h-3.5 text-[#c49a00]" /> Posição recomendada para {v.destino}: <b className="font-mono">{sugestao}</b></p>}
            </div>
          </section>

          {ok && <p role="status" className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" /> {ok}</p>}
          {error && <p role="alert" className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}

          {editable && (
            <Panel title="Ações" icon={<ArrowRightLeft className="w-3.5 h-3.5" />}>
              <div className="flex flex-wrap items-center gap-2">
<button type="button" onClick={() => setPickerOpen((o) => !o)} aria-expanded={pickerOpen} className={`px-3.5 py-2.5 rounded-xl border text-xs font-black inline-flex items-center gap-2 min-w-[170px] justify-between transition ${pickerOpen ? 'border-slate-900 bg-slate-900 text-[#FFD400]' : 'border-slate-300 bg-white text-slate-800 hover:border-slate-400'}`}>
                  <span className="inline-flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5" /> {pos ? <>Destino: <b className="font-mono">{pos}</b></> : 'Escolher posição'}</span>
                  <span className="text-[10px] opacity-70">{pickerOpen ? 'fechar' : 'mapa'}</span>
                </button>
                <button type="button" disabled={!pos || busy} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/endereco`, { endereco: pos }, `Movido para ${pos}.`)} className="px-4 py-2.5 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black disabled:opacity-40">Mover</button>
                <button type="button" disabled={busy || v.endereco === 'DOCA-1'} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/endereco`, { endereco: 'DOCA-1' }, 'Separado na DOCA-1 para carregar.')} className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"><Truck className="w-3.5 h-3.5" /> Separar para carregar</button>
                {v.status !== 'AVARIADO' && <button type="button" onClick={() => setShowAvaria((s) => !s)} className={`px-3 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${showAvaria ? 'border-red-600 bg-red-600 text-white' : 'border-red-200 bg-white text-red-700'}`}><AlertTriangle className="w-3.5 h-3.5" /> Registrar avaria</button>}
              </div>
              {pickerOpen && (
                <PositionPicker
                  unit={v.unidade}
                  current={v.endereco}
                  suggested={sugestao}
                  layout={layout}
                  value={pos}
                  onPick={(p) => setPos(p)}
                />
              )}
              {showAvaria && (
                <div className="mt-3 rounded-2xl border border-red-200 bg-red-50/60 p-3 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {['Caixa amassada', 'Molhada', 'Embalagem rasgada', 'Lacre rompido', 'Falta item'].map((t) => (
                      <button key={t} type="button" onClick={() => setADesc((d) => (d ? `${d}, ${t.toLowerCase()}` : t))} className="px-2.5 py-1 rounded-full bg-white border border-red-200 text-[11px] font-bold text-red-800 hover:bg-red-100">+ {t}</button>
                    ))}
                  </div>
                  <input className={input} placeholder="O que aconteceu?" value={aDesc} onChange={(e) => setADesc(e.target.value)} />
                  <PhotoPicker photos={aPhotos} setPhotos={setAPhotos} label="Fotos da avaria" />
                  <button type="button" disabled={busy || aDesc.trim().length < 3} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/avaria`, { descricao: aDesc, fotos: aPhotos }, 'Avaria registrada.')} className="px-4 py-2.5 rounded-xl bg-red-600 text-white text-xs font-black disabled:opacity-50">Confirmar avaria</button>
                </div>
              )}
            </Panel>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Panel title="Cliente e carga" icon={<Package className="w-3.5 h-3.5" />}>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2"><InfoItem label="Cliente" value={`${v.cliente}${v.clienteDoc ? ` · ${v.clienteDoc}` : ''}`} /></div>
                <InfoItem label="Mercadoria" value={v.descricao} />
                <InfoItem label="Volumes · peso" value={`${v.quantidade} vol · ${kg(v.pesoKg)}`} />
                <InfoItem label="Origem" value={v.origem} />
                <InfoItem label="Destino" value={v.destino} />
              </div>
            </Panel>
            <Panel title="Documentos e frete" icon={<FileText className="w-3.5 h-3.5" />}>
              <div className="grid grid-cols-2 gap-3">
                <InfoItem label="CT-e" value={v.cte} mono />
                <InfoItem label="NF-e" value={v.nfe} mono />
                <InfoItem label="Frete" value={v.protocolo || 'Avulso'} mono />
                <InfoItem label="Vendedor" value={v.vendedor} />
                <div className="col-span-2"><InfoItem label="Entrada" value={`${v.entradaEmFormatado} por ${v.entradaPor}`} /></div>
              </div>
            </Panel>
          </div>

          {(data?.entrada || data?.saida || data?.transferencia || v.avaria) && (
            <Panel title="Veículos e ocorrências" icon={<Truck className="w-3.5 h-3.5" />}>
              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                {data?.entrada && <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"><b className="block text-[10px] uppercase tracking-wider text-slate-400">Entrada</b>{data.entrada.placa} · {data.entrada.motorista}{data.entrada.transportadora ? ` · ${data.entrada.transportadora}` : ''}</p>}
                {data?.saida && <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"><b className="block text-[10px] uppercase tracking-wider text-slate-400">Saída</b>{data.saida.placa} · {data.saida.motorista} · {data.saida.emFormatado}</p>}
                {data?.transferencia && <p className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2"><b className="block text-[10px] uppercase tracking-wider text-slate-400">Transferência</b>{data.transferencia.codigo} ({data.transferencia.status === 'EM_TRANSITO' ? 'em trânsito' : 'recebida'})</p>}
                {v.avaria && <p className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-red-800 font-bold"><b className="block text-[10px] uppercase tracking-wider text-red-400">Avaria</b>{v.avaria}</p>}
              </div>
            </Panel>
          )}

          <Panel title="Histórico completo" icon={<Clock3 className="w-3.5 h-3.5" />} right={<span className="text-[11px] font-bold text-slate-400">{v.eventos.length} registro(s)</span>}>
            <ol className="relative border-l-2 border-slate-200 ml-2 space-y-4">
              {[...v.eventos].reverse().map((e, i) => (
                <li key={i} className="ml-5 relative">
                  <span className={`absolute -left-[27px] top-0.5 w-3.5 h-3.5 rounded-full border-2 border-slate-900 ${i === 0 ? 'bg-[#FFD400] ring-4 ring-[#FFD400]/30' : 'bg-white'}`} />
                  <p className="text-[11px] text-slate-500">{e.emFormatado} · <b className="text-slate-700">{e.porNome}</b></p>
                  <p className="text-sm text-slate-800">{e.texto}</p>
                  {e.fotos?.length ? <div className="flex gap-1.5 mt-1.5">{e.fotos.map((f) => <LcPhoto key={f} id={f} className="w-16 h-16" />)}</div> : null}
                </li>
              ))}
            </ol>
          </Panel>
        </>
      )}
    </Modal>
  );
}

export const UNIT_OPTIONS = LC_UNITS;
