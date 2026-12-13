// Campo "Cidade / UF" com todas as cidades do Brasil (IBGE): digita e já aparecem as sugestões.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { MapPin, Star, History, X } from 'lucide-react';

type BrCity = [string, string, 0 | 1];
type Item = { nome: string; uf: string; capital: boolean; recente: boolean; label: string };

const LS_KEY = 'rodovar_cidades_ibge_v1';
let citiesPromise: Promise<BrCity[]> | null = null;

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function loadCities(): Promise<BrCity[]> {
  if (citiesPromise) return citiesPromise;
  citiesPromise = (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (Array.isArray(cached) && cached.length > 1000) return cached as BrCity[];
    } catch {
      /* sem cópia local */
    }
    const r = await fetch('/api/publico/cidades');
    const data = await r.json();
    const list: BrCity[] = Array.isArray(data?.cidades) ? data.cidades : [];
    if (data?.completa) {
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(list));
      } catch {
        /* armazenamento cheio: segue sem cópia */
      }
    } else {
      citiesPromise = null; // lista parcial: tenta a completa na próxima vez
    }
    return list;
  })().catch(() => {
    citiesPromise = null;
    return [];
  });
  return citiesPromise;
}

const UFS = new Set('AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' '));

/** Separa "Brasília - DF", "brasilia df", "Brasília/D" em nome e UF (a UF pode estar pela metade). */
function splitQuery(q: string): { nome: string; uf: string } {
  const raw = q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const sep = raw.match(/^(.*?)\s*[-/,]\s*([a-z]{0,2})\s*$/);
  if (sep && norm(sep[1])) return { nome: norm(sep[1]), uf: sep[2].toUpperCase() };
  const n = norm(q);
  const tail = n.match(/^(.*\S)\s([a-z]{2})$/);
  if (tail && UFS.has(tail[2].toUpperCase())) return { nome: tail[1], uf: tail[2].toUpperCase() };
  return { nome: n, uf: '' };
}

function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const nt = norm(text);
  const i = nt.indexOf(query);
  if (i < 0) return <>{text}</>;
  // norm() mantém o tamanho para letras acentuadas comuns; se não bater, mostra sem destaque.
  if (nt.length !== text.length) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark className="bg-[#FFD600]/60 text-inherit rounded-sm px-0.5">{text.slice(i, i + query.length)}</mark>
      {text.slice(i + query.length)}
    </>
  );
}

export default function CityAutocomplete({
  value,
  onChange,
  placeholder,
  recentes = [],
  required,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  recentes?: string[];
  required?: boolean;
}) {
  const [cities, setCities] = useState<BrCity[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  useEffect(() => {
    let alive = true;
    loadCities().then((l) => alive && setCities(l));
    return () => {
      alive = false;
    };
  }, []);

  const index = useMemo(
    () => cities.map(([nome, uf, cap]) => ({ nome, uf, capital: cap === 1, key: norm(nome) })),
    [cities],
  );

  const recentSet = useMemo(() => new Set(recentes.map((r) => norm(r))), [recentes]);

  const results: Item[] = useMemo(() => {
    const { nome: q, uf } = splitQuery(value);
    const make = (c: { nome: string; uf: string; capital: boolean }) => {
      const label = `${c.nome} - ${c.uf}`;
      return { ...c, label, recente: recentSet.has(norm(label)) };
    };
    if (!q) {
      // Campo vazio: mostra as cidades que o funcionário já usou e as capitais.
      const rec = recentes
        .map((r) => {
          const { nome, uf: u } = splitQuery(r);
          return index.find((c) => c.key === nome && (!u || c.uf === u));
        })
        .filter(Boolean)
        .slice(0, 5)
        .map((c) => make(c!));
      return rec;
    }
    const scored: Array<{ c: (typeof index)[number]; s: number }> = [];
    for (const c of index) {
      if (uf && !c.uf.startsWith(uf)) continue;
      let s = -1;
      if (c.key === q) s = 0;
      else if (c.key.startsWith(q)) s = 1;
      else if (c.key.includes(` ${q}`)) s = 2;
      else if (q.length >= 3 && c.key.includes(q)) s = 3;
      if (s < 0) continue;
      const label = `${c.nome} - ${c.uf}`;
      if (recentSet.has(norm(label))) s -= 0.6;
      if (c.capital) s -= 0.4;
      scored.push({ c, s });
    }
    scored.sort((a, b) => a.s - b.s || a.c.nome.length - b.c.nome.length || a.c.nome.localeCompare(b.c.nome, 'pt-BR'));
    return scored.slice(0, 8).map(({ c }) => make(c));
  }, [value, index, recentes, recentSet]);

  useEffect(() => setActive(0), [value]);

  const exact = useMemo(() => {
    const { nome, uf } = splitQuery(value);
    if (!nome) return null;
    const hits = index.filter((c) => c.key === nome && (!uf || c.uf.startsWith(uf)));
    return hits.length === 1 ? hits[0] : null;
  }, [value, index]);

  const pick = (it: Item) => {
    onChange(it.label);
    setOpen(false);
  };

  // Ao sair do campo: "Salvador" vira "Salvador - BA" quando só existe uma cidade com esse nome.
  const onBlur = () => {
    setOpen(false);
    if (exact) {
      const label = `${exact.nome} - ${exact.uf}`;
      if (label !== value) onChange(label);
    }
  };

  const typed = splitQuery(value).nome;
  const unknown = cities.length > 1000 && typed.length >= 3 && !open && !exact && results.length === 0;
  const query = splitQuery(value).nome;

  return (
    <div className="relative">
      <div className="relative">
        <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          required={required}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={onBlur}
          onKeyDown={(e) => {
            if (!open || results.length === 0) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => (a + 1) % results.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => (a - 1 + results.length) % results.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              pick(results[active]);
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          className="w-full pl-9 pr-9 py-2 bg-white border border-gray-300 rounded-xl font-bold text-base sm:text-xs focus:outline-none focus:border-[#FFD600] focus:ring-2 focus:ring-[#FFD600]/40"
        />
        {value && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Limpar cidade"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange('');
              setOpen(true);
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 w-full max-h-72 overflow-auto bg-white border border-gray-200 rounded-xl shadow-xl py-1"
        >
          {!query && (
            <li className="px-3 pt-1 pb-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-400">Usadas recentemente</li>
          )}
          {results.map((it, i) => (
            <li
              key={it.label}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(it)}
              onMouseEnter={() => setActive(i)}
              className={`flex items-center gap-2 px-3 py-2.5 sm:py-2 cursor-pointer ${i === active ? 'bg-[#FFF7CC]' : ''}`}
            >
              {it.recente ? (
                <History className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              ) : (
                <MapPin className="w-3.5 h-3.5 text-gray-400 shrink-0" />
              )}
              <span className="flex-1 min-w-0 truncate text-sm sm:text-xs font-semibold text-gray-800">
                <Highlight text={it.nome} query={query} />
              </span>
              {it.capital && (
                <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-700">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" /> Capital
                </span>
              )}
              <span className="shrink-0 min-w-[2.25rem] text-center text-[11px] font-black text-[#1F2937] bg-gray-100 border border-gray-200 rounded-md px-1.5 py-0.5">
                {it.uf}
              </span>
            </li>
          ))}
        </ul>
      )}

      {unknown && (
        <p className="mt-1 text-[11px] text-amber-700">Cidade não encontrada na lista do IBGE. Confira o nome ou escolha uma sugestão.</p>
      )}
    </div>
  );
}
