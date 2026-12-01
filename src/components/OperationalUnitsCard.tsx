// Administração › Sistema: cadastro das unidades (filiais) com logo, CNPJ, IE, endereço e telefone.
// O que for salvo aqui aparece na lista de unidades dos fretes e no cabeçalho da Ordem de Coleta.
import React, { useState } from 'react';
import { Building2, ImagePlus, Loader2, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { getAuthHeaders } from '../lib/serverApi';
import { emitPortalToast } from './ui/GlobalToastViewport';
import { loadOperationalUnits, useOperationalUnits, type OperationalUnitRecord } from '../lib/operationalUnits';

type Draft = Omit<OperationalUnitRecord, 'id' | 'atualizadoEmIso' | 'atualizadoPor'> & { id?: string };

const EMPTY: Draft = { nome: '', sigla: '', uf: 'BA', cidade: '', cnpj: '', ie: '', endereco: '', telefone: '', logoDataUrl: '', ativo: true };
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

const maskCnpj = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 14);
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
};

export function OperationalUnitsCard() {
  const { units, canManage } = useOperationalUnits(true);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const call = async (url: string, method: string, body?: unknown) => {
    const res = await fetch(url, { method, credentials: 'include', headers: getAuthHeaders(true), body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error || 'Não foi possível salvar a unidade.');
    await loadOperationalUnits(true);
    return json;
  };

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const nome = draft.nome.trim() || (draft.uf && draft.cidade ? `${draft.uf} - ${draft.cidade.trim()}` : '');
      if (draft.id) await call(`/api/unidades/${encodeURIComponent(draft.id)}`, 'PUT', { ...draft, nome });
      else await call('/api/unidades', 'POST', { ...draft, nome });
      emitPortalToast({ type: 'success', title: 'Unidade salva', message: `${nome} já aparece nos fretes e na Ordem de Coleta.` });
      setDraft(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (u: OperationalUnitRecord) => {
    try {
      await call(`/api/unidades/${encodeURIComponent(u.id)}`, 'PUT', { ativo: !u.ativo });
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Unidade', message: (e as Error).message });
    }
  };

  const remove = async (u: OperationalUnitRecord) => {
    if (!window.confirm(`Remover a unidade ${u.nome}? Os fretes já gravados continuam com o nome da unidade, mas ela sai das listas.`)) return;
    try {
      await call(`/api/unidades/${encodeURIComponent(u.id)}`, 'DELETE');
      emitPortalToast({ type: 'success', title: 'Unidade removida', message: u.nome });
    } catch (e) {
      emitPortalToast({ type: 'error', title: 'Unidade', message: (e as Error).message });
    }
  };

  const pickLogo = (file?: File) => {
    if (!file || !draft) return;
    if (!/^image\/(png|jpeg)$/.test(file.type)) return setError('Use uma imagem PNG ou JPG.');
    if (file.size > 1024 * 1024) return setError('A logo deve ter no máximo 1 MB.');
    const reader = new FileReader();
    reader.onload = () => setDraft((d) => (d ? { ...d, logoDataUrl: String(reader.result || '') } : d));
    reader.readAsDataURL(file);
  };

  const input = 'w-full px-3 py-2 text-xs border border-gray-300 rounded-lg bg-white';

  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5 mb-5" aria-label="Unidades da empresa">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#0B2A4A] text-white grid place-items-center"><Building2 className="w-5 h-5" /></span>
          <div>
            <h3 className="text-sm font-extrabold text-[#15191D]">Unidades (filiais)</h3>
            <p className="text-[11px] text-gray-500">Logo, CNPJ e endereço de cada filial entram automaticamente na Ordem de Coleta e na lista de unidades dos fretes.</p>
          </div>
        </div>
        {canManage && (
          <button type="button" onClick={() => { setError(''); setDraft({ ...EMPTY }); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0B2A4A] text-white text-xs font-bold">
            <Plus className="w-4 h-4" /> Nova unidade
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {units.map((u) => (
          <article key={u.id} className={`border rounded-xl p-3 flex gap-3 min-w-0 ${u.ativo ? 'border-gray-200' : 'border-dashed border-gray-300 opacity-60'}`}>
            <div className="w-14 h-14 rounded-lg border border-gray-200 bg-gray-50 grid place-items-center overflow-hidden shrink-0">
              {u.logoDataUrl ? <img src={u.logoDataUrl} alt={`Logo ${u.nome}`} className="max-w-full max-h-full object-contain" /> : <Building2 className="w-6 h-6 text-gray-300" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                <strong className="text-xs text-[#15191D] truncate max-w-full">{u.nome}</strong>
                {u.sigla && <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">{u.sigla}</span>}
                {!u.ativo && <span className="text-[10px] font-bold text-gray-500">inativa</span>}
              </div>
              <p className="text-[11px] text-gray-600">{u.cnpj ? `CNPJ ${u.cnpj}` : 'CNPJ não informado'}{u.ie ? ` · IE ${u.ie}` : ''}</p>
              <p className="text-[11px] text-gray-500 truncate">{u.endereco || '—'}{u.telefone ? ` · ${u.telefone}` : ''}</p>
              {canManage && (
                <div className="flex flex-wrap gap-1 mt-2">
                  <button type="button" onClick={() => { setError(''); setDraft({ ...u }); }} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[11px] font-semibold"><Pencil className="w-3 h-3" /> Editar</button>
                  <button type="button" onClick={() => toggle(u)} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-gray-200 text-[11px] font-semibold"><Power className="w-3 h-3" /> {u.ativo ? 'Desativar' : 'Ativar'}</button>
                  <button type="button" onClick={() => remove(u)} className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-red-200 text-red-700 text-[11px] font-semibold"><Trash2 className="w-3 h-3" /> Remover</button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>

      {draft && (
        <div className="fixed inset-0 z-[80] bg-black/40 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label="Cadastro de unidade">
          <div className="bg-white rounded-2xl w-full max-w-xl max-h-[92dvh] overflow-y-auto p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-extrabold">{draft.id ? `Editar ${draft.nome}` : 'Nova unidade'}</h4>
              <button type="button" onClick={() => setDraft(null)} aria-label="Fechar"><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-20 h-20 rounded-xl border border-dashed border-gray-300 bg-gray-50 grid place-items-center overflow-hidden">
                {draft.logoDataUrl ? <img src={draft.logoDataUrl} alt="Logo da unidade" className="max-w-full max-h-full object-contain" /> : <ImagePlus className="w-7 h-7 text-gray-300" />}
              </div>
              <div className="space-y-1">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-xs font-bold cursor-pointer">
                  <ImagePlus className="w-4 h-4" /> Escolher logo
                  <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => pickLogo(e.target.files?.[0])} />
                </label>
                {draft.logoDataUrl && <button type="button" onClick={() => setDraft({ ...draft, logoDataUrl: '' })} className="block text-[11px] text-red-600 font-semibold">Remover logo (usa a da marca)</button>}
                <p className="text-[10px] text-gray-500">PNG ou JPG até 1 MB. Sem logo, a Ordem de Coleta usa a logo da marca.</p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[11px] font-bold text-gray-700">UF
                <select className={input} value={draft.uf} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, uf: e.target.value })}>{UFS.map((uf) => <option key={uf}>{uf}</option>)}</select>
              </label>
              <label className="col-span-2 text-[11px] font-bold text-gray-700">Cidade
                <input className={input} value={draft.cidade} onChange={(e) => setDraft({ ...draft, cidade: e.target.value })} placeholder="Feira de Santana" />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2 text-[11px] font-bold text-gray-700">Nome da unidade
                <input className={input} value={draft.nome} disabled={!!draft.id} onChange={(e) => setDraft({ ...draft, nome: e.target.value })} placeholder={draft.cidade ? `${draft.uf} - ${draft.cidade}` : 'BA - Feira de Santana'} />
              </label>
              <label className="text-[11px] font-bold text-gray-700">Sigla
                <input className={input} value={draft.sigla} onChange={(e) => setDraft({ ...draft, sigla: e.target.value.toUpperCase() })} placeholder="FSA-BA" />
              </label>
            </div>
            {draft.id && <p className="text-[10px] text-gray-500">O nome não muda depois de criado, porque identifica a unidade nos fretes já gravados.</p>}
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[11px] font-bold text-gray-700">CNPJ
                <input className={input} value={draft.cnpj} onChange={(e) => setDraft({ ...draft, cnpj: maskCnpj(e.target.value) })} placeholder="00.000.000/0000-00" inputMode="numeric" />
              </label>
              <label className="text-[11px] font-bold text-gray-700">Inscrição Estadual
                <input className={input} value={draft.ie} onChange={(e) => setDraft({ ...draft, ie: e.target.value })} />
              </label>
            </div>
            <label className="block text-[11px] font-bold text-gray-700">Endereço completo
              <input className={input} value={draft.endereco} onChange={(e) => setDraft({ ...draft, endereco: e.target.value })} placeholder="Rua, número, bairro - Cidade - UF, CEP" />
            </label>
            <label className="block text-[11px] font-bold text-gray-700">Telefone
              <input className={input} value={draft.telefone} onChange={(e) => setDraft({ ...draft, telefone: e.target.value })} placeholder="(71) 9 0000-0000" />
            </label>
            {error && <p role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setDraft(null)} className="px-4 py-2 text-xs font-bold text-gray-500">Cancelar</button>
              <button type="button" disabled={saving} onClick={save} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0B2A4A] text-white text-xs font-bold disabled:opacity-60">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />} Salvar unidade
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
