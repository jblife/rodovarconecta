import React, { useState } from 'react';
import { ArrowRight, Bell, CheckCircle2, ClipboardCheck, FileCheck2, Landmark, Radar, Sparkles, Truck } from 'lucide-react';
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
    section: 'fretes_ativos',
    pageLabel: 'Fretes Ativos',
    status: ['Aguardando ida à coleta', 'Indo para a coleta', 'Na coleta (carregando)', 'Carregado, aguardando documentos'],
    does: [
      'Acompanha o motorista até a coleta e registra cada etapa com o horário real do evento.',
      'Quando o caminhão termina de carregar, marca "Carregado — aguardando emissão (CT-e, MDF-e, CIOT)".',
      'Informa as notas fiscais (NF-e) da carga, que seguem junto para a Emissão.',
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
      'Registra CT-e e MDF-e (número, série e chave de 44 dígitos) e o CIOT, ou dispensa com motivo.',
      'CIOT só é exigido de terceiro, autônomo ou veículo contratado: frota própria já vem dispensada.',
      'Cronômetro da fila: verde até 30 min, amarelo até 1 h, vermelho acima de 1 h.',
      'Depois da entrega, quem emitiu encerra o MDF-e e dá baixa no CT-e (aba "Baixas pendentes" → "Registrar baixa").',
    ],
    handoff: 'Com os 3 documentos emitidos ou dispensados, o frete volta para o Monitoramento liberar a viagem.',
    notice: 'O Monitoramento recebe: "Documentos emitidos — liberar viagem RDV-…". O CT-e já alimenta o controle fiscal do Financeiro.',
  },
  {
    key: 'monitoramento-viagem',
    step: 4,
    title: 'Monitoramento',
    who: 'Monitoramento (viagem e entrega)',
    icon: Truck,
    tone: 'green',
    section: 'fretes_ativos',
    pageLabel: 'Fretes Ativos',
    status: ['Em transporte (viagem liberada)', 'No local de entrega', 'Entregue', 'Finalizado'],
    does: [
      '"Em transporte" só é liberado com CT-e, MDF-e e CIOT prontos: o sistema bloqueia antes disso.',
      'Atualiza a localização, registra ocorrências com anexo e avisa o cliente pelo rastreio.',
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
  'Sem os 3 documentos (CT-e, MDF-e e CIOT, ou dispensa com motivo) a viagem não sai.',
  'Sem comprovante de entrega conferido o frete não é finalizado.',
  'Quem emite o CT-e e o MDF-e é quem encerra o manifesto e dá a baixa, depois da entrega.',
  'Viagem consolidada: cada vendedor continua dono do seu frete e do seu valor; só o motorista é compartilhado.',
  'Toda passagem gera aviso no sino para o próximo setor e fica no histórico do frete.',
  'Valores do frete e do motorista ficam ocultos para quem não é do Financeiro ou da gestão.',
];

export const HELP_NEWS = [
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
    text: 'Etapa entre os dois Monitoramentos. Fila com cronômetro, botão "Assumir" e registro de CT-e, MDF-e e CIOT. A viagem só é liberada com os 3 prontos.',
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

export function MacroFlowGuide({ onNavigate, canOpen }: { onNavigate: (s: MenuSection) => void; canOpen: (s: MenuSection) => boolean }) {
  const [active, setActive] = useState<string>('emissao');
  const stage = MACRO_FLOW_STAGES.find((s) => s.key === active) || MACRO_FLOW_STAGES[0];

  return (
    <section className="mfg" aria-labelledby="mfg-title">
      <header className="mfg-head">
        <div>
          <span className="mfg-kicker">Como funciona</span>
          <h2 id="mfg-title">Fluxo Macro do Processo</h2>
          <p>Expedição ➔ Monitoramento ➔ Emissão de Documento ➔ Monitoramento ➔ Financeiro</p>
        </div>
      </header>

      <ol className="mfg-track" aria-label="Etapas do fluxo">
        {MACRO_FLOW_STAGES.map((s, i) => (
          <li key={s.key} className="mfg-track-item">
            <button
              type="button"
              className={`mfg-stage mfg-tone-${s.tone} ${active === s.key ? 'is-active' : ''}`}
              aria-pressed={active === s.key}
              onClick={() => setActive(s.key)}
            >
              <span className="mfg-step">{s.step}</span>
              <s.icon size={22} />
              <strong>{s.title}</strong>
              <small>{s.who}</small>
            </button>
            {i < MACRO_FLOW_STAGES.length - 1 && <ArrowRight className="mfg-arrow" size={20} aria-hidden="true" />}
          </li>
        ))}
      </ol>

      <article className={`mfg-detail mfg-tone-${stage.tone}`} aria-live="polite">
        <div className="mfg-detail-main">
          <h3>
            <span className="mfg-step">{stage.step}</span> {stage.title} <small>· {stage.who}</small>
          </h3>
          <ul className="mfg-does">
            {stage.does.map((d) => (
              <li key={d}>
                <CheckCircle2 size={16} />
                <span>{d}</span>
              </li>
            ))}
          </ul>
          <div className="mfg-status">
            {stage.status.map((st) => (
              <span key={st}>{st}</span>
            ))}
          </div>
        </div>
        <aside className="mfg-detail-side">
          <div className="mfg-box">
            <b>Passa adiante</b>
            <p>{stage.handoff}</p>
          </div>
          <div className="mfg-box">
            <b>
              <Bell size={14} /> Quem é avisado
            </b>
            <p>{stage.notice}</p>
          </div>
          {canOpen(stage.section) && (
            <button type="button" className="mfg-open" onClick={() => onNavigate(stage.section)}>
              Abrir {stage.pageLabel} <ArrowRight size={16} />
            </button>
          )}
        </aside>
      </article>

      <div className="mfg-bottom">
        <div className="mfg-rules">
          <h3>Regras de ouro</h3>
          <ul>
            {GOLDEN_RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
        <div className="mfg-news">
          <h3>
            <Sparkles size={18} /> Novidades
          </h3>
          <ul>
            {HELP_NEWS.map((n) => (
              <li key={n.title}>
                <small>{n.date}</small>
                <strong>{n.title}</strong>
                <p>{n.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
