import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Bell, CheckCircle2, ClipboardCheck, FileCheck2, Landmark, Radar, Send, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import type { MenuSection } from '../../types';
import './MacroFlowGuide.css';

/**
 * Central de Ajuda: como funciona o fluxo macro do frete na RODOVAR
 * Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro
 */

interface Stage {
  key: string;
  step: number;
  title: string;
  who: string;
  icon: typeof Truck;
  tone: string;
  section: MenuSection;
  pageLabel: string;
  status: string[];
  does: string[];
  handoff: string;
  notice: string;
}

export const MACRO_FLOW_STAGES: Stage[] = [
  {
    key: 'expedicao',
    step: 1,
    title: 'Expedição',
    who: 'Expedição (recebe do Comercial)',
    icon: ClipboardCheck,
    tone: 'amber',
    section: 'fretes_expedicao',
    pageLabel: 'Fretes — Expedição',
    status: ['Em expedição', 'Liberado para o Monitoramento'],
    does: [
      'Recebe o frete que o Comercial confirmou em "Confirmar contratação e enviar à Expedição".',
      'Assume o frete, cadastra motorista, veículo e modalidade (frota própria, agregado ou terceiro).',
      'Divide o pagamento do motorista por percentual (70/30, 80/20, 50/50, 100% ou personalizado).',
      'Fecha o checklist 5/5, anexa os documentos do motorista e do veículo e gera a Ordem de Coleta.',
    ],
    handoff: 'Botão "Liberar para Monitoramento": o frete aparece em Fretes Ativos como "Aguardando ida à coleta".',
    notice: 'O Monitoramento passa a ver o frete na fila de coleta.',
  },
  {
    key: 'monitoramento-coleta',
    step: 2,
    title: 'Monitoramento',
    who: 'Monitoramento (coleta)',
    icon: Radar,
    tone: 'blue',
    section: 'monitora_2xr',
    pageLabel: 'MONITORA 2XR',
    status: ['Aguardando ida à coleta', 'Indo para a coleta', 'Na coleta (carregando)', 'Carregado, aguardando documentos'],
    does: [
      'No MONITORA 2XR, toca no frete: o Mapa inteligente mostra a rota inteira, o clima em cada parada e se tem chapa ou munk.',
      'Ativa o rastreio do motorista e manda o link pelo WhatsApp. Quando ele autoriza, o caminhão aparece no mapa ao vivo e a localização do frete passa a ser preenchida sozinha.',
      'Avança uma etapa por vez (nunca pula). Quando termina de carregar, marca "Carregado — aguardando emissão" e anexa a foto ou o PDF da nota fiscal.',
    ],
    handoff: 'O frete entra na fila da Emissão de Documentos, com cronômetro de espera ligado.',
    notice: 'Todo o setor de Emissão recebe aviso vermelho: "Emitir documentos — RDV-…".',
  },
  {
    key: 'emissao',
    step: 3,
    title: 'Emissão de Documento',
    who: 'Emissão de Documentos',
    icon: FileCheck2,
    tone: 'violet',
    section: 'emissao_documentos',
    pageLabel: 'Emissão de Documentos',
    status: ['Na fila', 'Em emissão', 'Documentos prontos', 'Baixa pendente', 'Baixa registrada'],
    does: [
      'Clica em "Assumir" para ficar responsável pelo frete (evita dois emitindo o mesmo).',
      'Baixa a nota fiscal que o Monitoramento mandou e emite CT-e, MDF-e, CIOT e RPA.',
      'Anexa o PDF (ou XML) de cada documento no campo certo: número, série, chave e valores são lidos sozinhos e conferidos com o frete (placa, motorista, CT-e e notas). É só confirmar.',
      'RPA: usa o RPA do próprio sistema (padrão) ou anexa o de outro sistema, que também é lido sozinho.',
      'CIOT e RPA só são exigidos de terceiro, autônomo ou veículo contratado: frota própria já vem dispensada.',
      'Cronômetro da fila: verde até 30 min, amarelo até 1 h, vermelho acima de 1 h.',
      'Depois da entrega, quem emitiu encerra o MDF-e e dá baixa no CT-e (aba "Baixas pendentes" → "Registrar baixa").',
    ],
    handoff: 'Com os 4 documentos emitidos ou dispensados, o frete volta para o Monitoramento liberar a viagem.',
    notice: 'O Monitoramento recebe: "Documentos emitidos — liberar viagem RDV-…". Os arquivos ficam no frete para baixar e mandar ao motorista. O CT-e já alimenta o controle fiscal do Financeiro.',
  },
  {
    key: 'monitoramento-viagem',
    step: 4,
    title: 'Monitoramento',
    who: 'Monitoramento (viagem e entrega)',
    icon: Truck,
    tone: 'green',
    section: 'monitora_2xr',
    pageLabel: 'MONITORA 2XR',
    status: ['Em transporte (viagem liberada)', 'No local de entrega', 'Entregue', 'Finalizado'],
    does: [
      'Baixa os documentos prontos (CT-e, MDF-e, CIOT e RPA) no quadro "Documentos da viagem" e confirma o envio ao motorista.',
      '"Em transporte" só é liberado com os documentos prontos: o sistema bloqueia antes disso.',
      'Acompanha o caminhão ao vivo no Mapa inteligente (o mapa segue o veículo) e registra ocorrências com anexo.',
      'Na entrega, anexa e confere o comprovante (canhoto) e finaliza o frete.',
    ],
    handoff: 'Ao marcar "Entregue", a Emissão é chamada para a baixa; ao finalizar com o comprovante conferido, o frete segue para o Financeiro.',
    notice: 'A Emissão recebe "Encerrar MDF-e e dar baixa no CT-e — RDV-…". O Financeiro recebe os pagamentos a fazer. O Comercial recebe cada marco da viagem.',
  },
  {
    key: 'financeiro',
    step: 5,
    title: 'Financeiro',
    who: 'Financeiro',
    icon: Landmark,
    tone: 'teal',
    section: 'financeiro',
    pageLabel: 'Financeiro',
    status: ['Adiantamento', 'Saldo', 'Pago'],
    does: [
      'Paga o adiantamento e o saldo do motorista nos percentuais definidos pela Expedição.',
      'Alertas de prazo: vermelho com mais de 6 h no adiantamento ou mais de 24 h no saldo.',
      'Anexa os comprovantes de pagamento (PIX ou banco) e confere a quitação.',
      'Não dá baixa no CT-e: isso é feito pela Emissão de Documentos, que emitiu o manifesto.',
    ],
    handoff: 'Pagamentos quitados e baixa do CT-e registrada pela Emissão: o ciclo do frete está encerrado.',
    notice: 'O histórico completo fica salvo no frete para auditoria.',
  },
];

const GOLDEN_RULES = [
  'Cada setor só vê e altera a sua etapa; quem passa adiante é sempre o setor atual.',
  'Sem os 4 documentos (CT-e, MDF-e, CIOT e RPA, ou dispensa com motivo) a viagem não sai.',
  'O frete nunca pula etapa: cada tela só deixa avançar para a etapa seguinte.',
  'O GPS do motorista só liga com a autorização dele, pelo link: ele vê o que será compartilhado e pode parar quando quiser.',
  'Sem comprovante de entrega conferido o frete não é finalizado.',
  'Quem emite o CT-e e o MDF-e é quem encerra o manifesto e dá a baixa, depois da entrega.',
  'Viagem consolidada: cada vendedor continua dono do seu frete e do seu valor; só o motorista é compartilhado.',
  'Toda passagem gera aviso no sino para o próximo setor e fica no histórico do frete.',
  'Valores do frete e do motorista ficam ocultos para quem não é do Financeiro ou da gestão.',
];

export const HELP_NEWS = [
  {
    date: '13/12/2026',
    title: 'Novo: Mapa inteligente no MONITORA 2XR',
    text: 'Ao tocar no frete aparece a rota inteira pela estrada, o clima em cada parada e no caminho, chapa e munk em cada ponto e o caminhão ao vivo pelo GPS do motorista, com efeito de aproximação. A equipe do frete (Comercial, Expedição e quem acompanha) aparece em foto.',
  },
  {
    date: '13/12/2026',
    title: 'Novo: Emissão lê os documentos sozinha',
    text: 'Anexe o PDF ou XML do CT-e, MDF-e, CIOT e RPA: número, série, chave e valores são preenchidos e conferidos com o frete. O RPA entrou como 4º documento (do sistema ou de fora).',
  },
  {
    date: '02/12/2026',
    title: 'Novo: Centro Logístico (galpões BA e SP)',
    text: 'Entradas e saídas com veículo, motorista e fotos; estoque com etiqueta e endereço por rota; Mapa Vivo com radar de permanência; transferências Guarulhos ⇄ Salvador com conferência na chegada.',
  },
  {
    date: '02/12/2026',
    title: 'Viagem consolidada: um motorista, vários vendedores',
    text: 'A Expedição junta fretes de vendedores diferentes num mesmo motorista (VG-001), com rateio automático do valor do motorista. O Monitoramento acompanha parada por parada; a Emissão faz um MDF-e só para a viagem.',
  },
  {
    date: '01/12/2026',
    title: 'Novo setor: Emissão de Documentos',
    text: 'Etapa entre os dois Monitoramentos. Fila com cronômetro, botão "Assumir" e registro de CT-e, MDF-e, CIOT e RPA. A viagem só é liberada com os 4 prontos.',
  },
  {
    date: '01/12/2026',
    title: 'Baixa do CT-e e encerramento do MDF-e pela Emissão',
    text: 'Quando a carga é entregue, a Emissão recebe o aviso e registra a baixa na aba "Baixas pendentes". O Financeiro fica só com os pagamentos.',
  },
  {
    date: '01/12/2026',
    title: 'Mural: comunicados internos sempre primeiro',
    text: 'Os comunicados da RODOVAR aparecem antes das Notícias da Estrada no Mural, no banner e no Início, mesmo quando a notícia é mais nova.',
  },
  {
    date: '01/12/2026',
    title: 'Painel TV com cena nova',
    text: 'Céu que acompanha a hora do dia, paisagem baiana, postes de LED, chuva e oficina MANUTENÇÃO com os veículos parados ou quebrados.',
  },
  {
    date: '01/12/2026',
    title: 'Fluxo macro na Ajuda',
    text: 'Esta página mostra cada etapa do frete, quem faz, o que passa adiante e quem é avisado. Toque em uma etapa para ver os detalhes.',
  },
];


const toneOf = (s: Stage) => `mfg-tone-${s.tone}`;

/** Fluxo do frete: linha do tempo com as 5 etapas e o detalhe da etapa escolhida. */
export function MacroFlowGuide({ onNavigate, canOpen }: { onNavigate: (s: MenuSection) => void; canOpen: (s: MenuSection) => boolean }) {
  const [active, setActive] = useState<string>('expedicao');
  const idx = Math.max(0, MACRO_FLOW_STAGES.findIndex((s) => s.key === active));
  const stage = MACRO_FLOW_STAGES[idx];
  const prev = MACRO_FLOW_STAGES[idx - 1];
  const next = MACRO_FLOW_STAGES[idx + 1];

  return (
    <section className="mfg" aria-labelledby="mfg-title">
      <header className="mfg-head">
        <div>
          <span className="mfg-kicker">Como funciona</span>
          <h2 id="mfg-title">Fluxo do frete, do início ao fim</h2>
          <p>Cada setor cuida de uma etapa e passa o frete adiante. Escolha uma etapa para ver o que é feito, as situações e quem é avisado.</p>
        </div>
        <dl className="mfg-facts">
          <div><dt>Etapas</dt><dd>{MACRO_FLOW_STAGES.length}</dd></div>
          <div><dt>Setores</dt><dd>{new Set(MACRO_FLOW_STAGES.map((s) => s.section)).size}</dd></div>
        </dl>
      </header>

      <ol className="mfg-track" role="tablist" aria-label="Etapas do fluxo">
        {MACRO_FLOW_STAGES.map((s, i) => {
          const state = i < idx ? 'is-past' : i === idx ? 'is-active' : '';
          return (
            <li key={s.key} className={`mfg-track-item ${toneOf(s)} ${state}`}>
              <button
                type="button"
                role="tab"
                id={`mfg-tab-${s.key}`}
                aria-selected={i === idx}
                aria-controls="mfg-panel"
                className="mfg-stage"
                onClick={() => setActive(s.key)}
              >
                <span className="mfg-node"><s.icon size={20} /></span>
                <span className="mfg-stage-text">
                  <small>Etapa {s.step}</small>
                  <strong>{s.title}</strong>
                  <em>{s.who}</em>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <article id="mfg-panel" role="tabpanel" aria-labelledby={`mfg-tab-${stage.key}`} className={`mfg-detail ${toneOf(stage)}`}>
        <header className="mfg-detail-head">
          <span className="mfg-detail-icon"><stage.icon size={22} /></span>
          <div>
            <small>Etapa {stage.step} de {MACRO_FLOW_STAGES.length} · {stage.who}</small>
            <h3>{stage.title}</h3>
          </div>
          {canOpen(stage.section) && (
            <button type="button" className="mfg-open" onClick={() => onNavigate(stage.section)}>
              Abrir {stage.pageLabel} <ArrowRight size={16} />
            </button>
          )}
        </header>

        <div className="mfg-detail-body">
          <div className="mfg-col">
            <h4>O que o setor faz</h4>
            <ul className="mfg-does">
              {stage.does.map((d) => (
                <li key={d}>
                  <CheckCircle2 size={16} />
                  <span>{d}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mfg-col">
            <h4>Situação no sistema</h4>
            <ol className="mfg-status">
              {stage.status.map((st) => (
                <li key={st}>{st}</li>
              ))}
            </ol>
          </div>
          <div className="mfg-col mfg-col--side">
            <div className="mfg-box">
              <h4><Send size={14} /> Passa adiante</h4>
              <p>{stage.handoff}</p>
            </div>
            <div className="mfg-box">
              <h4><Bell size={14} /> Quem é avisado</h4>
              <p>{stage.notice}</p>
            </div>
          </div>
        </div>

        <footer className="mfg-detail-foot">
          <button type="button" disabled={!prev} onClick={() => prev && setActive(prev.key)}>
            <ArrowLeft size={15} /> {prev ? prev.title : 'Início do fluxo'}
          </button>
          <span>{stage.step}/{MACRO_FLOW_STAGES.length}</span>
          <button type="button" disabled={!next} onClick={() => next && setActive(next.key)}>
            {next ? next.title : 'Fim do fluxo'} <ArrowRight size={15} />
          </button>
        </footer>
      </article>
    </section>
  );
}

/** Regras de ouro do processo e novidades do portal, lado a lado. */
export function HelpRulesAndNews() {
  const [allNews, setAllNews] = useState(false);
  const news = allNews ? HELP_NEWS : HELP_NEWS.slice(0, 4);
  return (
    <div className="mfg-bottom">
      <section className="mfg-card" aria-labelledby="mfg-rules-title">
        <header>
          <span className="mfg-card-icon mfg-card-icon--rules"><ShieldCheck size={18} /></span>
          <div>
            <h3 id="mfg-rules-title">Regras de ouro</h3>
            <p>O que vale para todos os setores</p>
          </div>
        </header>
        <ol className="mfg-rules">
          {GOLDEN_RULES.map((r, i) => (
            <li key={r}>
              <span>{String(i + 1).padStart(2, '0')}</span>
              <p>{r}</p>
            </li>
          ))}
        </ol>
      </section>
      <section className="mfg-card" aria-labelledby="mfg-news-title">
        <header>
          <span className="mfg-card-icon mfg-card-icon--news"><Sparkles size={18} /></span>
          <div>
            <h3 id="mfg-news-title">Novidades</h3>
            <p>Mudanças recentes no portal</p>
          </div>
        </header>
        <ul className="mfg-news">
          {news.map((n) => (
            <li key={n.title}>
              <time>{n.date}</time>
              <div>
                <strong>{n.title}</strong>
                <p>{n.text}</p>
              </div>
            </li>
          ))}
        </ul>
        {HELP_NEWS.length > 4 && (
          <button type="button" className="mfg-more" onClick={() => setAllNews((v) => !v)}>
            {allNews ? 'Mostrar menos' : `Ver todas as novidades (${HELP_NEWS.length})`}
          </button>
        )}
      </section>
    </div>
  );
}
