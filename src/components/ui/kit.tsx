// Kit visual RODOVAR CONECTA: um padrão único de botões, cartões, etiquetas e cabeçalhos.
// Regras (docs/KIT-VISUAL.md): preto + amarelo da marca, verde para concluir, vermelho só para risco,
// alvo de toque de no mínimo 44 px no celular e a ação principal sempre à vista.
import React from 'react';

export const RV = {
  preto: '#080B0D',
  grafite: '#15191D',
  amarelo: '#FFD400',
  ouro: '#B8860B',
  fundo: '#F3F5F7',
} as const;

type Variante = 'primario' | 'marca' | 'sucesso' | 'perigo' | 'secundario' | 'fantasma';
type Tamanho = 'sm' | 'md' | 'lg';

const VARIANTE: Record<Variante, string> = {
  primario: 'bg-[#080B0D] text-[#FFD400] hover:bg-[#15191D]',
  marca: 'bg-[#FFD400] text-[#080B0D] hover:bg-[#ffe033]',
  sucesso: 'bg-emerald-600 text-white hover:bg-emerald-700',
  perigo: 'bg-red-600 text-white hover:bg-red-700',
  secundario: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
  fantasma: 'text-slate-600 hover:bg-slate-100',
};
// sm continua com 44 px de altura no celular (toque) e fica compacto no computador
const TAMANHO: Record<Tamanho, string> = {
  sm: 'min-h-[44px] sm:min-h-[32px] px-3 text-xs',
  md: 'min-h-[44px] px-4 text-sm',
  lg: 'min-h-[52px] px-5 text-base',
};

export function Botao({
  variante = 'primario',
  tamanho = 'md',
  icone,
  carregando,
  larguraTotal,
  className = '',
  children,
  disabled,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; tamanho?: Tamanho; icone?: React.ReactNode; carregando?: boolean; larguraTotal?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || carregando}
      aria-busy={carregando || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-black transition focus:outline-none focus-visible:ring-4 focus-visible:ring-[#FFD400]/50 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTE[variante]} ${TAMANHO[tamanho]} ${larguraTotal ? 'w-full' : ''} ${className}`}
    >
      {carregando ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden /> : icone}
      {children}
    </button>
  );
}

export function Cartao({ className = '', destaque, children, ...rest }: React.HTMLAttributes<HTMLDivElement> & { destaque?: 'alerta' | 'sucesso' }) {
  const borda = destaque === 'alerta' ? 'border-red-300' : destaque === 'sucesso' ? 'border-emerald-300' : 'border-slate-200';
  return (
    <div {...rest} className={`rounded-2xl border ${borda} bg-white p-4 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

type Tom = 'neutro' | 'info' | 'sucesso' | 'atencao' | 'perigo' | 'marca';
const TOM: Record<Tom, string> = {
  neutro: 'bg-slate-100 text-slate-700 border-slate-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  sucesso: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  atencao: 'bg-amber-50 text-amber-800 border-amber-200',
  perigo: 'bg-red-50 text-red-700 border-red-200',
  marca: 'bg-[#080B0D] text-[#FFD400] border-[#080B0D]',
};
export function Etiqueta({ tom = 'neutro', children, className = '' }: { tom?: Tom; children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${TOM[tom]} ${className}`}>{children}</span>;
}

/** Cabeçalho das páginas de trabalho: no celular mostra só título e ações (classe rv-hero do index.css). */
export function CabecalhoPagina({ setor, titulo, descricao, icone, acoes }: { setor?: string; titulo: string; descricao?: string; icone?: React.ReactNode; acoes?: React.ReactNode }) {
  return (
    <header className="rv-hero relative overflow-hidden rounded-2xl bg-[#080B0D] p-5 text-white shadow-lg">
      <div className="absolute inset-y-0 right-0 w-1/2 bg-gradient-to-l from-[#FFD400]/20 to-transparent" aria-hidden />
      <div className="relative flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          {setor && <p className="rv-hero-desc text-[11px] font-bold uppercase tracking-[0.2em] text-[#FFD400]">{setor}</p>}
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-black">
            {icone}
            {titulo}
          </h1>
          {descricao && <p className="rv-hero-desc mt-1 max-w-xl text-sm text-slate-300">{descricao}</p>}
        </div>
        {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
      </div>
    </header>
  );
}

export function Vazio({ icone, titulo, texto, acao }: { icone?: React.ReactNode; titulo: string; texto?: string; acao?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
      {icone && <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center text-slate-300">{icone}</div>}
      <p className="font-bold text-slate-700">{titulo}</p>
      {texto && <p className="mt-1 text-sm text-slate-500">{texto}</p>}
      {acao && <div className="mt-4">{acao}</div>}
    </div>
  );
}
