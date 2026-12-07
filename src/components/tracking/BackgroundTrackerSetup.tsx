// Rastreamento com a tela desligada: o motorista instala o app gratuito Traccar Client (Android e iPhone),
// que roda em segundo plano como Uber, 99, iFood e FreteBras, e envia o GPS direto para o frete.
// O navegador (inclusive o app instalado/PWA) não consegue enviar GPS com a tela desligada: é limite do Android e do iPhone.
import React, { useState } from 'react';
import { Check, Copy, MessageCircle, Smartphone } from 'lucide-react';

export const TRACKER_ANDROID_URL = 'https://play.google.com/store/apps/details?id=org.traccar.client';
export const TRACKER_IOS_URL = 'https://apps.apple.com/app/traccar-client/id843156974';
export const trackerServerUrl = (origin: string) => `${origin}/api/publico/rastreador`;

export function trackerWhatsappText(opts: { origin: string; token: string; protocol: string; nome?: string }) {
  return [
    `Olá${opts.nome ? `, ${opts.nome}` : ''}! Aqui é a RODOVAR. Para o frete ${opts.protocol} ficar rastreado mesmo com o celular bloqueado:`,
    `1) Instale o app grátis "Traccar Client":`,
    `Android: ${TRACKER_ANDROID_URL}`,
    `iPhone: ${TRACKER_IOS_URL}`,
    `2) No app, preencha:`,
    `Identificador do aparelho: ${opts.token}`,
    `URL do servidor: ${trackerServerUrl(opts.origin)}`,
    `Frequência: 30 · Precisão: alta`,
    `3) Ligue "Serviço de rastreamento" e permita a localização "o tempo todo". Deixe o app fora da economia de bateria.`,
    `Pode bloquear a tela e usar outros apps normalmente. Para parar, desligue o serviço no app.`,
  ].join('\n');
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setOk(true);
    setTimeout(() => setOk(false), 1500);
  };
  return (
    <div>
      <div className="text-[10px] font-black uppercase tracking-wide text-gray-500">{label}</div>
      <div className="flex gap-1.5 mt-0.5">
        <input readOnly value={value} onFocus={(e) => e.currentTarget.select()} aria-label={label} className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono border border-gray-300 rounded-lg bg-white text-gray-900" />
        <button type="button" onClick={() => void copy()} className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-[11px] font-bold">
          {ok ? <Check size={13} /> : <Copy size={13} />} {ok ? 'Copiado' : 'Copiar'}
        </button>
      </div>
    </div>
  );
}

/** Passo a passo do app em segundo plano, com o código e o endereço para copiar. */
export function BackgroundTrackerSetup({ origin, token, protocol, nome, waPhone, variant = 'equipe' }: { origin: string; token: string; protocol: string; nome?: string; waPhone?: string; variant?: 'equipe' | 'motorista' }) {
  const text = trackerWhatsappText({ origin, token, protocol, nome });
  return (
    <section className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-2.5 text-left" aria-label="Rastrear com a tela desligada">
      <div className="flex items-start gap-2">
        <Smartphone className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
        <div>
          <p className="text-[12.5px] font-extrabold text-gray-900">Rastrear com a tela desligada (como Uber, 99 e FreteBras)</p>
          <p className="text-[11px] text-gray-600 mt-0.5">
            {variant === 'equipe'
              ? 'Pelo navegador o GPS para quando o motorista bloqueia o celular. Com o app gratuito abaixo, ele continua enviando em segundo plano, inclusive sem sinal (envia o que guardou quando o sinal volta).'
              : 'Pelo navegador o GPS para quando você bloqueia o celular. Com este app grátis, a viagem continua rastreada com a tela desligada e você usa o celular normalmente.'}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <a href={TRACKER_ANDROID_URL} target="_blank" rel="noopener noreferrer" className="text-center px-2 py-2 rounded-lg bg-gray-900 text-white text-[11px] font-bold">1. Instalar · Android</a>
        <a href={TRACKER_IOS_URL} target="_blank" rel="noopener noreferrer" className="text-center px-2 py-2 rounded-lg bg-gray-900 text-white text-[11px] font-bold">1. Instalar · iPhone</a>
      </div>
      <p className="text-[11px] font-bold text-gray-800">2. No app "Traccar Client", preencha:</p>
      <CopyRow label="Identificador do aparelho" value={token} />
      <CopyRow label="URL do servidor" value={trackerServerUrl(origin)} />
      <p className="text-[11px] text-gray-700">Frequência: <b>30</b> · Precisão: <b>alta</b></p>
      <p className="text-[11px] font-bold text-gray-800">3. Ligue "Serviço de rastreamento" e permita a localização <u>o tempo todo</u>.</p>
      <p className="text-[10.5px] text-gray-600">No Android, tire o app da economia de bateria (Configurações › Apps › Traccar Client › Bateria › Sem restrições).</p>
      {!origin.startsWith('https://') && <p className="text-[10.5px] font-bold text-red-700">Use o endereço https (com cadeado) do portal: o app não envia para endereço da rede interna.</p>}
      {waPhone !== undefined && (
        <a href={`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold">
          <MessageCircle size={14} /> Enviar estas instruções pelo WhatsApp
        </a>
      )}
    </section>
  );
}
