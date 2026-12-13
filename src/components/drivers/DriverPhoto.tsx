// Foto do motorista: carregada pelo CPF (ou nome) e trocada direto na ficha do frete.
import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import { photoToDataUrl } from '../rh/rhApi';
import { emitPortalToast } from '../ui/GlobalToastViewport';

// Cache por motorista na sessão da página, para a foto não ser baixada de novo a cada janela aberta
const cache = new Map<string, string | null>();
const listeners = new Set<() => void>();
const keyOf = (cpf?: string, nome?: string) => `${String(cpf || '').replace(/\D/g, '')}|${String(nome || '').trim().toLowerCase()}`;
const query = (cpf?: string, nome?: string) => `cpf=${encodeURIComponent(String(cpf || '').replace(/\D/g, ''))}&nome=${encodeURIComponent(String(nome || '').trim())}`;

export function useDriverPhoto(cpf?: string, nome?: string): string | null {
  const key = keyOf(cpf, nome);
  const [, force] = useState(0);
  useEffect(() => {
    const fn = () => force((n) => n + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  useEffect(() => {
    if (!nome && !cpf) return;
    if (cache.has(key)) return;
    cache.set(key, null);
    fetch(`/api/motoristas/foto?${query(cpf, nome)}`, { credentials: 'include', headers: getAuthHeaders() })
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        cache.set(key, b ? URL.createObjectURL(b) : null);
        listeners.forEach((l) => l());
      })
      .catch(() => {});
  }, [key, cpf, nome]);
  return cache.get(key) || null;
}

const initials = (nome?: string) =>
  String(nome || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

export function DriverPhoto({
  cpf,
  nome,
  size = 96,
  editable = false,
  className = '',
}: {
  cpf?: string;
  nome?: string;
  size?: number;
  editable?: boolean;
  className?: string;
}) {
  const url = useDriverPhoto(cpf, nome);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const key = keyOf(cpf, nome);

  const reload = () => {
    const old = cache.get(key);
    if (old) URL.revokeObjectURL(old);
    cache.delete(key);
    listeners.forEach((l) => l());
  };

  const send = async (file: File) => {
    setBusy(true);
    try {
      const foto = await photoToDataUrl(file);
      const r = await fetch('/api/motoristas/foto', {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({ cpf, nome, foto }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível salvar a foto.');
      reload();
      emitPortalToast({ type: 'success', title: 'Foto do motorista salva', message: 'Ela aparece em todos os fretes deste motorista.' });
    } catch (e: any) {
      emitPortalToast({ type: 'error', title: 'Foto não salva', message: e?.message || 'Tente outra imagem.' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Remover a foto deste motorista?')) return;
    setBusy(true);
    try {
      await fetch(`/api/motoristas/foto?${query(cpf, nome)}`, { method: 'DELETE', credentials: 'include', headers: getAuthHeaders() });
      reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`relative shrink-0 group ${className}`} style={{ width: size, height: size }}>
      <div className="w-full h-full rounded-2xl overflow-hidden ring-2 ring-[#FFD400] ring-offset-2 ring-offset-[#0B1015] bg-gradient-to-br from-slate-700 to-slate-900 flex items-center justify-center shadow-lg">
        {url ? (
          <img src={url} alt={`Foto de ${nome || 'motorista'}`} className="w-full h-full object-cover" />
        ) : (
          <span className="font-black text-[#FFD400]" style={{ fontSize: size * 0.34 }}>
            {initials(nome)}
          </span>
        )}
      </div>
      {busy && (
        <div className="absolute inset-0 rounded-2xl bg-black/60 flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#FFD400] animate-spin" />
        </div>
      )}
      {editable && !busy && (nome || cpf) && (
        <>
          <button
            type="button"
            onClick={() => input.current?.click()}
            title={url ? 'Trocar foto do motorista' : 'Adicionar foto do motorista'}
            aria-label={url ? 'Trocar foto do motorista' : 'Adicionar foto do motorista'}
            className="absolute -bottom-2 -right-2 w-9 h-9 rounded-full bg-[#FFD400] text-[#080B0D] flex items-center justify-center shadow-lg border-2 border-[#0B1015] hover:scale-105 transition cursor-pointer"
          >
            <Camera className="w-4 h-4" />
          </button>
          {url && (
            <button
              type="button"
              onClick={() => void remove()}
              title="Remover foto"
              aria-label="Remover foto do motorista"
              className="absolute -top-2 -right-2 w-7 h-7 rounded-full bg-white text-red-600 flex items-center justify-center shadow border border-slate-200 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void send(f);
            }}
          />
        </>
      )}
    </div>
  );
}
