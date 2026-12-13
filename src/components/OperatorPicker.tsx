import React, { useMemo, useState } from 'react';
import { Check, Search, UserRound } from 'lucide-react';

export interface PickerPerson {
  id: string;
  name: string;
  roleTitle?: string;
  department?: string;
  avatar?: string;
}

function initialsOf(name: string): string {
  const parts = String(name || '').replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w) && !/^(da|de|do|das|dos|e)$/i.test(w));
  if (!parts.length) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function usableAvatar(src?: string): string {
  const s = String(src || '').trim();
  if (!s || s.includes('default-avatar')) return '';
  return s;
}

/** Foto redonda da pessoa; sem foto (ou se a imagem falhar) mostra as iniciais. */
export function PersonPhoto({ name, avatar, size = 44, ring = false }: { name: string; avatar?: string; size?: number; ring?: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = usableAvatar(avatar);
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) };
  const ringCls = ring ? 'ring-2 ring-[#FFD400] ring-offset-2 ring-offset-white' : '';
  if (src && !failed) {
    return (
      <img
        src={src}
        alt={`Foto de ${name}`}
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        style={style}
        className={`rounded-full object-cover shrink-0 bg-zinc-200 ${ringCls}`}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={style}
      className={`rounded-full shrink-0 bg-[#11151C] text-[#FFD400] font-black flex items-center justify-center select-none ${ringCls}`}
    >
      {initialsOf(name)}
    </span>
  );
}

/**
 * Escolha de pessoa por cartões com foto (substitui a lista suspensa).
 * Pensado para toque: cartões de no mínimo 56px, 1 coluna no celular, 2 no tablet, 3 em telas largas.
 */
export function OperatorPicker({
  people,
  value,
  onChange,
  label,
  required,
  emptyText = 'Nenhuma pessoa disponível no momento.',
  disabled,
}: {
  people: PickerPerson[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  required?: boolean;
  emptyText?: string;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const showSearch = people.length > 6;
  const list = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR');
    const base = q
      ? people.filter((p) => `${p.name} ${p.roleTitle || ''} ${p.department || ''}`.toLocaleLowerCase('pt-BR').includes(q))
      : people;
    return [...base].sort((a, b) => (a.id === value ? -1 : b.id === value ? 1 : a.name.localeCompare(b.name, 'pt-BR')));
  }, [people, query, value]);
  const selected = people.find((p) => p.id === value);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="block text-[11px] font-extrabold text-[#080B0D]">
          {label} {required && <span className="text-[#E5252A]">*</span>}
        </span>
        {selected ? (
          <span className="text-[10.5px] font-bold text-emerald-700">Escolhido: {selected.name}</span>
        ) : (
          <span className="text-[10.5px] font-bold text-amber-700">Toque em uma pessoa para escolher</span>
        )}
      </div>

      {showSearch && (
        <label className="flex items-center gap-2 px-3 min-h-[44px] rounded-xl border border-gray-300 bg-white focus-within:ring-2 focus-within:ring-[#FFD400]">
          <Search className="w-4 h-4 text-gray-400 shrink-0" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar pelo nome..."
            className="flex-1 bg-transparent text-[16px] sm:text-xs font-bold text-[#080B0D] outline-none"
            aria-label={`Buscar em ${label}`}
          />
        </label>
      )}

      {people.length === 0 ? (
        <div className="flex items-center gap-2 rounded-xl border border-dashed border-gray-300 bg-white px-3 py-3 text-xs font-bold text-gray-500">
          <UserRound className="w-4 h-4" /> {emptyText}
        </div>
      ) : (
        <div role="radiogroup" aria-label={label} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2 max-h-[340px] sm:max-h-[300px] overflow-y-auto overscroll-contain pr-0.5 [-webkit-overflow-scrolling:touch]">
          {list.map((p) => {
            const active = p.id === value;
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={disabled}
                onClick={() => onChange(active && !required ? '' : p.id)}
                className={`relative flex items-center gap-3 min-h-[60px] w-full rounded-2xl border px-3 py-2 text-left transition touch-manipulation select-none disabled:opacity-60 ${
                  active
                    ? 'border-[#FFD400] bg-[#FFFBEA] shadow-[0_0_0_2px_rgba(255,212,0,0.45)]'
                    : 'border-gray-200 bg-white hover:border-gray-400 active:bg-gray-50'
                }`}
              >
                <PersonPhoto name={p.name} avatar={p.avatar} size={44} ring={active} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-black text-[#080B0D] leading-tight truncate">{p.name}</span>
                  <span className="block text-[10.5px] font-semibold text-gray-500 truncate">
                    {[p.roleTitle, p.department].filter(Boolean).join(' • ') || 'Monitoramento'}
                  </span>
                </span>
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 border ${
                    active ? 'bg-[#FFD400] border-[#FFD400] text-[#080B0D]' : 'border-gray-300 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                </span>
              </button>
            );
          })}
          {list.length === 0 && (
            <p className="text-xs font-bold text-gray-500 px-1 py-2">Ninguém encontrado com esse nome.</p>
          )}
        </div>
      )}
    </div>
  );
}
