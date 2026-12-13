// Consultar Motorista (Comercial): lista os motoristas já usados (memória do Comercial + fretes
// carregados + cadastro oficial de motoristas). Escolher um abre o "Novo frete" com os dados
// do motorista preenchidos; o Comercial só completa o restante.
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Clock, MapPin, Phone, Search, ShieldAlert, Trash2, Truck, UserPlus, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { forgetDriver, loadDriverMemory, normalizeClientKey, type CommercialDriverMemory } from '../../lib/commercialFormMemory';

export type PickedDriver = CommercialDriverMemory;

type Entry = CommercialDriverMemory & { key?: string; hay?: string; fonte: Set<'memoria' | 'frete' | 'cadastro'>; status?: string; destaque?: boolean; ultimaData?: string };

// Lista do servidor guardada entre aberturas: reabrir a busca é instantâneo e atualiza em segundo plano.
let serverCache: { at: number; list: any[] } | null = null;
const SERVER_TTL_MS = 60_000;

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
const onlyDigits = (s = '') => s.replace(/\D/g, '');

function mergeInto(map: Map<string, Entry>, d: Partial<Entry> & { nome: string }, fonte: 'memoria' | 'frete' | 'cadastro') {
  const nome = d.nome.trim();
  if (!nome) return;
  const key = normalizeClientKey(nome);
  const prev = map.get(key);
  const next: Entry = { ...(prev || { nome, fonte: new Set() }), fonte: prev?.fonte || new Set() } as Entry;
  for (const [k, v] of Object.entries(d)) {
    if (k === 'fonte' || v === undefined || v === '' || v === null) continue;
    if ((next as any)[k] === undefined || (next as any)[k] === '' || k === 'status' || k === 'destaque') (next as any)[k] = v;
  }
  next.fonte.add(fonte);
  map.set(key, next);
}

export function DriverPickerModal({
  open,
  userId,
  freights,
  onClose,
  onPick,
}: {
  open: boolean;
  userId: string;
  freights: any[];
  onClose: () => void;
  onPick: (d: PickedDriver) => void;
}) {
  const [q, setQ] = useState('');
  const [memVersion, setMemVersion] = useState(0);
  const [registry, setRegistry] = useState<any[]>([]);
  const [serverDrivers, setServerDrivers] = useState<any[]>(() => serverCache?.list || []);
  const [loading, setLoading] = useState(false);
  const [registryLoading, setRegistryLoading] = useState(false);
  const dq = useDeferredValue(q);

  // Motoristas de todos os fretes já salvos (servidor), com cache de 1 minuto entre aberturas.
  useEffect(() => {
    if (!open) return;
    if (serverCache) setServerDrivers(serverCache.list);
    if (serverCache && Date.now() - serverCache.at < SERVER_TTL_MS) return;
    const ctl = new AbortController();
    setLoading(!serverCache);
    fetch('/api/comercial/motoristas', { headers: getAuthHeaders(), signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        const list = Array.isArray(d.motoristas) ? d.motoristas : [];
        serverCache = { at: Date.now(), list };
        setServerDrivers(list);
      })
      .catch(() => undefined)
      .finally(() => setLoading(false));
    return () => ctl.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  // Cadastro oficial (bloqueados/destaques): consulta a partir de 3 letras.
  useEffect(() => {
    if (!open || q.trim().length < 3) {
      setRegistry([]);
      setRegistryLoading(false);
      return;
    }
    const ctl = new AbortController();
    setRegistryLoading(true);
    const t = window.setTimeout(() => {
      fetch('/api/drivers?q=' + encodeURIComponent(q.trim()), { headers: getAuthHeaders(), signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : { drivers: [] }))
        .then((d) => setRegistry(Array.isArray(d.drivers) ? d.drivers : []))
        .catch(() => undefined)
        .finally(() => {
          if (!ctl.signal.aborted) setRegistryLoading(false);
        });
    }, 350);
    return () => {
      ctl.abort();
      window.clearTimeout(t);
    };
  }, [open, q]);

  // Base montada uma vez (memória + fretes + servidor); a digitação só filtra, sem reconstruir tudo.
  const base = useMemo(() => {
    if (!open) return [] as Entry[];
    const map = new Map<string, Entry>();
    for (const m of loadDriverMemory(userId)) mergeInto(map, m as any, 'memoria');
    const sorted = [...(freights || [])].sort((a, b) => String(b.dataColetaIso || '').localeCompare(String(a.dataColetaIso || '')));
    const counts = new Map<string, number>();
    for (const f of sorted) {
      const nome = String(f.motoristaNome || '').trim();
      if (!nome) continue;
      const key = normalizeClientKey(nome);
      counts.set(key, (counts.get(key) || 0) + 1);
      mergeInto(
        map,
        {
          nome,
          telefone: f.motoristaTelefone,
          emergenciaNome: f.emergenciaNome,
          emergenciaTelefone: f.emergenciaTelefone,
          favorecidoPagamento: f.favorecidoPagamento,
          tipoChavePix: f.tipoChavePix,
          chavePix: f.chavePix,
          bancoPagamento: f.bancoPagamento,
          placa: [f.placaVeiculo, f.placaCarreta].filter(Boolean).join(' + ') || undefined,
          ultimaRota: [f.origemCidadeUf, f.destinoCidadeUf].filter(Boolean).join(' → ') || undefined,
          ultimaData: f.dataColetaIso,
        },
        'frete'
      );
    }
    for (const d of serverDrivers) {
      if (!d || !String(d.nome || '').trim()) continue;
      mergeInto(map, d, 'frete');
      const key = normalizeClientKey(d.nome || '');
      counts.set(key, Math.max(counts.get(key) || 0, Number(d.usos) || 0));
    }
    return [...map.entries()]
      .map(([key, e]) => ({
        ...e,
        key,
        usos: Math.max(e.usos || 0, counts.get(key) || 0),
        hay: normalizeClientKey([e.nome, e.placa, String(e.placa || '').replace(/[^a-z0-9]/gi, ''), e.ultimaRota, e.favorecidoPagamento].filter(Boolean).join(' ')),
      }))
      .sort((a, b) => (b.usos || 0) - (a.usos || 0) || a.nome.localeCompare(b.nome, 'pt-BR'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId, freights, serverDrivers, memVersion]);

  const { list, total } = useMemo(() => {
    const term = normalizeClientKey(dq);
    const termDigits = onlyDigits(dq);
    const termPlate = dq.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const match = (e: Entry) =>
      !term ||
      (e.hay || '').includes(term) ||
      (termPlate.length >= 3 && (e.hay || '').includes(termPlate)) ||
      (termDigits.length >= 4 && onlyDigits(e.telefone).includes(termDigits));
    const found = base.filter(match);
    // Cadastro oficial: completa status (bloqueado/destaque) dos que já estão e acrescenta os novos no fim, sem embaralhar a lista
    if (registry.length) {
      const byKey = new Map(found.map((e) => [e.key, e]));
      for (const r of registry) {
        const nome = String(r.name || '').trim();
        if (!nome) continue;
        const key = normalizeClientKey(nome);
        const cur = byKey.get(key);
        if (cur) {
          cur.status = r.status || cur.status;
          cur.destaque = cur.destaque || !!r.highlight;
          if (!cur.telefone && r.phone) cur.telefone = r.phone;
        } else {
          const e: Entry = { nome, key, telefone: r.phone, placa: r.plates || undefined, status: r.status, destaque: !!r.highlight, fonte: new Set(['cadastro']) } as Entry;
          found.push(e);
          byKey.set(key, e);
        }
      }
    }
    return { list: found.slice(0, 60), total: found.length };
  }, [base, registry, dq]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Consultar motorista" onClick={(e) => e.stopPropagation()} className="w-full sm:max-w-3xl h-[92dvh] sm:h-auto sm:max-h-[88dvh] flex flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-[#F4F6F9] shadow-2xl">
        <div className="relative shrink-0 bg-[radial-gradient(120%_160%_at_0%_0%,#1D2630_0%,#0B1015_60%,#05080B_100%)] px-5 sm:px-6 pt-4 pb-4 text-white">
          <div className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-transparent via-[#FFD400] to-transparent" />
          <button type="button" onClick={onClose} aria-label="Fechar" className="absolute right-3 top-3 w-9 h-9 grid place-items-center rounded-full bg-white/10 hover:bg-white/20"><X className="w-4 h-4" /></button>
          <div className="flex items-center gap-3 pr-10">
            <span className="grid place-items-center w-10 h-10 rounded-xl bg-[#FFD400] text-slate-950"><Truck className="w-5 h-5" /></span>
            <div className="min-w-0">
              <h3 className="text-lg font-black leading-tight">Consultar motorista</h3>
              <p className="text-xs text-slate-300">Escolha um motorista já cadastrado para abrir um novo frete com os dados dele.</p>
            </div>
          </div>
          <label className="mt-3 flex items-center gap-2 rounded-xl bg-white/10 border border-white/15 px-3 focus-within:border-[#FFD400]/70">
            <Search className="w-4 h-4 text-slate-300 shrink-0" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nome, telefone, placa ou rota" className="flex-1 min-w-0 bg-transparent py-2.5 text-base sm:text-sm text-white placeholder:text-slate-400 outline-none" />
            {q && <button type="button" onClick={() => setQ('')} aria-label="Limpar busca" className="p-1 rounded-full hover:bg-white/10"><X className="w-4 h-4" /></button>}
          </label>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
          {(list.length > 0 || registryLoading) && (
            <p className="mb-2 px-1 flex items-center gap-2 text-[11.5px] font-semibold text-slate-500" aria-live="polite">
              {total} motorista{total === 1 ? '' : 's'}{q.trim() ? ' encontrado' + (total === 1 ? '' : 's') : ''}
              {total > list.length && <span>· mostrando {list.length}, refine a busca</span>}
              {registryLoading && <span className="inline-flex items-center gap-1 text-slate-400"><span className="w-3 h-3 rounded-full border-2 border-slate-300 border-t-slate-600 animate-spin" /> consultando cadastro…</span>}
            </p>
          )}
          {loading && list.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">{[0, 1, 2, 3].map((i) => <div key={i} className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />)}</div>
          ) : list.length === 0 && !registryLoading ? (
            <div className="grid place-items-center text-center py-14 px-6">
              <span className="grid place-items-center w-14 h-14 rounded-2xl bg-white shadow text-slate-400 mb-3"><UserPlus className="w-6 h-6" /></span>
              <p className="font-black text-slate-800">Nenhum motorista encontrado</p>
              <p className="text-sm text-slate-500 mt-1">Os motoristas aparecem aqui depois do primeiro frete salvo com eles.</p>
              <button type="button" onClick={() => onPick({ nome: q.trim() })} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#FFD400] px-4 py-2.5 text-sm font-black text-slate-950">
                <UserPlus className="w-4 h-4" /> Novo frete {q.trim() ? `com "${q.trim()}"` : 'com motorista novo'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {list.map((d) => {
                const blocked = d.status === 'BLOQUEADO';
                return (
                  <article key={d.key || d.nome} className={`group relative rounded-2xl bg-white border p-3 shadow-[0_1px_2px_rgba(16,21,28,.05)] transition ${blocked ? 'border-red-200' : 'border-slate-200 hover:border-[#FFD400] hover:shadow-md'}`}>
                    <div className="flex items-start gap-3">
                      <span className={`grid place-items-center w-11 h-11 shrink-0 rounded-full font-black text-sm ${blocked ? 'bg-red-100 text-red-700' : 'bg-slate-900 text-[#FFD400]'}`}>{initials(d.nome)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <b className="text-[14px] text-slate-900 truncate max-w-full">{d.nome}</b>
                          {blocked && <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[9px] font-black uppercase text-white"><ShieldAlert className="w-3 h-3" /> Bloqueado</span>}
                          {!blocked && d.destaque && <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase text-amber-800"><Award className="w-3 h-3" /> Destaque</span>}
                          {!!d.usos && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[9px] font-black text-slate-600">{d.usos} frete(s)</span>}
                        </div>
                        <div className="mt-1 space-y-0.5 text-[12px] text-slate-600">
                          {d.telefone && <p className="flex items-center gap-1.5"><Phone className="w-3.5 h-3.5 text-slate-400" />{d.telefone}</p>}
                          {d.placa && <p className="flex items-center gap-1.5"><Truck className="w-3.5 h-3.5 text-slate-400" />{d.placa}</p>}
                          {d.ultimaRota && <p className="flex items-center gap-1.5 truncate"><MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" /><span className="truncate">{d.ultimaRota}</span></p>}
                          {d.ultimaData && <p className="flex items-center gap-1.5"><Clock className="w-3.5 h-3.5 text-slate-400" />Último frete {d.ultimaData.slice(8, 10)}/{d.ultimaData.slice(5, 7)}/{d.ultimaData.slice(0, 4)}</p>}
                          {d.favorecidoPagamento && <p className="truncate text-[11px] text-slate-500">Pagamento: {d.favorecidoPagamento}{d.bancoPagamento ? ` · ${d.bancoPagamento}` : ''}</p>}
                        </div>
                      </div>
                    </div>
                    <div className="mt-2.5 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={blocked}
                        onClick={() => onPick(d)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#FFD400] py-2 text-xs font-black text-slate-950 hover:brightness-95 disabled:bg-slate-200 disabled:text-slate-500"
                      >
                        {blocked ? 'Procure a Administração' : 'Usar no novo frete'}
                      </button>
                      {d.fonte.has('memoria') && (
                        <button
                          type="button"
                          title="Remover dos salvos"
                          aria-label={`Remover ${d.nome} dos motoristas salvos`}
                          onClick={() => {
                            forgetDriver(userId, d.nome);
                            setMemVersion((v) => v + 1);
                          }}
                          className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <div className="shrink-0 border-t border-slate-200 bg-white px-5 py-2.5 pb-[max(0.6rem,env(safe-area-inset-bottom))] text-[11px] text-slate-500">
          Os dados vêm dos fretes já salvos. Tudo pode ser editado ou apagado no formulário antes de salvar.
        </div>
      </div>
    </div>,
    document.body
  );
}
