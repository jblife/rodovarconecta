// Centro Logístico: janelas de entrada, saída, transferência, recebimento e ficha do volume.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, Camera, CheckCircle2, Loader2, MapPin, Plus, Printer, Search, Trash2, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { LC_STATUS_LABEL, LC_UNITS, allPositions, lcUnit, otherUnit, suggestAddress, type LcUnitId } from '../../lib/logisticsCenter';
import { RADAR_STYLE, compressPhoto, horas, kg, lcReq, type LcDashboard, type LcFreightOption, type LcTransferRow, type LcVolumeRow } from './lcApi';

const input = 'w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#FFD400]';

export function Modal({ title, icon, onClose, children, wide }: { title: string; icon?: React.ReactNode; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 lc-fade" onClick={onClose}>
      <div className={`bg-white w-full ${wide ? 'sm:max-w-5xl' : 'sm:max-w-2xl'} max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl shadow-2xl lc-rise`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border-b border-slate-100 px-5 py-3.5 flex items-center justify-between">
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">{icon} {title}</h2>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-4">{children}</div>
      </div>
    </div>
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
  return (
    <div className="space-y-2">
      <input className={input} placeholder="Filtrar por código, cliente, destino, CT-e, endereço…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100">
        {list.length === 0 && <p className="text-xs text-slate-500 p-3">Nenhum volume disponível.</p>}
        {list.map((v) => (
          <label key={v.id} className={`flex items-center gap-2 px-3 py-2 text-xs cursor-pointer ${sel.includes(v.id) ? 'bg-[#fffbea]' : ''}`}>
            <input type="checkbox" checked={sel.includes(v.id)} onChange={() => setSel(sel.includes(v.id) ? sel.filter((x) => x !== v.id) : [...sel, v.id])} className="accent-[#c49a00]" />
            <b className="font-mono">{v.codigo}</b>
            <span className="flex-1 truncate">{v.cliente} → <b>{v.destino}</b></span>
            <span className="font-mono text-slate-500">{v.endereco || '—'}</span>
            <span className="text-slate-500">{kg(v.pesoKg)}</span>
          </label>
        ))}
      </div>
      <p className="text-[11px] text-slate-600">{sel.length} volume(s) selecionado(s) · {kg(volumes.filter((v) => sel.includes(v.id)).reduce((n, v) => n + v.pesoKg, 0))}</p>
    </div>
  );
}

/** Saída: veículo carregou e saiu do galpão. */
export function SaidaModal({ unit, dash, preselected, onClose, onDone }: { unit: LcUnitId; dash: LcDashboard; preselected: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [sel, setSel] = useState<string[]>(preselected);
  const [veh, setVeh] = useState<Record<string, string>>({});
  const [destino, setDestino] = useState('');
  const [motivo, setMotivo] = useState('ENTREGA');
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
      await lcReq('/api/centro-logistico/saida', { volumeIds: sel, ...veh, destino, motivo, fotos: photos, observacao: obs });
      onDone(`Saída registrada: ${sel.length} volume(s) no veículo ${veh.placa}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao registrar a saída.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal wide title={`Registrar saída — ${lcUnit(unit).nome}`} icon={<ArrowUpFromLine className="w-5 h-5 text-sky-600" />} onClose={onClose}>
      <VolumePicker volumes={dash.volumes} sel={sel} setSel={setSel} filter={(v) => v.status !== 'AVARIADO'} />
      <h3 className="text-sm font-black text-slate-900">Veículo que carregou</h3>
      <VehicleFields v={veh} set={(k, val) => setVeh((p) => ({ ...p, [k]: val }))} />
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={input} placeholder="Destino da viagem (se vazio, usa o destino dos volumes)" value={destino} onChange={(e) => setDestino(e.target.value)} />
        <select className={input} value={motivo} onChange={(e) => setMotivo(e.target.value)}>
          <option value="ENTREGA">Entrega ao cliente</option>
          <option value="REDESPACHO">Redespacho / parceiro</option>
          <option value="DEVOLUCAO">Devolução ao remetente</option>
        </select>
      </div>
      <PhotoPicker photos={photos} setPhotos={setPhotos} label="Fotos do carregamento (carga, lacre, placa)" />
      <textarea className={input} rows={2} placeholder="Observações" value={obs} onChange={(e) => setObs(e.target.value)} />
      {error && <p className="text-xs font-bold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl border border-slate-300 text-sm font-bold">Cancelar</button>
        <button type="button" disabled={busy} onClick={() => void submit()} className="px-4 py-2 rounded-xl bg-sky-600 text-white text-sm font-black inline-flex items-center gap-1.5 disabled:opacity-60">{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUpFromLine className="w-4 h-4" />} Registrar saída</button>
      </div>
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

/** Etiqueta RODOVAR do volume para imprimir (código grande, cliente, destino, endereço). */
export function printLabel(v: LcVolumeRow) {
  const w = window.open('', '_blank', 'width=480,height=640');
  if (!w) return;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(v.codigo)}</title><style>
    body{font-family:Arial,sans-serif;margin:0;padding:18px}
    .lbl{border:3px solid #000;border-radius:10px;padding:14px;width:360px}
    .brand{font-weight:900;font-size:18px;letter-spacing:.06em}.brand b{background:#FFD400;padding:0 6px}
    .code{font:900 30px/1.1 'Courier New',monospace;margin:10px 0;letter-spacing:.04em}
    .bars{height:46px;background:repeating-linear-gradient(90deg,#000 0 2px,#fff 2px 4px,#000 4px 7px,#fff 7px 8px);margin:6px 0 10px}
    .row{font-size:13px;margin:3px 0}.big{font-size:22px;font-weight:900}
    .addr{display:inline-block;border:2px solid #000;border-radius:6px;padding:2px 10px;font:900 24px monospace}
    @media print{button{display:none}}
  </style></head><body><div class="lbl">
    <div class="brand"><b>RODOVAR</b> CENTRO LOGÍSTICO</div>
    <div class="code">${esc(v.codigo)}</div><div class="bars"></div>
    <div class="row">Cliente: <b>${esc(v.cliente)}</b></div>
    <div class="row">Destino:</div><div class="big">${esc(v.destino)}</div>
    <div class="row">Origem: ${esc(v.origem)} · ${esc(v.quantidade)} vol · ${esc(Math.round(v.pesoKg))} kg</div>
    ${v.cte ? `<div class="row">CT-e: <b>${esc(v.cte)}</b></div>` : ''}${v.protocolo ? `<div class="row">Frete: <b>${esc(v.protocolo)}</b></div>` : ''}
    <div class="row" style="margin-top:8px">Endereço: <span class="addr">${esc(v.endereco || 'REC')}</span></div>
    <div class="row" style="font-size:11px;margin-top:8px">Entrada ${esc(v.entradaEmFormatado)} · ${esc(lcUnit(v.unidade).nome)}</div>
  </div><button onclick="print()" style="margin-top:12px;padding:8px 14px">Imprimir</button></body></html>`);
  w.document.close();
}

/** Ficha do volume: dados, histórico com fotos, mover, avaria, etiqueta. */
export function VolumeDrawer({ id, onClose, onChanged }: { id: string; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<{ row: LcVolumeRow; entrada?: any; saida?: any; transferencia?: any } | null>(null);
  const [pos, setPos] = useState('');
  const [aDesc, setADesc] = useState('');
  const [aPhotos, setAPhotos] = useState<string[]>([]);
  const [showAvaria, setShowAvaria] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => lcReq<any>(`/api/centro-logistico/volumes/${encodeURIComponent(id)}`).then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, [id]);
  const act = async (url: string, body: unknown) => {
    setBusy(true);
    setError('');
    try {
      await lcReq(url, body);
      await load();
      onChanged();
      setShowAvaria(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha.');
    } finally {
      setBusy(false);
    }
  };
  const v = data?.row;
  return (
    <Modal title={v ? `Volume ${v.codigo}` : 'Volume'} icon={<MapPin className="w-5 h-5 text-[#c49a00]" />} onClose={onClose}>
      {!v ? (
        <p className="text-sm text-slate-500"><Loader2 className="inline w-4 h-4 animate-spin" /> Carregando…</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-black px-2 py-1 rounded-lg bg-slate-900 text-[#FFD400]">{LC_STATUS_LABEL[v.status]}</span>
            {v.endereco && <span className="font-mono text-sm font-black border-2 border-slate-900 rounded-lg px-2">{v.endereco}</span>}
            {v.radar && <span className={`text-xs font-black px-2 py-1 rounded-lg ${RADAR_STYLE[v.radar].chip}`}>No galpão há {horas(v.permanenciaHoras)}</span>}
            <button type="button" onClick={() => printLabel(v)} className="ml-auto px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold inline-flex items-center gap-1"><Printer className="w-3.5 h-3.5" /> Etiqueta</button>
          </div>
          <div className="grid sm:grid-cols-2 gap-x-4 gap-y-1 text-xs bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <p><b>Cliente:</b> {v.cliente}{v.clienteDoc ? ` · ${v.clienteDoc}` : ''}</p>
            <p><b>Mercadoria:</b> {v.descricao} · {v.quantidade} vol · {kg(v.pesoKg)}</p>
            <p><b>Origem:</b> {v.origem}</p>
            <p><b>Destino:</b> {v.destino}</p>
            <p><b>CT-e:</b> {v.cte || '—'} · <b>NF-e:</b> {v.nfe || '—'}</p>
            <p><b>Frete:</b> {v.protocolo || 'avulso'}{v.vendedor ? ` · vendedor ${v.vendedor}` : ''}</p>
            <p><b>Unidade:</b> {lcUnit(v.unidade).nome}</p>
            <p><b>Entrada:</b> {v.entradaEmFormatado} por {v.entradaPor}</p>
            {data?.entrada && <p className="sm:col-span-2"><b>Veículo de entrada:</b> {data.entrada.placa} · {data.entrada.motorista}{data.entrada.transportadora ? ` · ${data.entrada.transportadora}` : ''}</p>}
            {data?.saida && <p className="sm:col-span-2"><b>Veículo de saída:</b> {data.saida.placa} · {data.saida.motorista} · {data.saida.emFormatado}</p>}
            {data?.transferencia && <p className="sm:col-span-2"><b>Transferência:</b> {data.transferencia.codigo} ({data.transferencia.status === 'EM_TRANSITO' ? 'em trânsito' : 'recebida'})</p>}
            {v.avaria && <p className="sm:col-span-2 text-red-700 font-bold flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5" /> Avaria: {v.avaria}</p>}
          </div>

          {['RECEBIDO', 'ARMAZENADO', 'SEPARADO', 'AVARIADO'].includes(v.status) && (
            <div className="flex flex-wrap items-center gap-2">
              <select className="px-2 py-2 rounded-xl border border-slate-300 text-xs font-bold" value={pos} onChange={(e) => setPos(e.target.value)}>
                <option value="">Mover para…</option>
                {allPositions(v.unidade).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <button type="button" disabled={!pos || busy} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/endereco`, { endereco: pos })} className="px-3 py-2 rounded-xl bg-slate-900 text-[#FFD400] text-xs font-black disabled:opacity-50">Mover</button>
              <button type="button" disabled={busy} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/endereco`, { endereco: 'DOCA-1' })} className="px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold">Separar para carregar</button>
              {v.status !== 'AVARIADO' && <button type="button" onClick={() => setShowAvaria((s) => !s)} className="px-3 py-2 rounded-xl border border-red-200 text-red-700 text-xs font-bold">Registrar avaria</button>}
            </div>
          )}
          {showAvaria && (
            <div className="rounded-2xl border border-red-200 bg-red-50/50 p-3 space-y-2">
              <input className={input} placeholder="O que aconteceu? (caixa amassada, molhada…)" value={aDesc} onChange={(e) => setADesc(e.target.value)} />
              <PhotoPicker photos={aPhotos} setPhotos={setAPhotos} label="Fotos da avaria" />
              <button type="button" disabled={busy} onClick={() => void act(`/api/centro-logistico/volumes/${v.id}/avaria`, { descricao: aDesc, fotos: aPhotos })} className="px-3 py-2 rounded-xl bg-red-600 text-white text-xs font-black">Confirmar avaria</button>
            </div>
          )}
          {error && <p className="text-xs font-bold text-red-700">{error}</p>}

          <div>
            <h3 className="text-sm font-black text-slate-900 mb-2">Histórico completo</h3>
            <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3">
              {[...v.eventos].reverse().map((e, i) => (
                <li key={i} className="ml-4">
                  <span className="absolute -left-[7px] w-3 h-3 rounded-full bg-[#FFD400] border-2 border-slate-900" />
                  <p className="text-[11px] text-slate-500">{e.emFormatado} · {e.porNome}</p>
                  <p className="text-xs text-slate-800">{e.texto}</p>
                  {e.fotos?.length ? <div className="flex gap-1.5 mt-1">{e.fotos.map((f) => <LcPhoto key={f} id={f} className="w-16 h-16" />)}</div> : null}
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </Modal>
  );
}

export const UNIT_OPTIONS = LC_UNITS;
