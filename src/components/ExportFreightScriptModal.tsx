import React, { useMemo, useState } from 'react';
import { Check, Copy, FileText, ShieldCheck, X } from 'lucide-react';
import { UnifiedFreightRecord } from '../types';
import { generateOperationalTrafficScript } from '../lib/carrierLogos';
import { formatIsoDateBr } from '../lib/freightClassificationLabels';

interface ExportFreightScriptModalProps {
  isOpen: boolean;
  freight: UnifiedFreightRecord | null;
  includeFinancialValues: boolean;
  onClose: () => void;
  onCopied?: (freight: UnifiedFreightRecord) => void;
}

export const ExportFreightScriptModal: React.FC<ExportFreightScriptModalProps> = ({
  isOpen,
  freight,
  includeFinancialValues,
  onClose,
  onCopied,
}) => {
  const [copied, setCopied] = useState(false);

  const scriptText = useMemo(() => {
    if (!freight) return '';
    return generateOperationalTrafficScript(freight);
  }, [freight, includeFinancialValues]);

  if (!isOpen || !freight) return null;

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      onCopied?.(freight);
      setTimeout(() => setCopied(false), 2400);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = scriptText;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        onCopied?.(freight);
        setTimeout(() => setCopied(false), 2400);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Script Operacional do Frete ${freight.protocol}`}
        className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-gray-200 overflow-hidden flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-[#080B0D] text-white px-5 py-4 flex items-center justify-between gap-3 border-b border-gray-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-extrabold text-white truncate">
                Script do Frete {freight.protocol} — Rodovar Monitora
              </h3>
              <p className="text-[11px] text-gray-300 truncate">
                {freight.cliente} • Coleta {formatIsoDateBr(freight.dataColetaIso)} • {freight.origemCidadeUf} → {freight.destinoCidadeUf}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar visualização do script"
            className="p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          <div className="rounded-xl bg-[#FFFDF0] border border-[#FFD400] p-3 text-xs text-[#080B0D] flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-bold">
                Script padronizado no modelo operacional para lançamento direto no sistema Rodovar Monitora.
              </p>
              <p className="text-[11px] text-slate-700">
                {includeFinancialValues
                  ? 'Inclui dados cadastrais completos e valores financeiros autorizados para sua conta.'
                  : 'Valores em reais (R$) omitidos automaticamente conforme política de sigilo do seu perfil.'}
              </p>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-extrabold text-[#15191D]">
                Conteúdo do Script (pronto para copiar e colar)
              </label>
              <button
                type="button"
                onClick={() => void handleCopyScript()}
                className="px-3 py-1.5 rounded-lg bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] text-xs font-black inline-flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Script Copiado!' : 'Copiar Script'}</span>
              </button>
            </div>
            <textarea
              readOnly
              value={scriptText}
              rows={15}
              onClick={(e) => (e.target as HTMLTextAreaElement).select()}
              className="w-full p-3.5 rounded-xl bg-[#0B0E11] text-slate-100 border border-slate-700 text-xs font-mono leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
            />
          </div>
        </div>

        <div className="px-5 py-3.5 bg-gray-50 border-t border-gray-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-100 text-xs font-bold text-gray-700 cursor-pointer"
          >
            Fechar
          </button>
          <button
            type="button"
            onClick={() => void handleCopyScript()}
            className="px-5 py-2 rounded-xl bg-[#080B0D] hover:bg-black text-[#FFD400] text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer transition"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'Copiado para Rodovar Monitora!' : 'Copiar Script Completo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
