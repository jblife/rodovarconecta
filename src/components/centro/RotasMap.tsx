// Mapa de rotas do Centro Logístico: liga o galpão a cada cidade de destino das mercadorias
// armazenadas (e mostra de onde elas vieram), com clientes, fretes, peso, distância e tempo parado.
import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Boxes, Clock, MapPin, Navigation, Route, Truck, Weight } from 'lucide-react';
import { lcUnit, type LcUnitId } from '../../lib/logisticsCenter';
import { haversineKm, locateCity, type CityPoint } from '../../lib/brCities';
import { kmText, roadKey, useRoadDistances, type RoadInfo } from '../../lib/roadDistanceClient';
import { horas, kg, type LcTransferRow, type LcVolumeRow } from './lcApi';

// Contorno simplificado do Brasil (lng, lat)
const BR: [number, number][] = [[-73, -7.5], [-70, -4], [-69.5, 1], [-64, 2], [-60, 5], [-52, 4], [-50, 1.8], [-48, -1], [-44, -2.5], [-40, -2.8], [-35.5, -5.2], [-34.8, -7.5], [-35.5, -9.5], [-37.5, -11.5], [-38.5, -13], [-39, -17.5], [-40.5, -20.5], [-41.5, -22.5], [-44.5, -23.3], [-47.5, -24.8], [-48.5, -26.5], [-48.6, -28.5], [-50, -30.5], [-52.5, -33.7], [-53.5, -33.5], [-57.5, -30.2], [-55.5, -28], [-54.5, -25.6], [-58, -22], [-57.5, -18], [-60, -16], [-65, -12.5], [-69.5, -11], [-72.5, -9.5]];

type Tone = 'ok' | 'atencao' | 'critico';
const TONE: Record<Tone, { line: string; chip: string; label: string }> = {
  ok: { line: '#22c55e', chip: 'bg-emerald-100 text-emerald-800', label: 'Em dia' },
  atencao: { line: '#f59e0b', chip: 'bg-amber-100 text-amber-900', label: 'Atenção' },
  critico: { line: '#ef4444', chip: 'bg-red-100 text-red-700', label: 'Parado +72h' },
};
const dist = (r: { local: boolean; road?: RoadInfo }) => (r.local ? 'entrega local' : kmText(r.road));
const worst = (a: Tone, b: Tone): Tone => (a === 'critico' || b === 'critico' ? 'critico' : a === 'atencao' || b === 'atencao' ? 'atencao' : 'ok');

interface RouteGroup {
  key: string;
  dest: CityPoint;
  volumes: LcVolumeRow[];
  clientes: string[];
  fretes: string[];
  qtd: number;
  peso: number;
  maxHoras: number;
  tone: Tone;
  /** km real pelas rodovias (OpenStreetMap); null enquanto calcula ou sem rota. */
  km: number | null;
  horasEstrada: number | null;
  road?: RoadInfo;
  local: boolean;
  origens: CityPoint[];
}

export function RotasMap({ unit, volumes, transfers, onOpenVolume }: { unit: LcUnitId; volumes: LcVolumeRow[]; transfers: LcTransferRow[]; onOpenVolume: (id: string) => void }) {
  const u = lcUnit(unit);
  const hub: CityPoint = { label: u.cidadeUf, cidade: u.cidadeUf.split('/')[0], uf: u.uf, lat: u.lat, lng: u.lng, aproximada: false };
  const [selKey, setSelKey] = useState('');

  const { routes: baseRoutes, semCidade } = useMemo(() => {
    const map = new Map<string, RouteGroup>();
    const sem: LcVolumeRow[] = [];
    for (const v of volumes) {
      const dest = locateCity(v.destino);
      if (!dest) {
        sem.push(v);
        continue;
      }
      const key = dest.label.toLowerCase();
      let g = map.get(key);
      if (!g) {
        g = { key, dest, volumes: [], clientes: [], fretes: [], qtd: 0, peso: 0, maxHoras: 0, tone: 'ok', km: null, horasEstrada: null, local: haversineKm(hub, dest) < 25, origens: [] };
        map.set(key, g);
      }
      g.volumes.push(v);
      if (!g.clientes.includes(v.cliente)) g.clientes.push(v.cliente);
      if (v.protocolo && !g.fretes.includes(v.protocolo)) g.fretes.push(v.protocolo);
      g.qtd += Number(v.quantidade || 0);
      g.peso += Number(v.pesoKg || 0);
      g.maxHoras = Math.max(g.maxHoras, v.permanenciaHoras || 0);
      g.tone = worst(g.tone, (v.radar || 'ok') as Tone);
      const o = locateCity(v.origem);
      if (o && Math.abs(o.lat - hub.lat) + Math.abs(o.lng - hub.lng) > 0.05 && !g.origens.some((x) => x.label === o.label)) g.origens.push(o);
    }
    return { routes: [...map.values()].sort((a, b) => b.peso - a.peso || b.qtd - a.qtd), semCidade: sem };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volumes, unit]);

  // Km e horas REAIS pelas rodovias (OpenStreetMap), calculados no servidor e atualizados sozinhos
  const pares = useMemo(() => baseRoutes.map((r) => ({ origem: u.cidadeUf, destino: r.dest.label })), [baseRoutes, u.cidadeUf]);
  const road = useRoadDistances(pares);
  const routes = baseRoutes.map((r) => {
    const info = road.get(roadKey(u.cidadeUf, r.dest.label));
    const c = info?.coordDestino;
    const dest = c && r.dest.aproximada ? { ...r.dest, lat: c.lat, lng: c.lon, aproximada: false } : r.dest;
    const ok = info?.status === 'ok' && info.km !== undefined;
    const local = ok ? info!.km! < 30 : r.local;
    return { ...r, dest, road: info, local, km: ok ? info!.km! : null, horasEstrada: ok ? info!.horasCaminhao ?? null : null };
  });
  const sel = routes.find((r) => r.key === selKey) || null;
  const moving = transfers.filter((t) => t.status === 'EM_TRANSITO' && (t.origem === unit || t.destino === unit));

  // Enquadra o mapa nos pontos que aparecem (com folga), para as cidades não ficarem amontoadas
  const pts = [hub, ...routes.map((r) => r.dest), ...routes.flatMap((r) => r.origens), ...(moving.length ? [lcUnit(unit === 'SSA-BA' ? 'GRU-SP' : 'SSA-BA')] : [])];
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const span = Math.max(6, Math.max(...lats) - Math.min(...lats), (Math.max(...lngs) - Math.min(...lngs)) * 0.8);
  const cLat = (Math.max(...lats) + Math.min(...lats)) / 2;
  const cLng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
  const W = 760;
  const H = 560;
  const scale = (H * 0.78) / span;
  const P = (lat: number, lng: number): [number, number] => [W / 2 + (lng - cLng) * scale, H / 2 - (lat - cLat) * scale];
  const curve = (a: [number, number], b: [number, number], bend = 0.18) => {
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    return { d: `M${a[0]},${a[1]} Q${mx - dy * bend},${my + dx * bend} ${b[0]},${b[1]}`, cx: mx - dy * bend, cy: my + dx * bend };
  };
  const hubP = P(hub.lat, hub.lng);
  const maxPeso = Math.max(1, ...routes.map((r) => r.peso));
  const originPts = [...new Map(routes.flatMap((r) => r.origens).map((o) => [o.label, o])).values()];

  // Etiquetas: ficam do lado de fora do ponto (direita ou esquerda do galpão) e se afastam
  // na vertical para não se sobreporem.
  const LW = 214;
  const LH = 40;
  const local = routes.filter((r) => r.local);
  const raw = [
    {
      key: '__hub', route: false, hub: true, px: hubP[0], py: hubP[1], color: '#FFD400',
      title: `Galpão ${u.cidadeUf}`,
      sub: local.length ? `+ entrega local: ${local.reduce((n, r) => n + (r.fretes.length || r.volumes.length), 0)} frete(s) · ${kg(local.reduce((n, r) => n + r.peso, 0))}` : `${routes.length} rota(s) saindo daqui`,
    },
    ...routes.filter((r) => !r.local).map((r) => {
      const [x, y] = P(r.dest.lat, r.dest.lng);
      return {
        key: r.key, route: true, hub: false, px: x, py: y, color: TONE[r.tone].line,
        title: `${r.dest.label}${r.dest.aproximada ? '*' : ''}`,
        sub: `${r.fretes.length || r.volumes.length} frete(s) · ${kg(r.peso)} · ${dist(r)}`,
      };
    }),
  ];
  const labels: ((typeof raw)[number] & { side: 'L' | 'R'; x: number; y: number })[] = [];
  for (const side of ['L', 'R'] as const) {
    const group = raw
      .filter((l) => (l.hub ? (side === 'L') : side === (l.px >= hubP[0] ? 'R' : 'L')))
      .sort((a, b) => a.py - b.py);
    let lastY = -Infinity;
    for (const l of group) {
      let y = Math.max(l.py - LH / 2, lastY + LH + 6);
      y = Math.min(Math.max(6, y), H - LH - 6);
      lastY = y;
      const x = side === 'R' ? Math.min(W - LW - 6, l.px + 22) : Math.max(6, l.px - 22 - LW);
      labels.push({ ...l, side, x, y });
    }
  }


  const totQtd = routes.reduce((n, r) => n + r.qtd, 0);
  const totPeso = routes.reduce((n, r) => n + r.peso, 0);
  const totFretes = new Set(volumes.map((v) => v.protocolo || v.id)).size;
  const criticos = routes.filter((r) => r.tone === 'critico').length;
  const comKm = routes.filter((r) => !r.local && r.km !== null);
  const kmMedio = comKm.length ? Math.round(comKm.reduce((n, r) => n + (r.km || 0), 0) / comKm.length) : 0;
  const calculando = routes.some((r) => !r.local && (!r.road || r.road.status === 'pendente'));

  return (
    <div className="space-y-4 lc-rise">
      {/* Indicadores */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
        {[
          [<Route key="i" className="w-4 h-4" />, 'Rotas (destinos)', String(routes.length)],
          [<Truck key="i" className="w-4 h-4" />, 'Fretes no galpão', String(totFretes)],
          [<Boxes key="i" className="w-4 h-4" />, 'Volumes', String(totQtd)],
          [<Weight key="i" className="w-4 h-4" />, 'Peso a despachar', kg(totPeso)],
          [<Navigation key="i" className="w-4 h-4" />, 'Distância média (estrada)', kmMedio ? `${kmMedio.toLocaleString('pt-BR')} km` : calculando ? 'calculando…' : '—'],
          [<AlertTriangle key="i" className="w-4 h-4" />, 'Rotas paradas +72h', String(criticos)],
        ].map(([icon, label, value], i) => (
          <div key={i} className={`rounded-2xl border p-3 ${i === 5 && criticos ? 'bg-red-50 border-red-200' : 'bg-white border-slate-200'}`}>
            <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">{icon} {label}</p>
            <p className="text-xl font-black text-slate-900 mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px]">
        {/* Mapa */}
        <section className="rounded-3xl bg-slate-950 border border-slate-800 p-4 text-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <h2 className="text-base font-black flex items-center gap-2"><Route className="w-4 h-4 text-[#FFD400]" /> Mapa de rotas · saindo de {u.cidadeUf}</h2>
            <div className="flex flex-wrap gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1"><i className="w-5 h-0.5 bg-emerald-500 inline-block" /> em dia</span>
              <span className="flex items-center gap-1"><i className="w-5 h-0.5 bg-amber-500 inline-block" /> 1 a 3 dias</span>
              <span className="flex items-center gap-1"><i className="w-5 h-0.5 bg-red-500 inline-block" /> +3 dias</span>
              <span className="flex items-center gap-1"><i className="w-5 border-t border-dashed border-slate-400 inline-block" /> de onde veio</span>
            </div>
          </div>
          {routes.length === 0 ? (
            <p className="text-sm text-slate-400 py-16 text-center">Nenhuma mercadoria armazenada com cidade de destino. Registre uma entrada para ver as rotas.</p>
          ) : (
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`Rotas saindo de ${u.cidadeUf}`}>
              <defs>
                <linearGradient id="rm-br" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#1e293b" /><stop offset="1" stopColor="#0b1220" /></linearGradient>
                <marker id="rm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#e2e8f0" /></marker>
              </defs>
              <rect width={W} height={H} fill="#060b14" rx="18" />
              <polygon points={BR.map(([lng, lat]) => P(lat, lng).join(',')).join(' ')} fill="url(#rm-br)" stroke="#334155" strokeWidth="1.5" />

              {/* De onde a carga veio (tracejado até o galpão) */}
              {routes.flatMap((r) => r.origens.map((o) => {
                const c = curve(P(o.lat, o.lng), hubP, 0.12);
                const dim = sel && sel.key !== r.key;
                return <path key={`${r.key}-${o.label}`} d={c.d} fill="none" stroke="#94a3b8" strokeWidth="1.4" strokeDasharray="5 5" opacity={dim ? 0.15 : 0.7} />;
              }))}

              {/* Transferência entre filiais em andamento */}
              {moving.map((t) => {
                const other = lcUnit(t.origem === unit ? t.destino : t.origem);
                const c = curve(hubP, P(other.lat, other.lng), -0.2);
                return (
                  <g key={t.id}>
                    <path d={c.d} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeDasharray="8 6" className="lc-route" />
                    <text x={c.cx} y={c.cy} textAnchor="middle" fontSize="12" fontWeight="900" fill="#c4b5fd">{t.codigo} · {t.origem === unit ? 'saindo' : 'chegando'}</text>
                  </g>
                );
              })}

              {/* Rotas do galpão até cada destino (linha mais grossa = mais peso) */}
              {routes.filter((r) => !r.local).map((r) => {
                const b = P(r.dest.lat, r.dest.lng);
                const c = curve(hubP, b);
                const active = !sel || sel.key === r.key;
                const w = 2 + (r.peso / maxPeso) * 5;
                return (
                  <g key={r.key} onClick={() => setSelKey(sel?.key === r.key ? '' : r.key)} style={{ cursor: 'pointer' }} opacity={active ? 1 : 0.18}>
                    <title>{`${u.cidadeUf} → ${r.dest.label}: ${r.clientes.join(', ')} · ${r.qtd} vol. · ${kg(r.peso)} · ${dist(r)}`}</title>
                    <path d={c.d} fill="none" stroke={TONE[r.tone].line} strokeWidth={w} strokeLinecap="round" opacity=".9" markerEnd="url(#rm-arrow)" />
                    <path d={c.d} fill="none" stroke="transparent" strokeWidth="18" />
                    <circle cx={b[0]} cy={b[1]} r="5.5" fill={TONE[r.tone].line} stroke="#0f172a" strokeWidth="2" />
                  </g>
                );
              })}

              {/* Origens (de onde a carga veio) */}
              {originPts.map((o) => {
                const p = P(o.lat, o.lng);
                const far = Math.hypot(p[0] - hubP[0], p[1] - hubP[1]) > 70;
                return (
                  <g key={o.label}>
                    <title>{`Carga veio de ${o.label}`}</title>
                    <circle cx={p[0]} cy={p[1]} r="3.5" fill="#94a3b8" />
                    {far && <text x={p[0] - 7} y={p[1] + 4} textAnchor="end" fontSize="11" fill="#94a3b8">{o.label}</text>}
                  </g>
                );
              })}

              {/* Galpão */}
              <circle cx={hubP[0]} cy={hubP[1]} r="18" fill="#FFD400" opacity=".2" className="lc-pin-glow" />
              <circle cx={hubP[0]} cy={hubP[1]} r="9" fill="#FFD400" stroke="#0f172a" strokeWidth="3" />

              {/* Etiquetas afastadas umas das outras, ligadas ao ponto por uma linha fina */}
              {labels.map((l) => {
                const active = !sel || sel.key === l.key;
                const isSel = sel?.key === l.key;
                return (
                  <g key={l.key} onClick={() => l.route && setSelKey(isSel ? '' : l.key)} style={{ cursor: l.route ? 'pointer' : 'default' }} opacity={active ? 1 : 0.25}>
                    <line x1={l.px} y1={l.py} x2={l.side === 'R' ? l.x : l.x + LW} y2={l.y + LH / 2} stroke={l.color} strokeWidth="1" opacity=".7" />
                    <rect x={l.x} y={l.y} width={LW} height={LH} rx="8" fill="#0f172a" stroke={isSel ? '#FFD400' : l.color} strokeWidth={isSel ? 2 : 1} opacity=".95" />
                    <rect x={l.x} y={l.y} width="4" height={LH} rx="2" fill={l.color} />
                    <text x={l.x + 11} y={l.y + 16} fontSize="12.5" fontWeight="900" fill={l.hub ? '#FFD400' : '#f8fafc'}>{l.title}</text>
                    <text x={l.x + 11} y={l.y + 31} fontSize="10.5" fill="#cbd5e1">{l.sub}</text>
                  </g>
                );
              })}
            </svg>
          )}
          {semCidade.length > 0 && (
            <p className="text-[11px] text-amber-300 mt-2">⚠ {semCidade.length} mercadoria(s) sem cidade/UF válida no destino (ex.: “{semCidade[0].destino || 'vazio'}”). Corrija o destino para aparecer no mapa.</p>
          )}
          <p className="text-[11px] text-slate-400 mt-1">Km e horas reais pelas rodovias (OpenStreetMap), calculados para cada rota e atualizados sozinhos. Horas = direção de caminhão, sem as pausas obrigatórias.{routes.some((r) => r.dest.aproximada) ? ' Cidades com * ainda não foram localizadas e aparecem na capital do estado.' : ''}</p>
        </section>

        {/* Lista de rotas */}
        <section className="rounded-3xl bg-white border border-slate-200 p-4 h-fit max-h-[640px] overflow-y-auto">
          <h3 className="text-sm font-black text-slate-900 mb-1">Rotas para despachar</h3>
          <p className="text-[11px] text-slate-500 mb-3">Toque numa rota para ver os fretes dela e destacar no mapa.</p>
          <ul className="space-y-2">
            {routes.map((r) => (
              <li key={r.key}>
                <button type="button" onClick={() => setSelKey(sel?.key === r.key ? '' : r.key)} className={`w-full text-left rounded-2xl border p-3 transition ${sel?.key === r.key ? 'border-[#FFD400] bg-[#fffbea] shadow' : 'border-slate-200 hover:border-slate-400'}`}>
                  <div className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                    {hub.cidade} <ArrowRight className="w-3.5 h-3.5 text-slate-400" /> {r.dest.label}{r.dest.aproximada ? '*' : ''}
                    <span className={`ml-auto text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${TONE[r.tone].chip}`}>{TONE[r.tone].label}</span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 truncate">{r.clientes.join(' · ')}</p>
                  <div className="grid grid-cols-4 gap-1 mt-2 text-[11px]">
                    <span><b className="block text-slate-900">{r.fretes.length || r.volumes.length}</b>{r.fretes.length ? 'fretes' : 'sem frete'}</span>
                    <span><b className="block text-slate-900">{r.qtd}</b>volumes</span>
                    <span><b className="block text-slate-900">{kg(r.peso)}</b>peso</span>
                    <span><b className="block text-slate-900">{dist(r)}</b>{r.local ? 'mesma cidade' : r.horasEstrada !== null ? `${r.horasEstrada.toLocaleString('pt-BR')} h de direção` : 'pela estrada'}</span>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Fretes da rota escolhida */}
      {sel && (
        <section className="rounded-3xl bg-white border border-slate-200 p-4">
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2"><MapPin className="w-4 h-4 text-[#B8860B]" /> {u.cidadeUf} → {sel.dest.label}</h3>
            <span className="text-xs text-slate-500">{sel.local ? 'Entrega local' : sel.km !== null ? `${sel.km.toLocaleString('pt-BR')} km pela estrada · ${sel.horasEstrada?.toLocaleString('pt-BR')} h de direção de caminhão` : `Distância: ${kmText(sel.road)}`} · {sel.qtd} volumes · {kg(sel.peso)}</span>
            {sel.origens.length > 0 && <span className="text-xs text-slate-500">· veio de {sel.origens.map((o) => o.label).join(', ')}</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-left text-[11px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 pr-3">Frete</th>
                  <th className="py-2 pr-3">Cliente</th>
                  <th className="py-2 pr-3">Mercadoria</th>
                  <th className="py-2 pr-3">CT-e / NF-e</th>
                  <th className="py-2 pr-3">Volumes</th>
                  <th className="py-2 pr-3">Peso</th>
                  <th className="py-2 pr-3">Onde está</th>
                  <th className="py-2 pr-3">Parado há</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sel.volumes.map((v) => (
                  <tr key={v.id} onClick={() => onOpenVolume(v.id)} className="cursor-pointer hover:bg-[#fffbea]">
                    <td className="py-2 pr-3 font-mono font-bold text-[#B8860B]">{v.protocolo || v.codigo}</td>
                    <td className="py-2 pr-3 font-bold text-slate-900">{v.cliente}</td>
                    <td className="py-2 pr-3">{v.descricao || '—'}</td>
                    <td className="py-2 pr-3">{[v.cte && `CT-e ${v.cte}`, v.nfe && (/^nf/i.test(v.nfe) ? v.nfe : `NF ${v.nfe}`)].filter(Boolean).join(' · ') || '—'}</td>
                    <td className="py-2 pr-3">{v.quantidade}</td>
                    <td className="py-2 pr-3">{kg(v.pesoKg)}</td>
                    <td className="py-2 pr-3 font-mono font-bold">{v.endereco || 'recebimento'}</td>
                    <td className="py-2 pr-3"><span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded ${TONE[(v.radar || 'ok') as Tone].chip}`}><Clock className="w-3 h-3" /> {horas(v.permanenciaHoras)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
