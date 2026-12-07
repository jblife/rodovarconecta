// Administração → Transportadoras: cadastrar, editar, remover e restaurar as empresas do grupo
// que aparecem no frete (igual às filiais). Remover não muda os fretes antigos.
import React, { useMemo, useState } from 'react';
import { ArchiveRestore, ImagePlus, Loader2, Pencil, Plus, Search, ShieldCheck, Trash2, Truck, X } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { emitPortalToast } from '../ui/GlobalToastViewport';
import { loadCarrierGroups, useCarrierGroups, type CarrierGroup } from '../../lib/carrierGroups';
import { CarrierBrandLogo } from '../../lib/carrierLogos';

type Draft = Pick<CarrierGroup, 'nome' | 'rotulo' | 'sigla' | 'razaoSocial' | 'cnpj' | 'ie' | 'endereco' | 'telefone' | 'logoDataUrl'> & { id?: string; padrao?: boolean };
const EMPTY: Draft = { nome: '', rotulo: '', sigla: '', razaoSocial: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '' };

const maskCnpj = (v: string) =>
  v.replace(/\D/g, '').slice(0, 14).replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2');
const maskPhone = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 11);
  return d.length <= 10 ? d.replace(/^(\d{2})(\d)/, '($1) $2').replace(/(\d{4})(\d)/, '$1-$2') : d.replace(/^(\d{2})(\d)(\d{4})(\d)/, '($1) $2 $3-$4');
};

function readLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Imagem inválida. Use PNG, JPG ou WEBP.'));
    };
    img.src = url;
  });
}

const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-200';

export function AdminCarrierGroupsPanel() {
  const { list, canManage, vinculados } = useCarrierGroups(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<CarrierGroup | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  const call = async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'include', headers: getAuthHeaders(true), body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || 'Não foi possível salvar o grupo.');
    await loadCarrierGroups(true);
    return json;
  };

  const active = list.filter((g) => !g.removida);
  const removed = list.filter((g) => g.removida);
  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? active.filter((g) => [g.nome, g.rotulo, g.sigla, g.cnpj, g.razaoSocial].join(' ').toLowerCase().includes(t)) : active;
  }, [active, q]);

  const save = async () => {
    if (!draft) return;
    if (!draft.id && draft.nome.trim().length < 2) return setError('Informe o nome da transportadora.');
    setSaving(true);
    setError('');
    try {
      if (draft.id) await call(`/api/grupos-transportadora/${encodeURIComponent(draft.id)}`, 'PUT', draft);
      else await call('/api/grupos-transportadora', 'POST', draft);
      emitPortalToast({ type: 'success', title: draft.id ? 'Transportadora atualizada' : 'Transportadora cadastrada', message: `${draft.rotulo || draft.nome.toUpperCase()} já aparece no cadastro de fretes.` });
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const run = async (g: CarrierGroup, kind: 'remove' | 'restore') => {
    setBusyId(g.id);
    try {
      if (kind === 'remove') await call(`/api/grupos-transportadora/${encodeURIComponent(g.id)}`, 'DELETE');
      else await call(`/api/grupos-transportadora/${encodeURIComponent(g.id)}/restaurar`, 'POST');
      emitPortalToast({ type: 'success', title: kind === 'remove' ? 'Transportadora removida' : 'Transportadora restaurada', message: kind === 'remove' ? `${g.rotulo} saiu das listas. Os fretes antigos continuam com o nome.` : `${g.rotulo} voltou para o cadastro de fretes.` });
      setConfirmRemove(null);
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Transportadora', message: (e as Error).message });
    } finally {
      setBusyId('');
    }
  };

  const onLogo = async (file?: File | null) => {
    if (!file || !draft) return;
    try {
      setDraft({ ...draft, logoDataUrl: await readLogo(file) });
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#11151C] text-[#FACC15]"><Truck size={22} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-black text-slate-900">{active.length} transportadora(s) ativa(s){removed.length ? ` · ${removed.length} removida(s)` : ''}</p>
          <p className="text-xs font-semibold text-slate-500">As ativas aparecem em "Transportadora do Grupo" no cadastro do frete.</p>
        </div>
        <label className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm font-semibold outline-none focus:border-amber-400" />
        </label>
        {canManage && (
          <button type="button" onClick={() => { setError(''); setDraft({ ...EMPTY }); }} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-4 py-2.5 text-sm font-black text-white hover:bg-black">
            <Plus size={16} /> Nova transportadora
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((g) => (
          <article key={g.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <CarrierBrandLogo brand={g.nome as any} size="md" />
              {g.padrao && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-black uppercase text-amber-700"><ShieldCheck size={11} /> Original</span>}
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">{g.rotulo || g.nome}</h3>
              <p className="text-xs font-semibold text-slate-500">{[g.sigla, g.cnpj, g.razaoSocial].filter(Boolean).join(' · ') || 'Sem dados fiscais cadastrados'}</p>
              <p className="mt-1 text-[11px] font-bold text-slate-400">{vinculados[g.id] || 0} frete(s) vinculados</p>
            </div>
            {canManage && (
              <div className="mt-auto flex gap-2">
                <button type="button" onClick={() => { setError(''); setDraft({ id: g.id, padrao: g.padrao, nome: g.nome, rotulo: g.rotulo, sigla: g.sigla, razaoSocial: g.razaoSocial, cnpj: g.cnpj, ie: g.ie, endereco: g.endereco, telefone: g.telefone, logoDataUrl: g.logoDataUrl }); }} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-black text-slate-700 hover:bg-slate-50">
                  <Pencil size={13} /> Editar
                </button>
                {g.nome !== 'RODOVAR' && (
                  <button type="button" disabled={busyId === g.id} onClick={() => setConfirmRemove(g)} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 px-3 py-2 text-xs font-black text-rose-600 hover:bg-rose-50">
                    <Trash2 size={13} /> Remover
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>

      {removed.length > 0 && (
        <section className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-4">
          <h3 className="mb-2 text-xs font-black uppercase tracking-wider text-slate-500">Removidas (fretes antigos mantidos)</h3>
          <div className="flex flex-wrap gap-2">
            {removed.map((g) => (
              <span key={g.id} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600">
                {g.rotulo} · {vinculados[g.id] || 0} frete(s)
                {canManage && (
                  <button type="button" disabled={busyId === g.id} onClick={() => run(g, 'restore')} className="inline-flex items-center gap-1 font-black text-emerald-700 hover:underline">
                    {busyId === g.id ? <Loader2 size={12} className="animate-spin" /> : <ArchiveRestore size={12} />} Restaurar
                  </button>
                )}
              </span>
            ))}
          </div>
        </section>
      )}

      {confirmRemove && (
        <div className="fixed inset-0 z-[120] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => setConfirmRemove(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-black text-slate-900">Remover {confirmRemove.rotulo}?</h3>
            <p className="mt-2 text-sm text-slate-600">Ela sai das listas de novos fretes. Os {vinculados[confirmRemove.id] || 0} frete(s) já cadastrados continuam com o nome. Dá para restaurar depois.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setConfirmRemove(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold">Cancelar</button>
              <button type="button" disabled={busyId === confirmRemove.id} onClick={() => run(confirmRemove, 'remove')} className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-black text-white">
                {busyId === confirmRemove.id && <Loader2 size={14} className="animate-spin" />} Remover
              </button>
            </div>
          </div>
        </div>
      )}

      {draft && (
        <div className="fixed inset-0 z-[120] grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => !saving && setDraft(null)}>
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <header className="flex items-center gap-3 bg-[#11151C] px-5 py-4 text-white">
              <Truck size={20} className="text-[#FACC15]" />
              <h3 className="flex-1 text-base font-black">{draft.id ? 'Editar transportadora' : 'Nova transportadora do grupo'}</h3>
              <button type="button" aria-label="Fechar" onClick={() => setDraft(null)} className="rounded-lg p-1 hover:bg-white/10"><X size={18} /></button>
            </header>
            <div className="grid gap-3 p-5 sm:grid-cols-2">
              <label className="sm:col-span-2 text-xs font-bold text-slate-600">Nome no frete *
                <input className={field} value={draft.nome} disabled={!!draft.id} maxLength={60} onChange={(e) => setDraft({ ...draft, nome: e.target.value.toUpperCase() })} placeholder="Ex.: TRANS NORTE" />
                {draft.id && <small className="text-[10px] text-slate-400">O nome gravado nos fretes não muda depois do cadastro.</small>}
              </label>
              <label className="text-xs font-bold text-slate-600">Nome exibido<input className={field} value={draft.rotulo} maxLength={80} onChange={(e) => setDraft({ ...draft, rotulo: e.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Sigla<input className={field} value={draft.sigla} maxLength={8} onChange={(e) => setDraft({ ...draft, sigla: e.target.value.toUpperCase() })} /></label>
              <label className="sm:col-span-2 text-xs font-bold text-slate-600">Razão social<input className={field} value={draft.razaoSocial} maxLength={120} onChange={(e) => setDraft({ ...draft, razaoSocial: e.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">CNPJ<input className={field} value={draft.cnpj} onChange={(e) => setDraft({ ...draft, cnpj: maskCnpj(e.target.value) })} /></label>
              <label className="text-xs font-bold text-slate-600">Inscrição estadual<input className={field} value={draft.ie} maxLength={20} onChange={(e) => setDraft({ ...draft, ie: e.target.value })} /></label>
              <label className="sm:col-span-2 text-xs font-bold text-slate-600">Endereço<input className={field} value={draft.endereco} maxLength={200} onChange={(e) => setDraft({ ...draft, endereco: e.target.value })} /></label>
              <label className="text-xs font-bold text-slate-600">Telefone<input className={field} value={draft.telefone} onChange={(e) => setDraft({ ...draft, telefone: maskPhone(e.target.value) })} /></label>
              <div className="text-xs font-bold text-slate-600">Logo
                <div className="mt-1 flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-black hover:bg-slate-50">
                    <ImagePlus size={14} /> {draft.logoDataUrl ? 'Trocar' : 'Enviar'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => onLogo(e.target.files?.[0])} />
                  </label>
                  {draft.logoDataUrl && (
                    <>
                      <img src={draft.logoDataUrl} alt="" className="h-8 w-auto rounded border border-slate-200 bg-white object-contain" />
                      <button type="button" aria-label="Remover logo" onClick={() => setDraft({ ...draft, logoDataUrl: '' })} className="text-rose-600"><X size={14} /></button>
                    </>
                  )}
                </div>
              </div>
              {draft.padrao && <p className="sm:col-span-2 rounded-xl bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-800">Empresa original: a numeração da Ordem de Coleta e o PDF continuam como antes.</p>}
              {error && <p className="sm:col-span-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>}
            </div>
            <footer className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button type="button" onClick={() => setDraft(null)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-bold">Cancelar</button>
              <button type="button" disabled={saving} onClick={save} className="inline-flex items-center gap-2 rounded-xl bg-[#11151C] px-4 py-2 text-sm font-black text-white">
                {saving && <Loader2 size={14} className="animate-spin" />} Salvar
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
}
