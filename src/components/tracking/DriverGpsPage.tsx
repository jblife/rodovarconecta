// Página do motorista (/motorista/<token>, sem login): ele autoriza o GPS do celular e a posição
// vai para o frete enquanto esta página estiver aberta. Pode parar quando quiser.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, LocateFixed, MapPin, PauseCircle, ShieldCheck, Smartphone, TriangleAlert, Truck, Wifi } from 'lucide-react';
import { TrackingMap, type LatLng } from './TrackingMap';
import { fetchSecureOrigin } from '../../lib/secureLink';
import './DriverGpsPage.css';

interface Info {
  frete: { protocolo: string; origem: string; destino: string; motorista: string; marca?: string };
  autorizado: boolean;
  ultimaEm: string | null;
  intervaloSeg: number;
}
type Phase = 'loading' | 'error' | 'intro' | 'asking' | 'thanks' | 'active' | 'done' | 'denied' | 'stopped' | 'insecure' | 'unsupported';

const SUPPORT_WA = '557199145629';
const hhmm = (d: Date) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function DriverGpsPage({ token }: { token: string }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [pos, setPos] = useState<{ ll: LatLng; acc: number | null; speed: number | null } | null>(null);
  const [trail, setTrail] = useState<LatLng[]>([]);
  const [sentAt, setSentAt] = useState<Date | null>(null);
  const [sendError, setSendError] = useState('');
  const [sentCount, setSentCount] = useState(0);
  // Endereço que foi gravado no frete (mostrado na tela de agradecimento)
  const [savedPlace, setSavedPlace] = useState('');
  const thanked = useRef(false);
  const watchId = useRef<number | null>(null);
  const lastSend = useRef(0);
  const consentSent = useRef(false);
  const wakeLock = useRef<any>(null);
  const api = `/api/publico/motorista/${encodeURIComponent(token)}`;

  useEffect(() => {
    document.title = 'Localização do frete · RODOVAR';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex, nofollow';
    document.head.appendChild(meta);
    if (!window.isSecureContext) {
      setPhase('insecure');
      // Aberto pelo IP da rede (http): leva para o mesmo link no endereço com cadeado
      void fetchSecureOrigin().then((o) => {
        if (o && o !== window.location.origin) window.location.replace(`${o}${window.location.pathname}${window.location.search}`);
      });
    }
    else if (!('geolocation' in navigator)) setPhase('unsupported');
    fetch(api, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'Link indisponível.');
        setInfo(j);
        setPhase((p) => (p === 'loading' ? 'intro' : p));
      })
      .catch((e) => {
        setError((e as Error).message);
        setPhase('error');
      });
    return () => {
      meta.remove();
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      wakeLock.current?.release?.().catch?.(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const send = useCallback(
    async (p: GeolocationPosition, force = false) => {
      const interval = (info?.intervaloSeg || 15) * 1000;
      if (!force && Date.now() - lastSend.current < interval) return;
      lastSend.current = Date.now();
      try {
        const r = await fetch(`${api}/localizacao`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            consentimento: true,
            lat: p.coords.latitude,
            lng: p.coords.longitude,
            precisao: p.coords.accuracy,
            velocidade: p.coords.speed,
            direcao: p.coords.heading,
          }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error || 'Falha ao enviar.');
        consentSent.current = true;
        if (j.gravado) {
          setSentAt(new Date());
          setSentCount((n) => n + 1);
        }
        // Primeira posição gravada no frete: agradece e oferece o botão de fechar
        if (!thanked.current && (j.gravado || j.localizacao)) {
          thanked.current = true;
          setSavedPlace(String(j.localizacao || '').replace(/\s*\(GPS do motorista\)\s*$/, ''));
          setPhase((ph) => (ph === 'active' || ph === 'asking' ? 'thanks' : ph));
        }
        setSendError('');
      } catch (e) {
        setSendError(navigator.onLine ? (e as Error).message : 'Sem internet agora. Assim que o sinal voltar, a posição volta a ser enviada.');
      }
    },
    [api, info?.intervaloSeg]
  );

  const start = () => {
    setPhase('asking');
    setSendError('');
    const onPos = (p: GeolocationPosition) => {
      const ll: LatLng = [p.coords.latitude, p.coords.longitude];
      setPos({ ll, acc: p.coords.accuracy ?? null, speed: p.coords.speed ?? null });
      setTrail((t) => (t.length && Math.abs(t[t.length - 1][0] - ll[0]) + Math.abs(t[t.length - 1][1] - ll[1]) < 0.0003 ? t : [...t.slice(-199), ll]));
      setPhase((ph) => (ph === 'thanks' ? ph : 'active'));
      void send(p, !consentSent.current);
    };
    const onErr = (e: GeolocationPositionError) => {
      if (e.code === e.PERMISSION_DENIED) setPhase('denied');
      else setSendError(e.code === e.TIMEOUT ? 'O GPS está demorando para responder. Vá para um lugar aberto.' : 'Não foi possível ler o GPS agora. Tentando de novo…');
    };
    watchId.current = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    // Mantém a tela acesa enquanto compartilha (quando o celular permite)
    (navigator as any).wakeLock?.request?.('screen').then((w: any) => (wakeLock.current = w)).catch(() => {});
  };

  const stop = async () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    wakeLock.current?.release?.().catch?.(() => {});
    await fetch(`${api}/parar`, { method: 'POST' }).catch(() => {});
    setPhase('stopped');
  };

  // "Fechar! Muito obrigado!": a posição já está no frete; desliga o GPS e fecha a página
  const finish = () => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    wakeLock.current?.release?.().catch?.(() => {});
    setPhase('done');
    try {
      window.close();
    } catch {
      /* o navegador pode não deixar fechar uma aba aberta por link */
    }
  };

  // Volta a acender a tela quando o motorista retorna para a página
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && phase === 'active') (navigator as any).wakeLock?.request?.('screen').then((w: any) => (wakeLock.current = w)).catch(() => {});
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [phase]);

  const f = info?.frete;
  return (
    <main className="dgp">
      <header className="dgp-head">
        <img src="/assets/aistudio/RODOVAR-LOGO-recortado.png" alt="RODOVAR" />
        <span><ShieldCheck size={14} /> Link oficial</span>
      </header>

      {phase === 'loading' && (
        <p className="dgp-loading"><Loader2 size={18} className="dgp-spin" /> Carregando…</p>
      )}

      {phase === 'error' && (
        <section className="dgp-card dgp-center">
          <TriangleAlert size={34} className="dgp-warn" />
          <h1>Link indisponível</h1>
          <p>{error}</p>
          <a className="dgp-btn" href={`https://wa.me/${SUPPORT_WA}`} target="_blank" rel="noopener noreferrer">Falar com a RODOVAR</a>
        </section>
      )}

      {f && phase !== 'error' && phase !== 'loading' && (
        <section className="dgp-trip">
          <p>{f.motorista ? `Olá, ${f.motorista}!` : 'Olá, motorista!'} Frete <b>{f.protocolo}</b></p>
          <div className="dgp-route"><span>{f.origem}</span><i /><Truck size={18} /><i /><span>{f.destino}</span></div>
        </section>
      )}

      {(phase === 'insecure' || phase === 'unsupported') && (
        <section className="dgp-card dgp-center">
          <TriangleAlert size={34} className="dgp-warn" />
          <h1>{phase === 'insecure' ? 'Abra o link seguro' : 'Celular sem GPS no navegador'}</h1>
          <p>{phase === 'insecure' ? 'A localização só funciona em endereço com cadeado (https). Peça à RODOVAR o link certo.' : 'Abra este link no Chrome ou no Safari do celular.'}</p>
        </section>
      )}

      {phase === 'intro' && f && (
        <section className="dgp-card">
          <div className="dgp-mascot"><img src="/assets/rodovinho/rodovinho.webp" alt="Rodovinho, mascote da RODOVAR" className="rodovinho-bob" /><span>Bora juntos nessa viagem? 🛞</span></div>
          <h1>Compartilhar sua localização com a RODOVAR?</h1>
          <p className="dgp-lead">Assim a equipe e o cliente acompanham a viagem no mapa, sem precisar ligar para você.</p>
          <ul className="dgp-list">
            <li><MapPin size={16} /> Sua posição do GPS, a cada {info?.intervaloSeg || 15} segundos</li>
            <li><Wifi size={16} /> O endereço de internet (IP) de onde a posição foi enviada</li>
            <li><Smartphone size={16} /> O tipo de celular e navegador</li>
          </ul>
          <p className="dgp-note">Só enquanto esta página estiver aberta. Você pode parar a qualquer momento. O cliente vê apenas o caminhão no mapa e a cidade.</p>
          <button type="button" className="dgp-btn dgp-btn--big" onClick={start}><LocateFixed size={20} /> Permitir e ativar localização</button>
          <p className="dgp-hint">O celular vai perguntar se permite usar a localização. Toque em <b>Permitir</b>.</p>
        </section>
      )}

      {phase === 'asking' && (
        <section className="dgp-card dgp-center">
          <Loader2 size={34} className="dgp-spin dgp-gold" />
          <h1>Aguardando o GPS…</h1>
          <p>Se aparecer a pergunta do celular, toque em <b>Permitir</b>.</p>
          {sendError && <p className="dgp-err">{sendError}</p>}
        </section>
      )}

      {phase === 'denied' && (
        <section className="dgp-card">
          <TriangleAlert size={30} className="dgp-warn" />
          <h1>A localização foi bloqueada</h1>
          <p>Para liberar:</p>
          <ol className="dgp-steps">
            <li><b>Android (Chrome):</b> toque no cadeado ao lado do endereço → Permissões → Localização → Permitir.</li>
            <li><b>iPhone (Safari):</b> Ajustes → Privacidade → Serviços de Localização → Safari → Durante o uso.</li>
            <li>Confira se o GPS (Localização) do celular está ligado.</li>
          </ol>
          <button type="button" className="dgp-btn" onClick={start}>Tentar de novo</button>
        </section>
      )}

      {phase === 'thanks' && (
        <section className="dgp-card dgp-center dgp-thanks">
          <CheckCircle2 size={46} className="dgp-ok" />
          <h1>Localização registrada!</h1>
          <p className="dgp-lead">Sua localização atual já foi salva no frete <b>{f?.protocolo}</b>. A equipe da RODOVAR e o cliente já conseguem ver.</p>
          {savedPlace && <p className="dgp-place"><MapPin size={16} /> {savedPlace}</p>}
          <button type="button" className="dgp-btn dgp-btn--big" onClick={finish}>Fechar! Muito obrigado!</button>
          <button type="button" className="dgp-link" onClick={() => setPhase('active')}>Continuar compartilhando durante a viagem</button>
        </section>
      )}

      {phase === 'done' && (
        <section className="dgp-card dgp-center">
          <img src="/assets/rodovinho/rodovinho.webp" alt="" className="dgp-mascot-sm" />
          <h1>Muito obrigado! 🙌</h1>
          <p>Sua localização foi registrada no frete. Pode fechar esta página.</p>
          <p className="dgp-note">Se a RODOVAR pedir uma nova posição, é só abrir o mesmo link de novo.</p>
        </section>
      )}

      {phase === 'active' && pos && (
        <>
          <section className="dgp-live">
            <span className="dgp-live-dot" />
            <div>
              <strong>Localização ativa</strong>
              <small>{sentAt ? `Última posição enviada às ${hhmm(sentAt)}` : 'Enviando a primeira posição…'} · {sentCount} envio(s)</small>
            </div>
            <CheckCircle2 size={22} />
          </section>
          {sendError && <p className="dgp-err">{sendError}</p>}
          <div className="dgp-map">
            <TrackingMap motorista={pos.ll} motoristaPrecisaoM={pos.acc} rastro={trail} motoristaLabel="Você" />
          </div>
          <div className="dgp-stats">
            <div><small>Precisão</small><b>{pos.acc ? `${Math.round(pos.acc)} m` : '—'}</b></div>
            <div><small>Velocidade</small><b>{pos.speed !== null && pos.speed >= 0 ? `${Math.round(pos.speed * 3.6)} km/h` : '—'}</b></div>
          </div>
          <p className="dgp-note">Deixe esta página aberta durante a viagem. Se fechar ou bloquear o celular por muito tempo, o envio pausa e volta quando você abrir de novo.</p>
          <button type="button" className="dgp-btn dgp-btn--ghost" onClick={() => void stop()}><PauseCircle size={18} /> Parar de compartilhar</button>
        </>
      )}

      {phase === 'stopped' && (
        <section className="dgp-card dgp-center">
          <img src="/assets/rodovinho/rodovinho.webp" alt="" className="dgp-mascot-sm" />
          <h1>Compartilhamento parado</h1>
          <p>A RODOVAR não recebe mais a sua localização.</p>
          <button type="button" className="dgp-btn" onClick={start}>Voltar a compartilhar</button>
        </section>
      )}

      <footer className="dgp-foot">Dúvidas? WhatsApp <a href={`https://wa.me/${SUPPORT_WA}`} target="_blank" rel="noopener noreferrer">(71) 9914-5629</a></footer>
    </main>
  );
}
