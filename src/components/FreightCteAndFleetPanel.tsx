import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileCode2,
  FileText,
  Fuel,
  ShieldCheck,
  Truck,
  Upload,
} from 'lucide-react';
import type { FreightCteFiscalStatus, UnifiedFreightRecord } from '../types';
import {
  apiUpdateFreightCteControl,
  apiUpdateFreightOwnFleetCosts,
} from '../lib/serverApi';
import {
  COMMERCIAL_ORIGIN_LABELS,
  CTE_FISCAL_STATUS_LABELS,
  EXECUTION_MODALITY_LABELS,
  formatIsoDateBr,
} from '../lib/freightClassificationLabels';
import { formatBRLFromCentavos } from '../lib/expeditionValidation';

interface FreightCteAndFleetPanelProps {
  freight: UnifiedFreightRecord;
  readOnly?: boolean;
  onFreightUpdated?: (updated: UnifiedFreightRecord) => void;
  /**
   * 'editar': campo do número do CT-e (Monitoramento/gerente na fase de coleta).
   * 'aguardando': aviso de que o Monitoramento informa o CT-e na coleta.
   * 'leitura': só o selo com o número (padrão).
   */
  cteMode?: 'editar' | 'aguardando' | 'leitura';
}

export const FreightCteAndFleetPanel: React.FC<FreightCteAndFleetPanelProps> = ({
  freight,
  readOnly = false,
  onFreightUpdated,
  cteMode = 'leitura',
}) => {
  const [numero, setNumero] = useState(freight.cteControle?.numero || '');
  const [serie, setSerie] = useState(freight.cteControle?.serie || '1');
  const [chaveAcesso44, setChaveAcesso44] = useState(freight.cteControle?.chaveAcesso44 || '');
  const [dataEmissaoIso, setDataEmissaoIso] = useState(freight.cteControle?.dataEmissaoIso || '');
  const [emitenteNome, setEmitenteNome] = useState(freight.cteControle?.emitenteNome || '');
  const [emitenteCnpj, setEmitenteCnpj] = useState(freight.cteControle?.emitenteCnpj || '');
  const [statusFiscal, setStatusFiscal] = useState<FreightCteFiscalStatus>(
    freight.cteControle?.statusFiscal || 'PENDENTE'
  );
  const [observacoesCte, setObservacoesCte] = useState(freight.cteControle?.observacoes || '');

  // Custos Frota Própria
  const [combustivelReais, setCombustivelReais] = useState(
    freight.custosFrotaPropria ? (freight.custosFrotaPropria.combustivelCentavos / 100).toFixed(2) : '0.00'
  );
  const [pedagioReais, setPedagioReais] = useState(
    freight.custosFrotaPropria ? (freight.custosFrotaPropria.pedagioCentavos / 100).toFixed(2) : '0.00'
  );
  const [despesasReais, setDespesasReais] = useState(
    freight.custosFrotaPropria
      ? (freight.custosFrotaPropria.despesasOperacionaisCentavos / 100).toFixed(2)
      : '0.00'
  );
  const [kmPercorridos, setKmPercorridos] = useState(
    String(freight.custosFrotaPropria?.kmPercorridos || 0)
  );
  const [obsCustos, setObsCustos] = useState(freight.custosFrotaPropria?.observacoes || '');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNumero(freight.cteControle?.numero || '');
    setSerie(freight.cteControle?.serie || '1');
    setChaveAcesso44(freight.cteControle?.chaveAcesso44 || '');
    setDataEmissaoIso(freight.cteControle?.dataEmissaoIso || '');
    setEmitenteNome(freight.cteControle?.emitenteNome || '');
    setEmitenteCnpj(freight.cteControle?.emitenteCnpj || '');
    setStatusFiscal(freight.cteControle?.statusFiscal || 'PENDENTE');
    setObservacoesCte(freight.cteControle?.observacoes || '');
    setCombustivelReais(
      freight.custosFrotaPropria ? (freight.custosFrotaPropria.combustivelCentavos / 100).toFixed(2) : '0.00'
    );
    setPedagioReais(
      freight.custosFrotaPropria ? (freight.custosFrotaPropria.pedagioCentavos / 100).toFixed(2) : '0.00'
    );
    setDespesasReais(
      freight.custosFrotaPropria
        ? (freight.custosFrotaPropria.despesasOperacionaisCentavos / 100).toFixed(2)
        : '0.00'
    );
    setKmPercorridos(String(freight.custosFrotaPropria?.kmPercorridos || 0));
    setObsCustos(freight.custosFrotaPropria?.observacoes || '');
  }, [freight.id, freight.revision]);

  const handleSaveCte = async (xmlPayload?: { xmlContent: string; xmlFileName: string }) => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    const res = await apiUpdateFreightCteControl(freight.id, {
      numero: xmlPayload ? undefined : numero,
      serie: xmlPayload ? undefined : serie,
      chaveAcesso44: xmlPayload ? undefined : chaveAcesso44,
      dataEmissaoIso: xmlPayload ? undefined : dataEmissaoIso,
      emitenteNome: xmlPayload ? undefined : emitenteNome,
      emitenteCnpj: xmlPayload ? undefined : emitenteCnpj,
      statusFiscal: xmlPayload ? 'XML_IMPORTADO' : statusFiscal,
      observacoes: observacoesCte,
      ...(xmlPayload || {}),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error || 'Erro ao salvar controle de CT-e.');
      return;
    }
    if (res.freight) {
      onFreightUpdated?.(res.freight);
    }
    setFeedback(
      xmlPayload
        ? `XML do CT-e importado com sucesso! Número ${res.cteControle?.numero} / Série ${res.cteControle?.serie}.`
        : 'Controle de CT-e salvo com sucesso e registrado na auditoria.'
    );
  };

  const handleXmlFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await handleSaveCte({ xmlContent: text, xmlFileName: file.name });
    } catch {
      setError('Não foi possível ler o arquivo XML selecionado.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveOwnFleetCosts = async () => {
    setSaving(true);
    setError(null);
    setFeedback(null);
    const toCents = (v: string) =>
      Math.max(0, Math.round((Number(String(v || '0').replace(',', '.')) || 0) * 100));
    const comb = toCents(combustivelReais);
    const ped = toCents(pedagioReais);
    const desp = toCents(despesasReais);
    const res = await apiUpdateFreightOwnFleetCosts(freight.id, {
      combustivelCentavos: comb,
      pedagioCentavos: ped,
      despesasOperacionaisCentavos: desp,
      kmPercorridos: Math.max(0, Math.round(Number(kmPercorridos) || 0)),
      custoEstimadoCentavos: freight.custosFrotaPropria?.custoEstimadoCentavos || comb + ped + desp,
      custoRealizadoCentavos: comb + ped + desp,
      observacoes: obsCustos,
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error || 'Erro ao salvar custos da frota própria.');
      return;
    }
    if (res.freight) {
      onFreightUpdated?.(res.freight);
    }
    setFeedback('Custos operacionais da Frota Própria atualizados com sucesso.');
  };

  const origemKey = freight.origemComercial || 'CLIENTE_DIRETO';
  const modalidadeKey = freight.modalidadeExecucao || 'TRANSPORTADOR_TERCEIRIZADO';
  const cteStatusKey = freight.cteControle?.statusFiscal || 'PENDENTE';
  const dates = freight.datasOperacionaisResumo;

  return (
    <div className="space-y-4">
      {/* Classificação Independente (Origem Comercial x Modalidade de Execução) */}
      <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-zinc-600">Classificação:</span>
          <span
            className={`px-2.5 py-0.5 rounded-lg border font-bold ${COMMERCIAL_ORIGIN_LABELS[origemKey].badgeClass}`}
          >
            Origem: {COMMERCIAL_ORIGIN_LABELS[origemKey].label}
          </span>
          <span
            className={`px-2.5 py-0.5 rounded-lg border font-bold ${EXECUTION_MODALITY_LABELS[modalidadeKey].badgeClass}`}
          >
            Execução: {EXECUTION_MODALITY_LABELS[modalidadeKey].label}
          </span>
          {freight.fretebrasInfo?.anuncioRef && (
            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-900 font-bold">
              FreteBras Ref: {freight.fretebrasInfo.anuncioRef}
            </span>
          )}
          {freight.rotaVinculadaProtocol && (
            <span className="px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold">
              Rota: {freight.rotaVinculadaProtocol}
            </span>
          )}
        </div>
        <span
          className={`px-2.5 py-0.5 rounded-lg border font-bold ${CTE_FISCAL_STATUS_LABELS[cteStatusKey].badgeClass}`}
        >
          {CTE_FISCAL_STATUS_LABELS[cteStatusKey].label}
          {freight.cteControle?.numero ? ` • Nº ${freight.cteControle.numero}` : ''}
        </span>
      </div>

      {/* Feedback / Erros */}
      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900 font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-900 font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          {error}
        </div>
      )}

      {/* 2. NÚMERO DO CT-e (informado pelo Monitoramento / gerente na fase de coleta) */}
      {cteMode === 'editar' && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3 text-xs">
          <div>
            <h4 className="font-extrabold text-zinc-900 flex items-center gap-1.5 text-sm">
              <FileText className="w-4 h-4 text-amber-500" />
              Número do CT-e
            </h4>
            <p className="text-[11px] text-zinc-500 mt-0.5">
              Informe o número do CT-e emitido assim que o frete estiver em fase de coleta.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2.5">
            <div className="flex-1 min-w-[160px]">
              <label className="font-bold text-zinc-700 block mb-1">Número do CT-e</label>
              <input
                value={numero}
                inputMode="numeric"
                onChange={(e) => setNumero(e.target.value.replace(/\D/g, ''))}
                placeholder="Ex: 0004812"
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm font-bold"
              />
            </div>
            <div className="w-24">
              <label className="font-bold text-zinc-700 block mb-1">Série</label>
              <input
                value={serie}
                onChange={(e) => setSerie(e.target.value)}
                placeholder="1"
                className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
              />
            </div>
            <button
              type="button"
              disabled={saving || !numero.trim()}
              onClick={() => handleSaveCte()}
              className="px-4 py-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-zinc-950 font-extrabold disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar CT-e'}
            </button>
          </div>
          {freight.cteControle?.ultimaAtualizacaoEm && (
            <p className="text-[11px] text-zinc-500">
              Última atualização em {freight.cteControle.ultimaAtualizacaoEm}
              {freight.cteControle.atualizadoPorNome ? ` por ${freight.cteControle.atualizadoPorNome}` : ''}
            </p>
          )}
        </div>
      )}
      {cteMode === 'aguardando' && (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-3 text-xs text-zinc-600">
          O número do CT-e é informado pelo Monitoramento quando o frete entra na fase de coleta.
        </div>
      )}

      {/* 3. ÚLTIMA DATA DO FRETE (Calculada a partir do histórico real de veículo/motorista) */}
      {dates && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-xs space-y-2">
          <div className="font-extrabold text-amber-950 flex items-center gap-1.5">
            <Calendar className="w-4 h-4 text-amber-600" />
            Histórico Operacional Real — Veículo {freight.placaVeiculo || '—'} / Motorista {freight.motoristaNome || '—'}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-white rounded-lg p-2 border border-amber-200/70">
              <div className="text-[10px] text-zinc-500 uppercase font-bold">Último Frete Concluído</div>
              <div className="font-extrabold text-zinc-900 mt-0.5">
                {formatIsoDateBr(dates.ultimoFreteDataIso)}
              </div>
              {dates.ultimoFreteProtocol && (
                <div className="text-[10px] text-zinc-500">{dates.ultimoFreteProtocol}</div>
              )}
            </div>
            <div className="bg-white rounded-lg p-2 border border-amber-200/70">
              <div className="text-[10px] text-zinc-500 uppercase font-bold">Última Coleta</div>
              <div className="font-extrabold text-zinc-900 mt-0.5">
                {formatIsoDateBr(dates.ultimaColetaDataIso)}
              </div>
            </div>
            <div className="bg-white rounded-lg p-2 border border-amber-200/70">
              <div className="text-[10px] text-zinc-500 uppercase font-bold">Próxima Operação</div>
              <div className="font-extrabold text-zinc-900 mt-0.5">
                {formatIsoDateBr(dates.proximaOperacaoDataIso)}
              </div>
            </div>
            <div className="bg-white rounded-lg p-2 border border-amber-200/70">
              <div className="text-[10px] text-zinc-500 uppercase font-bold">Viagens Concluídas</div>
              <div className="font-extrabold text-emerald-700 mt-0.5">
                {dates.totalViagensConcluidas} viagem(ns)
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 11. CUSTOS OPERACIONAIS DA FROTA PRÓPRIA (Quando modalidade = FROTA_PROPRIA) */}
      {modalidadeKey === 'FROTA_PROPRIA' && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-extrabold text-zinc-900 flex items-center gap-1.5 text-sm">
                <Fuel className="w-4 h-4 text-emerald-600" />
                Custos Operacionais da Frota Própria (Separado de Terceiros)
              </h4>
              <p className="text-[11px] text-zinc-500">
                Controle exclusivo de despesas de viagem da Frota Rodovar (não gera repasse de frete a terceiro).
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 font-extrabold">
              Realizado: {formatBRLFromCentavos(freight.custosFrotaPropria?.custoRealizadoCentavos || 0)}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Combustível (R$)</label>
              <input
                disabled={readOnly}
                value={combustivelReais}
                onChange={(e) => setCombustivelReais(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Pedágio (R$)</label>
              <input
                disabled={readOnly}
                value={pedagioReais}
                onChange={(e) => setPedagioReais(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">Despesas Operac. (R$)</label>
              <input
                disabled={readOnly}
                value={despesasReais}
                onChange={(e) => setDespesasReais(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300"
              />
            </div>
            <div>
              <label className="font-bold text-zinc-700 block mb-1">KM Percorridos</label>
              <input
                type="number"
                disabled={readOnly}
                value={kmPercorridos}
                onChange={(e) => setKmPercorridos(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-300"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100">
            <input
              disabled={readOnly}
              value={obsCustos}
              onChange={(e) => setObsCustos(e.target.value)}
              placeholder="Observações de abastecimento, pedágio ou diária..."
              className="flex-1 px-2.5 py-1.5 rounded-lg border border-zinc-300"
            />
            {!readOnly && (
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveOwnFleetCosts}
                className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-amber-400 font-bold flex items-center gap-1.5 shrink-0"
              >
                <Truck className="w-3.5 h-3.5" />
                Salvar Custos Frota
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
