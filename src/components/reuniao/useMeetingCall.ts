// Chamada de vídeo leve (WebRTC em malha): cada navegador conecta direto nos outros.
// O servidor só repassa as mensagens de conexão; vídeo e áudio não passam por ele.
// Economia: câmera em 640x360, e o envio é reduzido conforme o número de pessoas na sala.
import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthHeaders } from '../../lib/serverApi';

export type PeerInfo = { peerId: string; userId: string; nome: string; avatar?: string; mic: boolean; cam: boolean; tela: boolean };
export type ChatMsg = { id: string; de: string; nome: string; texto: string; em: string };
export type Remote = PeerInfo & { stream: MediaStream | null; conexao: RTCPeerConnectionState | 'nova' };

const ICE: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' }];

/** Teto de envio de vídeo por conexão, conforme o tamanho da reunião (kbps). */
export function videoBudget(pessoas: number): { maxBitrate: number; scale: number } {
  if (pessoas <= 2) return { maxBitrate: 800_000, scale: 1 };
  if (pessoas <= 4) return { maxBitrate: 450_000, scale: 1 };
  if (pessoas <= 6) return { maxBitrate: 280_000, scale: 1.5 };
  return { maxBitrate: 170_000, scale: 2 };
}

type Conn = { pc: RTCPeerConnection; polite: boolean; makingOffer: boolean; ignoreOffer: boolean; pendingIce: RTCIceCandidateInit[]; needTracks: boolean; sendQ: Promise<unknown>; recvQ: Promise<unknown> };

const newPeerId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 32);

export function useMeetingCall(salaId: string | null) {
  const [fase, setFase] = useState<'parado' | 'entrando' | 'nachamada' | 'erro' | 'encerrada'>('parado');
  const [erro, setErro] = useState('');
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remotes, setRemotes] = useState<Record<string, Remote>>({});
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [tela, setTela] = useState(false);
  const [semMidia, setSemMidia] = useState('');

  const me = useRef(newPeerId());
  const es = useRef<EventSource | null>(null);
  const conns = useRef(new Map<string, Conn>());
  const localRef = useRef<MediaStream | null>(null);
  const camTrack = useRef<MediaStreamTrack | null>(null);
  const screenTrack = useRef<MediaStreamTrack | null>(null);
  const flags = useRef({ mic: true, cam: true, tela: false });

  const post = useCallback(
    (rota: string, body: unknown) =>
      fetch(`/api/reunioes/${salaId}/${rota}`, { method: 'POST', credentials: 'include', headers: getAuthHeaders(), body: JSON.stringify(body) }).then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({})))?.error || `Erro ${r.status}`);
        return r.json();
      }),
    [salaId]
  );

  const patchRemote = (peerId: string, p: Partial<Remote>) =>
    setRemotes((prev) => (prev[peerId] || p.peerId ? { ...prev, [peerId]: { ...(prev[peerId] || ({ stream: null, conexao: 'nova' } as Remote)), ...p } as Remote } : prev));

  const applyBudget = useCallback(() => {
    const n = conns.current.size + 1;
    const b = videoBudget(n);
    for (const c of conns.current.values())
      for (const s of c.pc.getSenders()) {
        if (s.track?.kind !== 'video') continue;
        const prm = s.getParameters();
        if (!prm.encodings?.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = screenTrack.current ? Math.max(b.maxBitrate, 600_000) : b.maxBitrate;
        prm.encodings[0].scaleResolutionDownBy = screenTrack.current ? 1 : b.scale;
        s.setParameters(prm).catch(() => {});
      }
  }, []);

  const signal = useCallback(
    (para: string, dados: unknown) => {
      const c = conns.current.get(para);
      if (!c) return;
      // Fila por pessoa: as mensagens chegam na mesma ordem em que saíram
      c.sendQ = c.sendQ.then(() => post('sinal', { de: me.current, para, dados })).catch(() => {});
    },
    [post]
  );

  const addLocalTracks = (pc: RTCPeerConnection, respondendo = false) => {
    const s = localRef.current;
    const kinds = new Set<string>();
    for (const t of s?.getTracks() || []) {
      const track = t.kind === 'video' && screenTrack.current ? screenTrack.current : t;
      pc.addTrack(track, s!);
      kinds.add(t.kind);
    }
    // Sem câmera/microfone: ainda recebe dos outros (quem responde já tem as faixas da oferta)
    if (!respondendo) for (const k of ['audio', 'video']) if (!kinds.has(k)) pc.addTransceiver(k, { direction: 'recvonly' });
  };

  const ensureConn = useCallback(
    (peerId: string, iniciar: boolean): Conn => {
      const found = conns.current.get(peerId);
      if (found) return found;
      const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: 'max-bundle' });
      const c: Conn = { pc, polite: me.current < peerId, makingOffer: false, ignoreOffer: false, pendingIce: [], needTracks: !iniciar, sendQ: Promise.resolve(), recvQ: Promise.resolve() };
      conns.current.set(peerId, c);
      pc.onnegotiationneeded = async () => {
        try {
          c.makingOffer = true;
          await pc.setLocalDescription();
          signal(peerId, { description: pc.localDescription?.toJSON() });
        } catch {
          /* tenta de novo na próxima negociação */
        } finally {
          c.makingOffer = false;
        }
      };
      pc.onicecandidate = (e) => e.candidate && signal(peerId, { candidate: e.candidate.toJSON() });
      pc.ontrack = (e) => {
        const stream = e.streams[0] || new MediaStream([e.track]);
        patchRemote(peerId, { stream });
      };
      pc.onconnectionstatechange = () => {
        patchRemote(peerId, { conexao: pc.connectionState });
        if (pc.connectionState === 'connected') applyBudget();
        if (pc.connectionState === 'failed') pc.restartIce?.();
      };
      if (iniciar) addLocalTracks(pc);
      applyBudget();
      return c;
    },
    [signal, applyBudget]
  );

  const onSignal = useCallback(
    (de: string, dados: any) => {
      const c = ensureConn(de, false);
      c.recvQ = c.recvQ
        .then(async () => {
          const { pc } = c;
          if (dados?.description) {
            const d = dados.description as RTCSessionDescriptionInit;
            const collision = d.type === 'offer' && (c.makingOffer || pc.signalingState !== 'stable');
            c.ignoreOffer = !c.polite && collision;
            if (c.ignoreOffer) return;
            await pc.setRemoteDescription(d);
            if (c.needTracks) {
              c.needTracks = false;
              addLocalTracks(pc, true);
            }
            for (const ice of c.pendingIce.splice(0)) await pc.addIceCandidate(ice).catch(() => {});
            if (d.type === 'offer') {
              await pc.setLocalDescription();
              signal(de, { description: pc.localDescription?.toJSON() });
            }
          } else if (dados?.candidate) {
            if (!pc.remoteDescription) c.pendingIce.push(dados.candidate);
            else await pc.addIceCandidate(dados.candidate).catch(() => {});
          }
        })
        .catch(() => {});
    },
    [ensureConn, signal]
  );

  const dropPeer = (peerId: string) => {
    conns.current.get(peerId)?.pc.close();
    conns.current.delete(peerId);
    setRemotes((prev) => {
      const n = { ...prev };
      delete n[peerId];
      return n;
    });
  };

  const sair = useCallback(() => {
    es.current?.close();
    es.current = null;
    for (const id of [...conns.current.keys()]) dropPeer(id);
    for (const t of localRef.current?.getTracks() || []) t.stop();
    screenTrack.current?.stop();
    screenTrack.current = null;
    localRef.current = null;
    camTrack.current = null;
    setLocal(null);
    setRemotes({});
    setTela(false);
    setFase((f) => (f === 'encerrada' ? f : 'parado'));
  }, []);

  const entrar = useCallback(async () => {
    if (!salaId) return;
    setErro('');
    setChat([]);
    setFase('entrando');
    let stream: MediaStream | null = null;
    let aviso = '';
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio, video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20, max: 24 }, facingMode: 'user' } });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio });
        aviso = 'Câmera indisponível: você entrou só com o microfone.';
      } catch {
        aviso = window.isSecureContext ? 'Sem câmera e microfone liberados: você entrou só para ver e ouvir.' : 'Abra o portal pelo endereço https (com cadeado) para usar câmera e microfone.';
      }
    }
    localRef.current = stream;
    camTrack.current = stream?.getVideoTracks()[0] || null;
    setLocal(stream);
    setSemMidia(aviso);
    const hasMic = !!stream?.getAudioTracks().length;
    const hasCam = !!camTrack.current;
    flags.current = { mic: hasMic, cam: hasCam, tela: false };
    setMic(hasMic);
    setCam(hasCam);
    const src = new EventSource(`/api/reunioes/${salaId}/sinal?peer=${me.current}&mic=${hasMic ? 1 : 0}&cam=${hasCam ? 1 : 0}`, { withCredentials: true });
    es.current = src;
    src.addEventListener('bem-vindo', (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      setFase('nachamada');
      for (const p of d.presentes as PeerInfo[]) {
        patchRemote(p.peerId, { ...p, stream: null, conexao: 'nova' });
        ensureConn(p.peerId, true);
      }
    });
    src.addEventListener('peer-entrou', (e) => {
      const p = JSON.parse((e as MessageEvent).data) as PeerInfo;
      // Quem chegou inicia a conexão; aqui só prepara o lugar dele na tela
      dropPeer(p.peerId);
      patchRemote(p.peerId, { ...p, stream: null, conexao: 'nova' });
    });
    src.addEventListener('peer-saiu', (e) => {
      dropPeer(JSON.parse((e as MessageEvent).data).peerId);
      applyBudget();
    });
    src.addEventListener('estado', (e) => {
      const p = JSON.parse((e as MessageEvent).data) as PeerInfo;
      patchRemote(p.peerId, { mic: p.mic, cam: p.cam, tela: p.tela });
    });
    src.addEventListener('sinal', (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      onSignal(d.de, d.dados);
    });
    src.addEventListener('chat', (e) => setChat((prev) => [...prev.slice(-199), JSON.parse((e as MessageEvent).data)]));
    src.addEventListener('encerrada', () => {
      setFase('encerrada');
      sair();
    });
    src.onerror = () => {
      if (src.readyState === EventSource.CLOSED) {
        setErro('Não foi possível entrar (sala cheia, encerrada ou sem conexão).');
        setFase('erro');
        sair();
        setFase('erro');
      }
    };
  }, [salaId, ensureConn, onSignal, applyBudget, sair]);

  const sendEstado = useCallback(() => {
    void post('estado', { de: me.current, ...flags.current }).catch(() => {});
  }, [post]);

  const toggleMic = useCallback(() => {
    const t = localRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    flags.current.mic = t.enabled;
    setMic(t.enabled);
    sendEstado();
  }, [sendEstado]);

  const toggleCam = useCallback(() => {
    const t = camTrack.current;
    if (!t) return;
    t.enabled = !t.enabled;
    flags.current.cam = t.enabled;
    setCam(t.enabled);
    sendEstado();
  }, [sendEstado]);

  const replaceVideo = (track: MediaStreamTrack | null) => {
    for (const c of conns.current.values()) {
      const tr = c.pc.getTransceivers().find((t) => t.currentDirection !== 'stopped' && t.receiver.track.kind === 'video');
      if (!tr) continue;
      void tr.sender.replaceTrack(track).catch(() => {});
      // Quem entrou sem câmera passa a enviar (renegocia sozinho)
      if (track && tr.direction === 'recvonly') tr.direction = 'sendrecv';
    }
  };

  const toggleTela = useCallback(async () => {
    if (screenTrack.current) {
      screenTrack.current.stop();
      screenTrack.current = null;
      replaceVideo(camTrack.current);
      flags.current.tela = false;
      setTela(false);
      setLocal(localRef.current ? new MediaStream(localRef.current.getTracks()) : null);
      applyBudget();
      sendEstado();
      return;
    }
    try {
      const d = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 10 } }, audio: false });
      const t = d.getVideoTracks()[0];
      screenTrack.current = t;
      t.onended = () => {
        if (screenTrack.current === t) void toggleTela();
      };
      replaceVideo(t);
      flags.current.tela = true;
      setTela(true);
      setLocal(new MediaStream([t, ...(localRef.current?.getAudioTracks() || [])]));
      applyBudget();
      sendEstado();
    } catch {
      /* cancelou a escolha da tela */
    }
  }, [applyBudget, sendEstado]);

  const enviarChat = useCallback((texto: string) => post('chat', { de: me.current, texto }), [post]);

  useEffect(() => () => sair(), [salaId, sair]);
  useEffect(() => {
    const onUnload = () => es.current?.close();
    window.addEventListener('pagehide', onUnload);
    return () => window.removeEventListener('pagehide', onUnload);
  }, []);

  return { fase, erro, local, remotes, chat, mic, cam, tela, semMidia, eu: me.current, entrar, sair, toggleMic, toggleCam, toggleTela, enviarChat, temCamera: !!camTrack.current };
}
