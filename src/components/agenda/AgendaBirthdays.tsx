// Agenda: aniversariantes do mês em destaque (quem faz hoje ganha o cartão principal).
import React, { useEffect, useMemo, useState } from 'react';
import { Cake, Gift, PartyPopper, Sparkles } from 'lucide-react';
import { getAuthHeaders } from '../../lib/serverApi';
import './AgendaBirthdays.css';

export interface Birthday {
  id: string;
  nome: string;
  setor: string;
  cargo: string;
  unidade: string;
  dia: number;
  mes: number;
  foto: string;
  voce: boolean;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const iniciais = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const primeiro = (n: string) => n.split(/\s+/)[0] || n;

/** Busca os aniversariantes de um mês (MM). Atualiza quando o mês muda. */
export function useBirthdays(mes: string) {
  const [lista, setLista] = useState<Birthday[]>([]);
  const [hoje, setHoje] = useState('');
  useEffect(() => {
    let vivo = true;
    fetch(`/api/rh/aniversariantes?mes=${encodeURIComponent(mes)}`, { headers: getAuthHeaders(), credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!vivo || !j) return;
        setLista(Array.isArray(j.aniversariantes) ? j.aniversariantes : []);
        setHoje(String(j.hoje || ''));
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [mes]);
  return { lista, hoje };
}

function Foto({ b, size }: { b: Birthday; size: number }) {
  return b.foto ? (
    <img src={b.foto} alt="" className="agb-photo" style={{ width: size, height: size }} />
  ) : (
    <span className="agb-photo agb-initials" style={{ width: size, height: size, fontSize: size / 2.8 }}>
      {iniciais(b.nome)}
    </span>
  );
}

export function AgendaBirthdays({ mes, ano, lista, hoje }: { mes: string; ano: number; lista: Birthday[]; hoje: string }) {
  const mesNum = Number(mes);
  const hojeMes = Number(hoje.slice(5, 7));
  const hojeDia = Number(hoje.slice(8, 10));
  const ehMesAtual = mesNum === hojeMes && ano === Number(hoje.slice(0, 4));
  const deHoje = useMemo(() => (ehMesAtual ? lista.filter((b) => b.dia === hojeDia) : []), [lista, ehMesAtual, hojeDia]);
  const proximo = useMemo(() => (ehMesAtual ? lista.find((b) => b.dia > hojeDia) : lista[0]), [lista, ehMesAtual, hojeDia]);
  const [idx, setIdx] = useState(0);
  useEffect(() => setIdx(0), [mes, deHoje.length]);
  useEffect(() => {
    if (deHoje.length < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % deHoje.length), 6000);
    return () => clearInterval(t);
  }, [deHoje.length]);

  const destaque = deHoje[idx % Math.max(1, deHoje.length)];
  const diasAte = proximo && ehMesAtual ? proximo.dia - hojeDia : 0;

  return (
    <section className="agb" aria-labelledby="agb-title">
      <div className={'agb-hero' + (destaque ? ' is-today' : '')}>
        <div className="agb-glow" aria-hidden="true" />
        {destaque ? (
          <>
            <span className="agb-confetti" aria-hidden="true">
              {Array.from({ length: 14 }).map((_, i) => (
                <i key={i} style={{ ['--i' as any]: i }} />
              ))}
            </span>
            <div className="agb-hero-photo">
              <Foto b={destaque} size={112} />
              <span className="agb-hero-badge"><Cake size={16} /></span>
            </div>
            <div className="agb-hero-text">
              <span className="agb-kicker"><PartyPopper size={14} /> Hoje é dia de festa</span>
              <h2>{destaque.voce ? `Feliz aniversário, ${primeiro(destaque.nome)}!` : destaque.nome}</h2>
              <p>
                {[destaque.cargo, destaque.setor, destaque.unidade].filter(Boolean).join(' · ') || 'Equipe RODOVAR'}
              </p>
              <p className="agb-wish">
                {destaque.voce
                  ? 'A família RODOVAR deseja um novo ciclo cheio de saúde, conquistas e boas estradas.'
                  : `Mande os parabéns para ${primeiro(destaque.nome)} hoje.`}
              </p>
              {deHoje.length > 1 && (
                <div className="agb-dots" role="tablist" aria-label="Aniversariantes de hoje">
                  {deHoje.map((b, i) => (
                    <button key={b.id} type="button" role="tab" aria-selected={i === idx % deHoje.length} aria-label={b.nome} onClick={() => setIdx(i)} />
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="agb-hero-text agb-hero-text--quiet">
            <span className="agb-kicker"><Sparkles size={14} /> Aniversariantes</span>
            <h2 id="agb-title">
              {lista.length ? `${lista.length} aniversariante${lista.length > 1 ? 's' : ''} em ${MESES[mesNum - 1]}` : `Ninguém faz aniversário em ${MESES[mesNum - 1]}`}
            </h2>
            {proximo ? (
              <p>
                Próximo: <b>{proximo.nome}</b>, dia {proximo.dia}
                {ehMesAtual && diasAte > 0 ? ` · falta${diasAte > 1 ? 'm' : ''} ${diasAte} dia${diasAte > 1 ? 's' : ''}` : ''}
              </p>
            ) : (
              <p>As datas vêm da ficha do RH. Peça ao RH para completar a data de nascimento.</p>
            )}
          </div>
        )}
      </div>

      {lista.length > 0 && (
        <div className="agb-list-wrap">
          <div className="agb-list-head">
            <h3 id={destaque ? 'agb-title' : undefined}><Gift size={16} /> Aniversariantes de {MESES[mesNum - 1]}</h3>
            <span>{lista.length}</span>
          </div>
          <ol className="agb-list">
            {lista.map((b) => {
              const passou = ehMesAtual && b.dia < hojeDia;
              const ehHoje = ehMesAtual && b.dia === hojeDia;
              return (
                <li key={b.id} className={(ehHoje ? 'is-today ' : '') + (passou ? 'is-past' : '')}>
                  <span className="agb-day">
                    <b>{String(b.dia).padStart(2, '0')}</b>
                    <small>{MESES[mesNum - 1].slice(0, 3)}</small>
                  </span>
                  <Foto b={b} size={40} />
                  <span className="agb-who">
                    <strong>{b.nome}{b.voce ? ' (você)' : ''}</strong>
                    <small>{[b.cargo, b.setor].filter(Boolean).join(' · ') || 'Equipe RODOVAR'}</small>
                  </span>
                  {ehHoje && <span className="agb-tag">Hoje 🎉</span>}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}

/** Chip de aniversário dentro do dia do calendário. */
export function BirthdayChip({ b }: { b: Birthday }) {
  return (
    <span className="agb-chip" title={`Aniversário de ${b.nome}`}>
      <Cake size={12} /> {primeiro(b.nome)}
    </span>
  );
}

