// Administração → Filiais: adicionar, editar, pausar, remover e restaurar filiais (com foto e logo).
// Remover arquiva a filial: os fretes vinculados não mudam e passam a mostrar
// "FILIAL INDISPONÍVEL NO FRETE VINCULADO". Restaurar devolve tudo como era.
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArchiveRestore, Building2, Camera, ImagePlus, Loader2, MapPin, Pencil, Phone, Plus, Power, Search, ShieldCheck, Trash2, Truck, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { UNIT_UNAVAILABLE_LABEL, loadOperationalUnits, useOperationalUnits, type OperationalUnitRecord } from '../../lib/operationalUnits';

type Draft = Omit<OperationalUnitRecord, 'id' | 'atualizadoEmIso' | 'atualizadoPor'> & { id?: string };

const EMPTY: Draft = { nome: '', sigla: '', uf: 'BA', cidade: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', fotoDataUrl: '', ativo: true };
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

const maskCnpj = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
};

const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 10) return d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2');
  return d.replace(/^(\d{2})(\d)(\d{4})(\d)/, '($1) $2 $3-$4');
};

/** Reduz a foto no navegador (lado maior 1600 px, JPEG) para não pesar no servidor. */
function compressImage(file: File, maxSide: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const g = c.getContext('2d');
      if (!g) return reject(new Error('Não foi possível ler a imagem.'));
      g.fillStyle = '#fff';
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagem inválida. Use PNG, JPG ou WEBP.'));
    };
    img.src = url;
  });
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '');

export function AdminBranchesPanel() {
  const { units, canManage } = useOperationalUnits(true);
  const [linked, setLinked] = useState<Record<string, number>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<OperationalUnitRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  const loadLinked = async () => {
    try {
      const r = await fetch('/api/unidades', { headers: getAuthHeaders() });
      const j = await r.json();
      if (r.ok && j.vinculados) setLinked(j.vinculados);
    } catch {
      /* contagem é só informativa */
    }
  };
  useEffect(() => {
    void loadLinked();
  }, []);

  const call = async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'include', headers: getAuthHeaders(true), body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || 'Não foi possível salvar a filial.');
    await loadOperationalUnits(true);
    void loadLinked();
    return json;
  };

  const active = units.filter((u) => !u.removida);
  const removed = units.filter((u) => u.removida);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return active;
    return active.filter((u) => [u.nome, u.sigla, u.cidade, u.cnpj, u.endereco].join(' ').toLowerCase().includes(t));
  }, [active, q]);
  const totalLinked = Object.values(linked).reduce((a, b) => a + b, 0);
  const linkedRemoved = removed.reduce((a, u) => a + (linked[u.id] || 0), 0);

  const save = async () => {
    if (!draft) return;
    const nome = draft.nome.trim() || (draft.uf && draft.cidade.trim() ? `${draft.uf} - ${draft.cidade.trim()}` : '');
    if (!draft.cidade.trim() && !draft.nome.trim()) return setError('Informe a cidade da filial.');
    setSaving(true);
    setError('');
    try {
      if (draft.id) await call(`/api/unidades/${encodeURIComponent(draft.id)}`, 'PUT', { ...draft, nome });
      else await call('/api/unidades', 'POST', { ...draft, nome });
      emitPortalToast({ type: 'success', title: draft.id ? 'Filial atualizada' : 'Filial adicionada', message: `${nome} já aparece na lista de unidades dos fretes.` });
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (u: OperationalUnitRecord) => {
    setBusyId(u.id);
    try {
      await call(`/api/unidades/${encodeURIComponent(u.id)}`, 'PUT', { ativo: !u.ativo });
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Filial', message: (e as Error).message });
    } finally {
      setBusyId('');
    }
  };

  const doRemove = async () => {
    const u = confirmRemove;
    if (!u) return;
    setBusyId(u.id);
    try {
      const j = await call(`/api/unidades/${encodeURIComponent(u.id)}`, 'DELETE');
      const n = Number(j?.fretesVinculados || 0);
      emitPortalToast({ type: 'success', title: 'Filial removida', message: n ? `${u.nome}: ${n} frete(s) vinculados foram mantidos e mostram "${UNIT_UNAVAILABLE_LABEL}".` : `${u.nome} saiu das listas. Dá para restaurar quando quiser.` });
      setConfirmRemove(null);
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Filial', message: (e as Error).message });
    } finally {
      setBusyId('');
    }
  };

  const restore = async (u: OperationalUnitRecord) => {
    setBusyId(u.id);
    try {
      await call(`/api/unidades/${encodeURIComponent(u.id)}/restaurar`, 'POST');
      emitPortalToast({ type: 'success', title: 'Filial restaurada', message: `${u.nome} voltou às listas e os fretes vinculados voltaram ao normal.` });
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Filial', message: (e as Error).message });
    } finally {
      setBusyId('');
    }
  };

  const pickImage = async (file: File | undefined, field: 'logoDataUrl' | 'fotoDataUrl') => {
    if (!file || !draft) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError('Use uma imagem PNG, JPG ou WEBP.');
    if (file.size > 25 * 1024 * 1024) return setError('Imagem muito grande (máximo 25 MB).');
    setError('');
    try {
      let data: string;
      if (field === 'logoDataUrl' && file.type === 'image/png' && file.size <= 900 * 1024) {
        // Logo PNG pequena fica como está (mantém a transparência)
        data = await new Promise<string>((ok, ko) => {
          const r = new FileReader();
          r.onload = () => ok(String(r.result || ''));
          r.onerror = () => ko(new Error('Não foi possível ler a logo.'));
          r.readAsDataURL(file);
        });
      } else {
        data = await compressImage(file, field === 'fotoDataUrl' ? 1600 : 600, field === 'fotoDataUrl' ? 0.8 : 0.9);
      }
      setDraft((d) => (d ? { ...d, [field]: data } : d));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const input = 'w-full mt-1 px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#FFD400] focus:border-slate-900 disabled:bg-slate-100 disabled:text-slate-500';
  const label = 'block text-[11px] font-black uppercase tracking-wider text-slate-600';

  return (
    <div className="space-y-4">
      <section className="rv-photo-frame rv-frame-building relative overflow-hidden rounded-3xl bg-[radial-gradient(circle_at_100%_0%,rgba(255,212,0,.2),transparent_45%),linear-gradient(120deg,#07090c,#151b24)] p-5 text-white">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="w-12 h-12 rounded-2xl bg-[#FFD400] text-slate-950 grid place-items-center"><Building2 className="w-6 h-6" /></span>
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.18em] text-[#FFD400]">Filiais da empresa</p>
              <p className="text-2xl font-black">{active.filter((u) => u.ativo).length} ativa{active.filter((u) => u.ativo).length === 1 ? '' : 's'}</p>
              <p className="text-xs text-slate-400">Cada filial entra na lista de unidades dos fretes e no cabeçalho da Ordem de Coleta.</p>
            </div>
          </div>
          {canManage && (
            <button type="button" onClick={() => { setError(''); setDraft({ ...EMPTY }); }} className="inline-flex items-center gap-2 rounded-xl bg-[#FFD400] px-4 py-2.5 text-sm font-black text-slate-950 hover:brightness-95">
              <Plus className="w-4 h-4" /> Adicionar filial
            </button>
          )}
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-4">
          {[
            ['Ativas', active.filter((u) => u.ativo).length, 'text-emerald-400'],
            ['Pausadas', active.filter((u) => !u.ativo).length, 'text-amber-300'],
            ['Removidas', removed.length, 'text-red-400'],
            ['Fretes vinculados', totalLinked, 'text-white'],
          ].map(([t, v, c]) => (
            <div key={String(t)} className="rounded-2xl bg-white/5 border border-white/10 p-3">
              <span className="block text-[10px] font-black uppercase tracking-wider text-slate-400">{t}</span>
              <strong className={`block text-xl tabular-nums ${c}`}>{Number(v).toLocaleString('pt-BR')}</strong>
            </div>
          ))}
        </div>
      </section>

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 flex gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
        <span><b>Remoção segura:</b> remover uma filial não apaga nem altera nenhum frete. Os fretes vinculados continuam com todos os dados e passam a mostrar <b>{UNIT_UNAVAILABLE_LABEL}</b>. Se precisar, restaure a filial e tudo volta ao normal.</span>
      </div>

      {active.length > 3 && (
        <label className="relative block max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar filial, sigla, cidade ou CNPJ" className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-9 pr-3 text-sm" />
        </label>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((u) => (
          <article key={u.id} className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${u.ativo ? 'border-slate-200' : 'border-dashed border-amber-300'}`}>
            <div className="relative h-36 bg-gradient-to-br from-slate-800 to-slate-950">
              {u.fotoDataUrl ? <img src={u.fotoDataUrl} alt={`Foto da filial ${u.nome}`} className="h-full w-full object-cover" /> : <div className="h-full w-full grid place-items-center text-slate-500"><Camera className="w-8 h-8" /></div>}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-transparent" />
              <div className="absolute left-3 bottom-3 right-3 flex items-end gap-3">
                <span className="w-12 h-12 rounded-xl bg-white grid place-items-center overflow-hidden border border-white shadow">
                  {u.logoDataUrl ? <img src={u.logoDataUrl} alt="" className="max-h-full max-w-full object-contain" /> : <Building2 className="w-6 h-6 text-slate-400" />}
                </span>
                <div className="min-w-0 text-white">
                  <strong className="block truncate text-base font-black">{u.nome}</strong>
                  <span className="text-[11px] font-bold text-[#FFD400]">{u.sigla || 'sem sigla'}</span>
                </div>
              </div>
              <span className={`absolute right-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${u.ativo ? 'bg-emerald-500 text-white' : 'bg-amber-400 text-slate-900'}`}>{u.ativo ? 'Ativa' : 'Pausada'}</span>
            </div>
            <div className="p-4 space-y-1.5 text-xs text-slate-600">
              <p>{u.cnpj ? <>CNPJ <b className="text-slate-900">{u.cnpj}</b></> : 'CNPJ não informado'}{u.ie ? ` · IE ${u.ie}` : ''}</p>
              <p className="flex gap-1.5"><MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" /><span className="line-clamp-2">{u.endereco || `${u.cidade} - ${u.uf}`}</span></p>
              {u.telefone && <p className="flex gap-1.5"><Phone className="w-3.5 h-3.5 shrink-0 text-slate-400" />{u.telefone}</p>}
              <p className="flex gap-1.5 font-bold text-slate-800"><Truck className="w-3.5 h-3.5 shrink-0 text-slate-400" />{(linked[u.id] || 0).toLocaleString('pt-BR')} frete(s) vinculados</p>
            </div>
            {canManage && (
              <div className="flex flex-wrap gap-1.5 border-t border-slate-100 px-4 py-3">
                <button type="button" onClick={() => { setError(''); setDraft({ ...EMPTY, ...u }); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"><Pencil className="w-3.5 h-3.5" /> Editar</button>
                <button type="button" disabled={busyId === u.id} onClick={() => void toggle(u)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Power className="w-3.5 h-3.5" /> {u.ativo ? 'Pausar' : 'Reativar'}</button>
                <button type="button" disabled={busyId === u.id} onClick={() => setConfirmRemove(u)} className="ml-auto inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Trash2 className="w-3.5 h-3.5" /> Remover</button>
              </div>
            )}
          </article>
        ))}
        {filtered.length === 0 && <p className="text-sm text-slate-500">Nenhuma filial encontrada.</p>}
      </div>

      {removed.length > 0 && (
        <section className="rounded-2xl border border-red-200 bg-white p-4">
          <h3 className="mb-1 text-[11px] font-black uppercase tracking-[0.14em] text-red-700 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Filiais removidas</h3>
          <p className="mb-3 text-xs text-slate-500">{linkedRemoved ? `${linkedRemoved} frete(s) estão vinculados a filiais removidas e mostram "${UNIT_UNAVAILABLE_LABEL}".` : 'Nenhum frete vinculado às filiais removidas.'}</p>
          <ul className="divide-y divide-slate-100">
            {removed.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="w-10 h-10 rounded-lg bg-slate-100 grid place-items-center overflow-hidden grayscale">
                  {u.fotoDataUrl ? <img src={u.fotoDataUrl} alt="" className="h-full w-full object-cover" /> : <Building2 className="w-5 h-5 text-slate-400" />}
                </span>
                <span className="min-w-0 flex-1 text-xs">
                  <b className="block text-slate-800 line-through decoration-red-400">{u.nome} {u.sigla ? `(${u.sigla})` : ''}</b>
                  <span className="text-slate-500">Removida {fmtDate(u.removidaEmIso)}{u.removidaPor ? ` por ${u.removidaPor}` : ''} · {(linked[u.id] || 0)} frete(s) vinculados</span>
                </span>
                {canManage && <button type="button" disabled={busyId === u.id} onClick={() => void restore(u)} className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-black text-[#FFD400] disabled:opacity-50"><ArchiveRestore className="w-3.5 h-3.5" /> Restaurar</button>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {confirmRemove && (
        <div className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-sm grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Remover filial">
          <div className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="bg-red-600 px-5 py-4 text-white">
              <p className="flex items-center gap-2 text-base font-black"><Trash2 className="w-5 h-5" /> Remover {confirmRemove.nome}?</p>
            </div>
            <div className="space-y-3 p-5 text-sm text-slate-700">
              <p>A filial sai da lista de unidades para <b>novos fretes</b>.</p>
              <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                <b>{(linked[confirmRemove.id] || 0).toLocaleString('pt-BR')} frete(s) vinculados</b> continuam intactos (valores, documentos, histórico e financeiro) e passam a mostrar <b>{UNIT_UNAVAILABLE_LABEL}</b>.
              </p>
              <p className="text-xs text-slate-500">Dá para desfazer a qualquer momento em “Filiais removidas → Restaurar”.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setConfirmRemove(null)} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600">Cancelar</button>
              <button type="button" disabled={busyId === confirmRemove.id} onClick={() => void doRemove()} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-black text-white disabled:opacity-60">{busyId === confirmRemove.id && <Loader2 className="w-4 h-4 animate-spin" />} Remover filial</button>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-[85] bg-slate-950/60 backdrop-blur-sm grid place-items-center p-3 sm:p-4" role="dialog" aria-modal="true" aria-label={draft.id ? 'Editar filial' : 'Adicionar filial'}>
          <div className="flex w-full max-w-3xl max-h-[94dvh] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 bg-[linear-gradient(120deg,#07090c,#1b2430)] px-5 py-4 text-white">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-[#FFD400] text-slate-950 grid place-items-center"><Building2 className="w-5 h-5" /></span>
                <div>
                  <p className="text-base font-black">{draft.id ? `Editar ${draft.nome}` : 'Adicionar filial'}</p>
                  <p className="text-[11px] text-slate-400">Cadastro, foto e logo da filial</p>
                </div>
              </div>
              <button type="button" onClick={() => setDraft(null)} aria-label="Fechar" className="rounded-lg p-1.5 hover:bg-white/10"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">
              <div className="grid gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
                <div className="space-y-4">
                  <div>
                    <span className={label}>Foto da filial</span>
                    <label className="mt-1 relative block aspect-[4/3] cursor-pointer overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:border-slate-900">
                      {draft.fotoDataUrl ? <img src={draft.fotoDataUrl} alt="Foto da filial" className="h-full w-full object-cover" /> : <span className="absolute inset-0 grid place-items-center text-center text-xs font-bold text-slate-500"><span><Camera className="mx-auto mb-1 w-7 h-7 text-slate-400" />Adicionar foto<br /><small className="font-normal">fachada ou galpão</small></span></span>}
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0], 'fotoDataUrl')} />
                    </label>
                    {draft.fotoDataUrl && <button type="button" onClick={() => setDraft({ ...draft, fotoDataUrl: '' })} className="mt-1 text-[11px] font-bold text-red-600">Remover foto</button>}
                  </div>
                  <div>
                    <span className={label}>Logo (Ordem de Coleta)</span>
                    <div className="mt-1 flex items-center gap-3">
                      <span className="w-16 h-16 rounded-xl border border-slate-200 bg-white grid place-items-center overflow-hidden">{draft.logoDataUrl ? <img src={draft.logoDataUrl} alt="Logo" className="max-h-full max-w-full object-contain" /> : <ImagePlus className="w-6 h-6 text-slate-300" />}</span>
                      <div className="space-y-1">
                        <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-bold">Escolher logo<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => void pickImage(e.target.files?.[0], 'logoDataUrl')} /></label>
                        {draft.logoDataUrl && <button type="button" onClick={() => setDraft({ ...draft, logoDataUrl: '' })} className="block text-[11px] font-bold text-red-600">Usar a logo da marca</button>}
                      </div>
                    </div>
                    <p className="mt-1 text-[10px] text-slate-500">As imagens são reduzidas automaticamente para não pesar o sistema.</p>
                  </div>
                </div>
                <div className="space-y-3">
                  <div className="grid grid-cols-[90px_minmax(0,1fr)] gap-3">
                    <label className={label}>UF<select className={input} value={draft.uf} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, uf: e.target.value })}>{UFS.map((uf) => <option key={uf}>{uf}</option>)}</select></label>
                    <label className={label}>Cidade *<input className={input} value={draft.cidade} onChange={(e) => setDraft({ ...draft, cidade: e.target.value })} placeholder="Feira de Santana" autoFocus={!draft.id} /></label>
                  </div>
                  <div className="grid grid-cols-[minmax(0,1fr)_120px] gap-3">
                    <label className={label}>Nome da filial<input className={input} value={draft.nome} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} placeholder={draft.cidade ? `${draft.uf} - ${draft.cidade}` : 'BA - Feira de Santana'} /></label>
                    <label className={label}>Sigla<input className={input} value={draft.sigla} onChange={(e) => setDraft({ ...draft, sigla: e.target.value.toUpperCase() })} placeholder="FSA-BA" /></label>
                  </div>
                  <p className="text-[10px] text-slate-500">{draft.id ? 'O nome não muda depois de criado, porque identifica a filial nos fretes já gravados.' : 'Deixe o nome em branco para usar “UF - Cidade”.'}</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className={label}>CNPJ<input className={input} value={draft.cnpj} onChange={(e) => setDraft({ ...draft, cnpj: maskCnpj(e.target.value) })} placeholder="00.000.000/0000-00" inputMode="numeric" /></label>
                    <label className={label}>Inscrição estadual<input className={input} value={draft.ie} onChange={(e) => setDraft({ ...draft, ie: e.target.value })} /></label>
                  </div>
                  <label className={label}>Endereço completo<input className={input} value={draft.endereco} onChange={(e) => setDraft({ ...draft, endereco: e.target.value })} placeholder="Rua, número, bairro - Cidade - UF, CEP" /></label>
                  <label className={label}>Telefone<input className={input} value={draft.telefone} onChange={(e) => setDraft({ ...draft, telefone: maskPhone(e.target.value) })} placeholder="(71) 9 0000-0000" inputMode="tel" /></label>
                  {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">{error}</p>}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setDraft(null)} className="rounded-xl px-4 py-2 text-sm font-bold text-slate-600">Cancelar</button>
              <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-5 py-2 text-sm font-black text-[#FFD400] disabled:opacity-60">{saving && <Loader2 className="w-4 h-4 animate-spin" />} {draft.id ? 'Salvar alterações' : 'Adicionar filial'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
