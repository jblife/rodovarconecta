import React from 'react';
import {
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  MapPin,
  MessageCircle,
  Phone,
  Share2,
  Trash2,
  Truck,
  Upload,
  AlertTriangle,
} from 'lucide-react';
import type { FreightDocumentFile, FreightRecord } from '../../types';
import {
  evaluateFreightAdiantamentoAlert,
  evaluateFreightSaldoAlert,
} from '../../lib/expeditionValidation';
import { formatIsoDateBr } from '../../lib/freightClassificationLabels';
import { pixBloqueiaPagamento } from './PixPendencia';

/**
 * Card do Financeiro (celular e computador): uma parcela de cada lado,
 * o próximo passo em destaque e os atalhos de comprovante / WhatsApp.
 */
export interface FinanceFreightCardProps {
  frete: FreightRecord;
  fmt: (v: number) => string;
  showValues: boolean;
  canPay: boolean;
  canDelete: boolean;
  uploadingCanhoto: boolean;
  busyWhats: boolean;
  onPay: (frete: FreightRecord, parcela: 'ADIANTAMENTO' | 'SALDO') => void;
  onPaySemCanhoto: (frete: FreightRecord) => void;
  onConfirmDelivery: (frete: FreightRecord) => void;
  onCanhoto: (frete: FreightRecord) => void;
  onOpenDoc: (frete: FreightRecord, doc: FreightDocumentFile) => void;
  onWhatsapp: (frete: FreightRecord) => void;
  onReceiveReceipt: (frete: FreightRecord) => void;
  onDetails: (frete: FreightRecord) => void;
  onDelete: (frete: FreightRecord) => void;
}

type Tom = 'pago' | 'atrasado' | 'pendente' | 'espera';
const TOM: Record<Tom, string> = {
  pago: 'border-emerald-300 bg-emerald-50',
  atrasado: 'border-red-300 bg-red-50',
  pendente: 'border-amber-300 bg-amber-50',
  espera: 'border-slate-200 bg-slate-50',
};
const TOM_TXT: Record<Tom, string> = {
  pago: 'text-emerald-700',
  atrasado: 'text-red-700',
  pendente: 'text-amber-800',
  espera: 'text-slate-500',
};

function Parcela(props: {
  titulo: string;
  pct: number;
  valor: string;
  tom: Tom;
  situacao: string;
  detalhe?: string;
  doc?: FreightDocumentFile;
  onDoc?: () => void;
}) {
  const { titulo, pct, valor, tom, situacao, detalhe, doc, onDoc } = props;
  return (
    <div className={`rounded-2xl border p-3 min-w-0 flex flex-col gap-1 ${TOM[tom]}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-black uppercase tracking-wide text-slate-600">{titulo}</span>
        <span className="text-[10px] font-black text-slate-500">{pct}%</span>
      </div>
      <strong className="text-[17px] leading-tight font-black text-[#11151C] tabular-nums">{valor}</strong>
      <span className={`inline-flex items-center gap-1 text-[11.5px] font-extrabold ${TOM_TXT[tom]}`}>
        {tom === 'pago' ? <CheckCircle2 size={13} /> : tom === 'atrasado' ? <AlertTriangle size={13} /> : <Clock size={13} />}
        {situacao}
      </span>
      {detalhe && <span className="text-[10.5px] text-slate-500 font-semibold leading-snug">{detalhe}</span>}
      {doc && onDoc && (
        <button
          type="button"
          onClick={onDoc}
          className="mt-1 min-h-[36px] rounded-xl bg-white border border-emerald-300 text-emerald-800 text-[11px] font-extrabold inline-flex items-center justify-center gap-1 cursor-pointer active:scale-95"
        >
          <FileText size={13} /> Ver comprovante
        </button>
      )}
    </div>
  );
}

export function FinanceFreightCard(p: FinanceFreightCardProps) {
  const { frete, fmt, canPay } = p;
  const adiantAlert = evaluateFreightAdiantamentoAlert(frete as any);
  const saldoAlert = evaluateFreightSaldoAlert(frete as any);
  const adiantAtrasado = adiantAlert.level === 'ADIANTAMENTO_ATRASADO_6H';
  const saldoAtrasado = saldoAlert.level === 'SALDO_ATRASADO_24H';
  const pago = frete.status === 'Pago' || (frete.adiantamentoPago && frete.saldoPago);
  const temCanhoto = !!frete.docs.comprovanteEntrega;
  const canhotoWhats = !!frete.canhotoWhatsappEm;
  const faltaCanhoto = !!frete.saldoBloqueio && !temCanhoto && !canhotoWhats;
  const pixTravado = pixBloqueiaPagamento(frete.pixPendencia);
  const integral = frete.percentualSaldo <= 0;

  const adTom: Tom = frete.adiantamentoPago ? 'pago' : adiantAtrasado ? 'atrasado' : 'pendente';
  const sdTom: Tom = frete.saldoPago
    ? 'pago'
    : !frete.adiantamentoPago
    ? 'espera'
    : saldoAtrasado
    ? 'atrasado'
    : 'pendente';

  const canhotoTxt = temCanhoto
    ? 'Canhoto anexado'
    : canhotoWhats
    ? frete.canhotoWhatsappObs?.toLowerCase().includes('sem canhoto')
      ? 'Pago sem canhoto'
      : 'Canhoto pelo WhatsApp'
    : 'Falta o canhoto';

  const headerTone = pago
    ? 'from-emerald-700 to-emerald-900'
    : adiantAtrasado || saldoAtrasado
    ? 'from-[#7f1010] to-[#11151C]'
    : 'from-[#11151C] to-[#1f2733]';

  const statusPill = pago
    ? { t: 'Pago integral', c: 'bg-emerald-400 text-emerald-950' }
    : adiantAtrasado
    ? { t: 'Adiantamento atrasado', c: 'bg-red-500 text-white' }
    : saldoAtrasado
    ? { t: 'Saldo atrasado', c: 'bg-red-500 text-white' }
    : !frete.adiantamentoPago
    ? { t: 'Pagar adiantamento', c: 'bg-[#FACC15] text-[#11151C]' }
    : !frete.entregaConfirmada
    ? { t: 'Em viagem', c: 'bg-sky-400 text-sky-950' }
    : { t: 'Pagar saldo', c: 'bg-[#FACC15] text-[#11151C]' };

  const pagoTotal = (frete.adiantamentoPago ? frete.valorAdiantamento : 0) + (frete.saldoPago ? frete.valorSaldo : 0);
  const pctPago = frete.valorTotal > 0 ? Math.min(100, Math.round((pagoTotal / frete.valorTotal) * 100)) : 0;
  const comprovante = frete.docs.comprovanteSaldo || frete.docs.comprovanteAdiantamento;
  const apoio = frete.pagamentoApoio;

  // Próximo passo em destaque
  let principal: React.ReactNode = null;
  const btnAmarelo =
    'w-full min-h-[48px] rounded-2xl bg-[#FACC15] hover:bg-[#FFD400] text-[#11151C] font-black text-[13.5px] inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[.98] disabled:opacity-50';
  if (pago) {
    principal = (
      <div className="w-full min-h-[48px] rounded-2xl bg-emerald-50 border border-emerald-300 text-emerald-800 font-black text-[13px] inline-flex items-center justify-center gap-2">
        <CheckCircle2 size={17} /> Frete pago integralmente
      </div>
    );
  } else if (pixTravado) {
    principal = (
      <div className="w-full rounded-2xl bg-red-50 border border-red-300 text-red-800 font-extrabold text-[12px] p-3 text-center">
        {frete.pixPendencia?.status === 'ABERTA'
          ? 'PIX ou conta errado: aguardando o Monitoramento corrigir.'
          : 'PIX corrigido: confira os dados em Detalhes antes de pagar.'}
      </div>
    );
  } else if (!frete.adiantamentoPago) {
    principal = canPay ? (
      <button type="button" className={btnAmarelo} onClick={() => p.onPay(frete, 'ADIANTAMENTO')}>
        Pagar adiantamento · {fmt(frete.valorAdiantamento)}
      </button>
    ) : null;
  } else if (!frete.saldoPago) {
    if (!frete.entregaConfirmada && !faltaCanhoto) {
      principal = (
        <button
          type="button"
          onClick={() => p.onConfirmDelivery(frete)}
          className="w-full min-h-[48px] rounded-2xl bg-sky-50 border border-sky-300 text-sky-900 font-black text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[.98]"
        >
          <Truck size={17} /> Confirmar entrega
        </button>
      );
    } else if (faltaCanhoto) {
      principal = (
        <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2">
          <button
            type="button"
            disabled={p.uploadingCanhoto}
            onClick={() => p.onCanhoto(frete)}
            className="min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[.98] disabled:opacity-60"
          >
            {p.uploadingCanhoto ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />} Anexar canhoto
          </button>
          {canPay && (
            <button
              type="button"
              onClick={() => p.onPaySemCanhoto(frete)}
              className="min-h-[48px] rounded-2xl bg-white border-2 border-[#11151C] text-[#11151C] font-black text-[12.5px] inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-[.98]"
            >
              Ignorar canhoto e pagar
            </button>
          )}
        </div>
      );
    } else if (canPay) {
      principal = (
        <button type="button" className={btnAmarelo} onClick={() => p.onPay(frete, 'SALDO')}>
          Pagar saldo · {fmt(frete.valorSaldo)}
        </button>
      );
    }
  }

  const atalho =
    'min-h-[44px] rounded-xl border text-[11.5px] font-extrabold inline-flex flex-col items-center justify-center gap-0.5 px-1 cursor-pointer active:scale-95 disabled:opacity-50';

  return (
    <article className="rv-fincard rounded-3xl overflow-hidden bg-white border border-slate-200 shadow-[0_6px_22px_rgba(17,21,28,0.07)] flex flex-col">
      {/* Faixa com as cores da empresa */}
      <header className={`relative bg-gradient-to-br ${headerTone} text-white px-4 pt-3.5 pb-3`}>
        <div className="absolute inset-x-0 bottom-0 h-[5px] bg-[repeating-linear-gradient(90deg,#FACC15_0_22px,#11151C_22px_34px)]" aria-hidden />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-black text-[#FACC15] text-[15px] tracking-tight tabular-nums">{frete.code}</span>
            {frete.unidadeOperacional && (
              <span className="text-[10px] font-black bg-white/15 rounded-md px-1.5 py-0.5 whitespace-nowrap">
                {String(frete.unidadeOperacional).split(' - ')[0]}
              </span>
            )}
          </div>
          <span className={`text-[10.5px] font-black rounded-full px-2.5 py-1 whitespace-nowrap ${statusPill.c}`}>{statusPill.t}</span>
        </div>
        <h3 className="mt-1.5 text-[16px] font-black leading-snug break-words">{frete.cliente}</h3>
        <p className="mt-0.5 text-[12px] text-white/80 font-semibold flex items-start gap-1 break-words">
          <MapPin size={13} className="text-[#FACC15] mt-[2px] shrink-0" />
          <span>{frete.origem} → {frete.destino}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-1.5 pb-1">
          {(frete.empresaMarca || 'RODOVAR') !== 'RODOVAR' && (
            <span className="text-[10px] font-black bg-white/15 rounded-md px-1.5 py-0.5">{frete.empresaMarca}</span>
          )}
          {apoio && (
            <span className="text-[10px] font-black bg-[#FACC15] text-[#11151C] rounded-md px-1.5 py-0.5">
              {apoio.tipo === 'MUNK' ? '🚛 Munk' : apoio.tipo === 'GUINDASTE' ? '🏗️ Guindaste' : apoio.tipo === 'AJUDANTE' ? 'Ajudante' : '🦺 Chapa'}
            </span>
          )}
          {frete.pagamentoParte && (
            <span className="text-[10px] font-black bg-sky-200 text-sky-900 rounded-md px-1.5 py-0.5">
              Parte {frete.pagamentoParte.numero}/{frete.pagamentoParte.total}
            </span>
          )}
          {frete.viagemProtocolo && (
            <span className="text-[10px] font-black bg-white/15 rounded-md px-1.5 py-0.5">{frete.viagemProtocolo}</span>
          )}
          <span className="text-[10px] font-bold text-white/70 px-0.5 py-0.5">
            Coleta {formatIsoDateBr(frete.dataColeta)} · Entrega {formatIsoDateBr(frete.dataEntrega)}
          </span>
        </div>
      </header>

      <div className="p-3.5 flex flex-col gap-3 flex-1">
        {/* Quem recebe */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#11151C] text-[#FACC15] font-black text-[14px] grid place-items-center shrink-0">
            {(frete.favorecido || frete.motoristaNome || '?').trim().charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-extrabold text-[#11151C] truncate">{frete.favorecido || frete.motoristaNome || 'Favorecido não informado'}</p>
            <p className="text-[11px] text-slate-500 font-semibold truncate">
              PIX {frete.tipoChavePix}: {frete.chavePix || '—'}
              {frete.banco ? ` · ${frete.banco}` : ''}
            </p>
          </div>
          {frete.motoristaTelefone && (
            <a
              href={`tel:${frete.motoristaTelefone.replace(/\D/g, '')}`}
              aria-label="Ligar para o motorista"
              className="w-10 h-10 rounded-full border border-slate-200 grid place-items-center text-slate-700 shrink-0"
            >
              <Phone size={16} />
            </a>
          )}
        </div>

        {/* As duas parcelas */}
        {p.showValues && (
          <>
            <div className={`grid gap-2 ${integral ? 'grid-cols-1' : 'grid-cols-2'}`}>
              <Parcela
                titulo={integral ? 'Pagamento' : 'Adiantamento'}
                pct={frete.percentualAdiantamento}
                valor={fmt(frete.valorAdiantamento)}
                tom={adTom}
                situacao={frete.adiantamentoPago ? 'Pago' : adiantAtrasado ? 'Atrasado' : 'A pagar'}
                detalhe={
                  frete.adiantamentoPago
                    ? frete.adiantamentoPagoEm || frete.adiantamentoConfirmadoEm
                    : frete.vencimentoAdiantamentoIso
                    ? `Vence ${formatIsoDateBr(frete.vencimentoAdiantamentoIso)}`
                    : undefined
                }
                doc={frete.docs.comprovanteAdiantamento}
                onDoc={frete.docs.comprovanteAdiantamento ? () => p.onOpenDoc(frete, frete.docs.comprovanteAdiantamento!) : undefined}
              />
              {!integral && (
                <Parcela
                  titulo="Saldo"
                  pct={frete.percentualSaldo}
                  valor={fmt(frete.valorSaldo)}
                  tom={sdTom}
                  situacao={
                    frete.saldoPago
                      ? 'Pago'
                      : !frete.adiantamentoPago
                      ? 'Depois do adiant.'
                      : saldoAtrasado
                      ? 'Atrasado'
                      : !frete.entregaConfirmada && !faltaCanhoto
                      ? 'Após a entrega'
                      : 'A pagar'
                  }
                  detalhe={frete.saldoPago ? frete.saldoPagoEm || frete.saldoConfirmadoEm : canhotoTxt}
                  doc={frete.docs.comprovanteSaldo}
                  onDoc={frete.docs.comprovanteSaldo ? () => p.onOpenDoc(frete, frete.docs.comprovanteSaldo!) : undefined}
                />
              )}
            </div>
            <div className="flex items-center gap-2" aria-label="Quanto já foi pago">
              <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-emerald-600" style={{ width: `${pctPago}%` }} />
              </div>
              <span className="text-[10.5px] font-black text-slate-500 tabular-nums">
                {fmt(pagoTotal)} de {fmt(frete.valorTotal)}
              </span>
            </div>
          </>
        )}

        {/* Canhoto e documentos */}
        <div className="flex flex-wrap gap-1.5">
          {(frete.adiantamentoPago || temCanhoto || canhotoWhats) && (<span
            className={`text-[10.5px] font-black rounded-full px-2.5 py-1 inline-flex items-center gap-1 ${
              temCanhoto || canhotoWhats ? 'bg-emerald-100 text-emerald-800' : frete.adiantamentoPago ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {temCanhoto || canhotoWhats ? <CheckCircle2 size={12} /> : <Clock size={12} />} {canhotoTxt}
          </span>)}
          {temCanhoto && (
            <button type="button" onClick={() => p.onOpenDoc(frete, frete.docs.comprovanteEntrega!)} className="text-[10.5px] font-black rounded-full px-2.5 py-1 bg-white border border-slate-200 cursor-pointer">
              Ver canhoto
            </button>
          )}
          {(['cte', 'mdfe', 'rpa'] as const).map((k) =>
            frete.docs[k] ? (
              <button
                key={k}
                type="button"
                onClick={() => p.onOpenDoc(frete, frete.docs[k]!)}
                className="text-[10.5px] font-black rounded-full px-2.5 py-1 bg-white border border-slate-200 cursor-pointer uppercase"
              >
                {k === 'mdfe' ? 'MDF-e' : k === 'cte' ? 'CT-e' : 'RPA'}
              </button>
            ) : null
          )}
        </div>

        <div className="mt-auto flex flex-col gap-2">
          {principal}
          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              disabled={!comprovante || p.busyWhats}
              onClick={() => p.onWhatsapp(frete)}
              title={comprovante ? 'Mandar o comprovante de pagamento pelo WhatsApp' : 'Ainda não tem comprovante de pagamento'}
              className={`${atalho} bg-[#25D366]/10 border-[#25D366]/50 text-[#0b7a3b]`}
            >
              {p.busyWhats ? <Loader2 size={16} className="animate-spin" /> : <MessageCircle size={16} />}
              WhatsApp
            </button>
            <button type="button" onClick={() => p.onReceiveReceipt(frete)} className={`${atalho} bg-white border-slate-200 text-slate-800`}>
              <Share2 size={16} />
              Comprovante
            </button>
            <button type="button" onClick={() => p.onDetails(frete)} className={`${atalho} bg-[#11151C] border-[#11151C] text-[#FACC15]`}>
              <FileText size={16} />
              Detalhes
            </button>
            {p.canDelete ? (
              <button type="button" onClick={() => p.onDelete(frete)} aria-label={`Excluir frete ${frete.code}`} className={`${atalho} bg-red-50 border-red-200 text-red-700`}>
                <Trash2 size={16} />
                Excluir
              </button>
            ) : (
              <button
                type="button"
                disabled={p.uploadingCanhoto}
                onClick={() => p.onCanhoto(frete)}
                className={`${atalho} bg-emerald-50 border-emerald-300 text-emerald-900`}
              >
                <Upload size={16} />
                Canhoto
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}
