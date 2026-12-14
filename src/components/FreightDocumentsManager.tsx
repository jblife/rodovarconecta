import React, { useRef, useState } from 'react';
import {
  Upload,
  FileText,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  X,
  Download,
  Check,
  ShieldCheck,
  Plus,
  ShieldAlert,
  RotateCcw,
  Info,
} from 'lucide-react';
import {
  Employee,
  FreightAttachmentCategory,
  MandatoryFreightDocStatus,
  MandatoryFreightDocType,
  UnifiedFreightAttachment,
  UnifiedFreightHistoryEntry,
  UnifiedFreightRecord,
} from '../types';
import {
  apiDeleteAllFreightAttachments,
  apiDeleteFreightAttachment,
  apiDownloadFreightAttachment,
  apiExpedicaoAction,
  apiReclassifyFreightAttachment,
  apiUploadFreightAttachment,
  apiVerifyFreightAttachment,
} from '../lib/serverApi';
import { canAccessExpedicaoFreights, canViewFreightTeam } from '../lib/permissions';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';
import {
  classifyMandatoryDocumentByFileName,
  computeMandatoryDocumentsStatus,
  MANDATORY_FREIGHT_DOC_LABELS,
  MANDATORY_FREIGHT_DOC_TYPES,
} from '../lib/expeditionValidation';

export interface FreightDocumentsManagerProps {
  freight: UnifiedFreightRecord;
  currentUser: Employee;
  savedAttachments: UnifiedFreightAttachment[];
  onAttachmentsUpdated: (
    newAttachments: UnifiedFreightAttachment[],
    updatedFreight?: UnifiedFreightRecord,
    updatedHistorico?: UnifiedFreightHistoryEntry[]
  ) => void;
  canVerify?: boolean;
  /**
   * 'completo': todos os documentos do frete, com a conferência de CT-e, MDF-e e RPA.
   * 'motorista': só documentos do motorista e do veículo (uso da Expedição).
   */
  mode?: 'completo' | 'motorista';
}

interface QueuedFile {
  id: string;
  file: File;
  name: string;
  sizeBytes: number;
  category: FreightAttachmentCategory;
  autoClassified: boolean;
  progress: number; // 0 to 100
  status: 'PENDING' | 'UPLOADING' | 'SUCCESS' | 'ERROR';
  errorMessage?: string;
  dataUrl?: string;
}

const CATEGORY_LABELS: Record<FreightAttachmentCategory, string> = {
  COMERCIAL: 'Documento comercial',
  CTE: 'CT-e',
  MDFE: 'MDF-e',
  CIOT: 'CIOT',
  NOTA_FISCAL: 'Nota fiscal da carga',
  RPA: 'RPA',
  ORDEM_CARREGAMENTO: 'Ordem de Coleta Assinada',
  COMPROVANTE_VIDEOCHAMADA: 'Comprovação da Videochamada',
  COMPROVANTE_ENTREGA: 'Comprovante de Entrega (Canhoto)',
  COMPROVANTE_PAGAMENTO: 'Comprovante de Pagamento',
  DOC_MOTORISTA_CNH_RG: 'CNH / Identidade do Motorista',
  DOC_MOTORISTA_ANTT: 'ANTT / RNTRC',
  DOC_VEICULO_CRLV: 'CRLV do Veículo',
  DOC_MOTORISTA_RESIDENCIA: 'Comprovante de Residência',
  OUTRO: 'Outro documento',
};

/** Documentos que a Expedição anexa (motorista e veículo). */
const DRIVER_DOC_CHECKLIST: { category: FreightAttachmentCategory; hint: string }[] = [
  { category: 'DOC_MOTORISTA_CNH_RG', hint: 'CNH válida ou RG/CPF do motorista' },
  { category: 'DOC_MOTORISTA_ANTT', hint: 'Registro ANTT / RNTRC do transportador' },
  { category: 'DOC_VEICULO_CRLV', hint: 'CRLV do cavalo e das carretas' },
  { category: 'DOC_MOTORISTA_RESIDENCIA', hint: 'Comprovante recente em nome do motorista' },
];

const DRIVER_MODE_CATEGORIES: FreightAttachmentCategory[] = [
  'DOC_MOTORISTA_CNH_RG',
  'DOC_MOTORISTA_ANTT',
  'DOC_VEICULO_CRLV',
  'DOC_MOTORISTA_RESIDENCIA',
  'ORDEM_CARREGAMENTO',
  'OUTRO',
];

const ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.heic'];

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function getMandatoryStatusBadge(status: MandatoryFreightDocStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'VALIDADO':
      return {
        label: 'VALIDADO',
        className: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      };
    case 'ANEXADO':
      return {
        label: 'ANEXADO',
        className: 'bg-blue-100 text-blue-800 border-blue-300',
      };
    case 'IGNORADO':
      return {
        label: 'IGNORADO',
        className: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    default:
      return {
        label: 'PENDENTE',
        className: 'bg-red-100 text-red-800 border-red-300',
      };
  }
}

export const FreightDocumentsManager: React.FC<FreightDocumentsManagerProps> = ({
  freight,
  currentUser,
  savedAttachments,
  onAttachmentsUpdated,
  canVerify = false,
  mode = 'completo',
}) => {
  const isDriverMode = mode === 'motorista';
  const categoryOptions: FreightAttachmentCategory[] = isDriverMode
    ? DRIVER_MODE_CATEGORIES
    : (Object.keys(CATEGORY_LABELS) as FreightAttachmentCategory[]);
  const optionsIncluding = (current: FreightAttachmentCategory) =>
    categoryOptions.includes(current) ? categoryOptions : [current, ...categoryOptions];
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [batchCategory, setBatchCategory] = useState<FreightAttachmentCategory>(
    isDriverMode ? 'DOC_MOTORISTA_CNH_RG' : 'CTE'
  );
  const [isUploadingBatch, setIsUploadingBatch] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Modals for deletion confirmation
  const [deletingAtt, setDeletingAtt] = useState<UnifiedFreightAttachment | null>(null);
  const [isDeletingSingle, setIsDeletingSingle] = useState(false);
  const [showConfirmDeleteAll, setShowConfirmDeleteAll] = useState(false);
  const [isDeletingAll, setIsDeletingAll] = useState(false);

  // Modal for "Ignorar" mandatory document dispensation
  const [ignoringDocType, setIgnoringDocType] = useState<MandatoryFreightDocType | null>(null);
  const [ignoreReason, setIgnoreReason] = useState('');
  const [ignoreConfirmed, setIgnoreConfirmed] = useState(false);
  const [ignoreBusy, setIgnoreBusy] = useState(false);
  const [reclassifyingAttId, setReclassifyingAttId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const forcedCategoryRef = useRef<FreightAttachmentCategory | null>(null);

  const isAssignedOrManager =
    currentUser.accessLevel === 'ADMINISTRADOR' ||
    currentUser.accessLevel === 'DIRETORIA' ||
    freight.comercialResponsavelId === currentUser.id ||
    freight.expedicaoResponsavelId === currentUser.id ||
    freight.monitoramentoResponsavelId === currentUser.id ||
    canViewFreightTeam(currentUser);

  const canManageExpedicaoDocs =
    canVerify &&
    (currentUser.accessLevel === 'ADMINISTRADOR' ||
      currentUser.accessLevel === 'DIRETORIA' ||
      (canAccessExpedicaoFreights(currentUser) &&
        (freight.expedicaoResponsavelId === currentUser.id || canViewFreightTeam(currentUser))));

  const canBulkDelete =
    currentUser.accessLevel === 'ADMINISTRADOR' ||
    currentUser.accessLevel === 'DIRETORIA' ||
    freight.comercialResponsavelId === currentUser.id ||
    freight.expedicaoResponsavelId === currentUser.id;

  const mandatoryStatuses = computeMandatoryDocumentsStatus(freight, savedAttachments);
  const hasAnyIgnoredDoc = Object.values(mandatoryStatuses).some((s) => s === 'IGNORADO');

  const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    const explicitCategory = forcedCategoryRef.current;
    forcedCategoryRef.current = null;
    if (!fileList || fileList.length === 0) return;

    const newItems: QueuedFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const lowerName = f.name.toLowerCase();
      const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
      if (!hasValidExt) {
        setFeedback({
          type: 'error',
          message: `Extensão não permitida em "${f.name}". Envie arquivos PDF, JPG, JPEG, PNG ou WebP.`,
        });
        continue;
      }
      if (f.size <= 0) {
        setFeedback({
          type: 'error',
          message: `O arquivo "${f.name}" está vazio ou corrompido.`,
        });
        continue;
      }
      // Max 10MB per file check
      if (f.size > 10 * 1024 * 1024) {
        setFeedback({
          type: 'error',
          message: `O arquivo "${f.name}" excede o limite máximo de 10 MB.`,
        });
        continue;
      }

      const detectedByFileName = isDriverMode ? null : classifyMandatoryDocumentByFileName(f.name);
      const effectiveCategory: FreightAttachmentCategory =
        detectedByFileName || explicitCategory || batchCategory;

      newItems.push({
        id: `q-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        file: f,
        name: f.name,
        sizeBytes: f.size,
        category: effectiveCategory,
        autoClassified: Boolean(detectedByFileName),
        progress: 0,
        status: 'PENDING',
      });
    }

    setQueue((prev) => [...prev, ...newItems]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const triggerFilePickerForCategory = (cat: FreightAttachmentCategory) => {
    setBatchCategory(cat);
    forcedCategoryRef.current = cat;
    fileInputRef.current?.click();
  };

  const updateQueuedFileCategory = (id: string, nextCategory: FreightAttachmentCategory) => {
    setQueue((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, category: nextCategory, autoClassified: false } : item
      )
    );
  };

  const removeFromQueue = (id: string) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  const clearQueue = () => {
    setQueue([]);
  };

  const processUploadQueue = async (onlyFailed: boolean = false) => {
    const targets = queue.filter((item) =>
      onlyFailed ? item.status === 'ERROR' : item.status === 'PENDING' || item.status === 'ERROR'
    );
    if (targets.length === 0) return;

    setIsUploadingBatch(true);
    setFeedback(null);

    let latestAttachments = [...savedAttachments];
    let latestFreight: UnifiedFreightRecord | undefined;
    let latestHistorico: UnifiedFreightHistoryEntry[] | undefined;
    let anySuccess = false;

    for (const item of targets) {
      setQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, status: 'UPLOADING', progress: 30 } : q))
      );

      try {
        const prepared = item.dataUrl
          ? { dataUrl: item.dataUrl, fileName: item.name }
          : await prepareMobileUploadFile(item.file, { maxBytes: 10 * 1024 * 1024 });
        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, progress: 65, dataUrl: prepared.dataUrl } : q))
        );

        const res = await apiUploadFreightAttachment(freight.id, {
          fileName: prepared.fileName,
          idempotencyKey: item.id,
          category: item.category,
          label: CATEGORY_LABELS[item.category] || item.category,
          dataUrl: prepared.dataUrl,
        });

        if (res.ok && res.anexos) {
          latestAttachments = res.anexos;
          if (res.freight) latestFreight = res.freight;
          if (res.historico) latestHistorico = res.historico;
          anySuccess = true;
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: 'SUCCESS', progress: 100 } : q))
          );
        } else {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? {
                    ...q,
                    status: 'ERROR',
                    progress: 0,
                    errorMessage: res.error || 'Erro no envio.',
                  }
                : q
            )
          );
        }
      } catch (err: any) {
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: 'ERROR',
                  progress: 0,
                  errorMessage: err?.message || 'Falha de conexão.',
                }
              : q
          )
        );
      }
    }

    setIsUploadingBatch(false);
    if (anySuccess) {
      onAttachmentsUpdated(latestAttachments, latestFreight, latestHistorico);
      setFeedback({
        type: 'success',
        message: 'Documentos enviados, armazenados no servidor e vinculados ao frete com sucesso!',
      });
      setTimeout(() => {
        setQueue((prev) => prev.filter((q) => q.status !== 'SUCCESS'));
      }, 2500);
    }
  };

  const handleVerify = async (att: UnifiedFreightAttachment, nextVal: boolean) => {
    setFeedback(null);
    try {
      const res = await apiVerifyFreightAttachment(freight.id, att.id, nextVal);
      if (res.ok && res.anexos) {
        onAttachmentsUpdated(res.anexos, res.freight, res.historico);
        setFeedback({
          type: 'success',
          message: nextVal
            ? `Documento "${att.fileName}" (${CATEGORY_LABELS[att.category] || att.category}) VALIDADO com sucesso!`
            : `Validação de "${att.fileName}" desmarcada.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível atualizar a validação do documento.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Falha de conexão ao validar o documento.',
      });
    }
  };

  const handleReclassifyAttachment = async (
    att: UnifiedFreightAttachment,
    nextCategory: FreightAttachmentCategory
  ) => {
    if (att.category === nextCategory) return;
    setFeedback(null);
    setReclassifyingAttId(att.id);
    try {
      const res = await apiReclassifyFreightAttachment(
        freight.id,
        att.id,
        nextCategory,
        CATEGORY_LABELS[nextCategory] || nextCategory
      );
      if (res.ok && res.anexos) {
        onAttachmentsUpdated(res.anexos, res.freight, res.historico);
        setFeedback({
          type: 'success',
          message: `Classificação de "${att.fileName}" corrigida para ${CATEGORY_LABELS[nextCategory] || nextCategory}.`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível reclassificar o documento.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Falha de conexão ao reclassificar o documento.',
      });
    } finally {
      setReclassifyingAttId(null);
    }
  };

  const openIgnoreModal = (docType: MandatoryFreightDocType) => {
    setIgnoringDocType(docType);
    setIgnoreReason('');
    setIgnoreConfirmed(false);
  };

  const handleConfirmIgnoreDocument = async () => {
    if (!ignoringDocType) return;
    const trimmedReason = ignoreReason.trim();
    if (trimmedReason.length < 3) {
      setFeedback({
        type: 'error',
        message: 'Informe uma justificativa obrigatória (mínimo 3 caracteres) para dispensar o documento.',
      });
      return;
    }
    if (!ignoreConfirmed) {
      setFeedback({
        type: 'error',
        message: 'Marque a confirmação antes de concluir a dispensa documental.',
      });
      return;
    }

    setIgnoreBusy(true);
    setFeedback(null);
    try {
      const res = await apiExpedicaoAction(freight.id, {
        baseRevision: freight.revision,
        action: 'IGNORAR_DOCUMENTO_OBRIGATORIO',
        docType: ignoringDocType,
        motivo: trimmedReason,
        confirmed: true,
      });
      if (res.ok && res.freight) {
        onAttachmentsUpdated(res.anexos || savedAttachments, res.freight, res.historico);
        setFeedback({
          type: 'success',
          message: `Dispensa de ${MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].short} registrada com auditoria.`,
        });
        setIgnoringDocType(null);
        setIgnoreReason('');
        setIgnoreConfirmed(false);
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível registrar a dispensa do documento.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Falha de conexão ao registrar dispensa documental.',
      });
    } finally {
      setIgnoreBusy(false);
    }
  };

  const handleUndoIgnoreDocument = async (docType: MandatoryFreightDocType) => {
    setIgnoreBusy(true);
    setFeedback(null);
    try {
      const res = await apiExpedicaoAction(freight.id, {
        baseRevision: freight.revision,
        action: 'DESFAZER_DISPENSA_DOCUMENTO',
        docType,
      });
      if (res.ok && res.freight) {
        onAttachmentsUpdated(res.anexos || savedAttachments, res.freight, res.historico);
        setFeedback({
          type: 'success',
          message: `Dispensa de ${MANDATORY_FREIGHT_DOC_LABELS[docType].short} desfeita (histórico preservado).`,
        });
      } else {
        setFeedback({
          type: 'error',
          message: res.error || 'Não foi possível desfazer a dispensa documental.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Falha de conexão ao desfazer dispensa documental.',
      });
    } finally {
      setIgnoreBusy(false);
    }
  };

  const handleDeleteSingleConfirm = async () => {
    if (!deletingAtt) return;
    setIsDeletingSingle(true);
    try {
      const res = await apiDeleteFreightAttachment(freight.id, deletingAtt.id);
      if (res.ok && res.anexos) {
        onAttachmentsUpdated(res.anexos, res.freight);
        setFeedback({ type: 'success', message: 'Documento excluído com sucesso.' });
        setDeletingAtt(null);
      } else {
        setFeedback({ type: 'error', message: res.error || 'Erro ao excluir documento.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Falha ao excluir documento.' });
    } finally {
      setIsDeletingSingle(false);
    }
  };

  const handleDeleteAllConfirm = async () => {
    setIsDeletingAll(true);
    try {
      const res = await apiDeleteAllFreightAttachments(freight.id);
      if (res.ok) {
        onAttachmentsUpdated([], res.freight);
        setFeedback({ type: 'success', message: 'Todos os documentos foram excluídos com sucesso.' });
        setShowConfirmDeleteAll(false);
      } else {
        setFeedback({ type: 'error', message: res.error || 'Erro ao excluir documentos.' });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', message: err?.message || 'Falha ao excluir documentos.' });
    } finally {
      setIsDeletingAll(false);
    }
  };

  const failedCount = queue.filter((q) => q.status === 'ERROR').length;
  const pendingCount = queue.filter((q) => q.status === 'PENDING').length;

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{feedback.message}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Conferência Específica de Documentos Obrigatórios: CT-e, MDF-e e RPA */}
      {canVerify && !isDriverMode && (
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-3.5 shadow-2xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-xs font-extrabold text-[#15191D] uppercase tracking-wider">
                Conferência de Documentos Obrigatórios (CT-e, MDF-e e RPA)
              </h4>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Para liberar ao Monitoramento, CT-e, MDF-e e RPA devem estar{' '}
                <strong className="text-slate-700">VALIDADOS</strong> ou possuir{' '}
                <strong className="text-slate-700">dispensa autorizada</strong>.
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
              <Info className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <span>Triagem automática por nome do arquivo ativa</span>
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
            <strong>Aviso de Classificação Preliminar:</strong> A identificação automática pelo nome do arquivo
            (CT-e, MDF-e, RPA) é apenas uma classificação preliminar para triagem operacional, não
            constituindo comprovação de autenticidade fiscal. Caso necessário, ajuste a classificação manualmente abaixo.
          </div>

          {hasAnyIgnoredDoc && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex items-start gap-2.5 text-xs text-amber-950">
              <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-extrabold">
                  Alerta de Pendência Documental — Dispensa Interna Ativa
                </p>
                <p className="text-[11px] text-amber-900 leading-relaxed">
                  A dispensa permite avançar no fluxo operacional interno, mas não declara regularidade fiscal
                  nem substitui documentos exigidos legalmente. Pendência mantida para acompanhamento.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {MANDATORY_FREIGHT_DOC_TYPES.map((docType) => {
              const status = mandatoryStatuses[docType];
              const badge = getMandatoryStatusBadge(status);
              const docMeta = MANDATORY_FREIGHT_DOC_LABELS[docType];
              const matchingAtts = savedAttachments.filter((a) => a.category === docType);
              const activeDispensation = freight.documentosObrigatoriosDispensas?.[docType];

              return (
                <div
                  key={docType}
                  className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 transition-colors ${
                    status === 'VALIDADO'
                      ? 'bg-emerald-50/40 border-emerald-200'
                      : status === 'IGNORADO'
                      ? 'bg-amber-50/40 border-amber-200'
                      : status === 'ANEXADO'
                      ? 'bg-blue-50/30 border-blue-200'
                      : 'bg-slate-50/70 border-slate-200'
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-xs font-extrabold text-[#15191D] block">
                          {docMeta.short}
                        </span>
                        <span className="text-[10px] text-slate-500 block leading-tight">
                          {docMeta.full}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded border shrink-0 ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    {matchingAtts.length > 0 ? (
                      <div className="space-y-1.5 pt-1">
                        {matchingAtts.map((att) => (
                          <div
                            key={att.id}
                            className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-bold text-slate-800 truncate" title={att.fileName}>
                                {att.fileName}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {att.sizeLabel || formatBytes(att.sizeBytes)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              {att.conferido ? (
                                <span className="text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" />
                                  Validado por {att.conferidoPorNome || 'Expedição'}
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-blue-700">
                                  Aguardando validação
                                </span>
                              )}
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    apiDownloadFreightAttachment(freight.id, att.id, att.fileName)
                                  }
                                  className="px-1.5 py-0.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 text-[10px] font-bold cursor-pointer"
                                  title="Baixar arquivo"
                                >
                                  Baixar
                                </button>
                                {canManageExpedicaoDocs && (
                                  <button
                                    type="button"
                                    onClick={() => handleVerify(att, !att.conferido)}
                                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold cursor-pointer transition ${
                                      att.conferido
                                        ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                        : 'bg-[#080B0D] text-[#FFD400] hover:bg-slate-800'
                                    }`}
                                  >
                                    {att.conferido ? '✓ Validado' : 'Validar'}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500 italic">
                        Nenhum arquivo classificado como {docMeta.short}.
                      </p>
                    )}

                    {status === 'IGNORADO' && activeDispensation && activeDispensation.ignored && (
                      <div className="p-2.5 rounded-lg bg-amber-100/70 border border-amber-300 text-[11px] text-amber-950 space-y-1">
                        <div className="font-extrabold flex items-center justify-between gap-1">
                          <span>Dispensa Justificada</span>
                          <span className="text-[10px] font-normal text-amber-800">
                            {activeDispensation.ignoredAtFormatted}
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-900 break-words">
                          <strong>Motivo:</strong> {activeDispensation.reason}
                        </p>
                        <p className="text-[10px] text-amber-800">
                          <strong>Responsável:</strong> {activeDispensation.ignoredByName}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Card Footer Actions */}
                  <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-1.5">
                    <button
                      type="button"
                      onClick={() => triggerFilePickerForCategory(docType)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-[11px] font-bold cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Anexar {docMeta.short}</span>
                    </button>

                    {canManageExpedicaoDocs && status !== 'VALIDADO' && status !== 'IGNORADO' && (
                      <button
                        type="button"
                        disabled={ignoreBusy}
                        onClick={() => openIgnoreModal(docType)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold cursor-pointer"
                        title={`Dispensar ${docMeta.short} mediante justificativa obrigatória`}
                      >
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        <span>Ignorar</span>
                      </button>
                    )}

                    {canManageExpedicaoDocs && status === 'IGNORADO' && (
                      <button
                        type="button"
                        disabled={ignoreBusy}
                        onClick={() => handleUndoIgnoreDocument(docType)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold cursor-pointer"
                        title="Desfazer dispensa mantendo o histórico de auditoria"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Desfazer dispensa</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Select files bar */}
      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="text-xs font-extrabold text-[#15191D]">
              {isDriverMode ? 'Adicionar Documentos do Motorista' : 'Adicionar Documentos do Frete'}
            </span>
            <p className="text-[11px] text-slate-500">
              {isDriverMode
                ? 'Escolha o tipo do documento e selecione os arquivos (PDF ou foto). Você pode corrigir o tipo antes ou depois do envio.'
                : 'Arquivos com nome contendo CT-e, MDF-e ou RPA são classificados automaticamente. Você pode corrigir a categoria antes ou depois do envio.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={batchCategory}
              onChange={(e) => setBatchCategory(e.target.value as FreightAttachmentCategory)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium text-slate-800"
            >
              {categoryOptions.map((catKey) => (
                <option key={catKey} value={catKey}>
                  {CATEGORY_LABELS[catKey]}
                </option>
              ))}
            </select>

            <input
              id="freight-docs-manager-input"
              ref={fileInputRef}
              type="file"
              multiple
              accept="application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic"
              onChange={handleFilesSelected}
              className="sr-only"
            />

            <label
              htmlFor="freight-docs-manager-input"
              className="inline-flex items-center gap-1.5 bg-[#FFD400] hover:bg-[#ffdf33] text-[#080B0D] font-extrabold px-3.5 py-2 rounded-lg text-xs cursor-pointer shadow-xs min-h-[38px]"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Escolher Arquivos (Múltiplos)</span>
            </label>
          </div>
        </div>

        {/* Upload Queue Section */}
        {queue.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                Fila de Envio ({queue.length} arquivo(s))
              </span>
              <div className="flex items-center gap-2">
                {failedCount > 0 && (
                  <button
                    type="button"
                    disabled={isUploadingBatch}
                    onClick={() => processUploadQueue(true)}
                    className="text-[11px] font-bold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg border border-amber-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Reenviar {failedCount} com falha</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isUploadingBatch}
                  onClick={clearQueue}
                  className="text-[11px] font-bold text-slate-500 hover:text-red-600 px-2 py-1"
                >
                  Limpar fila
                </button>
                <button
                  type="button"
                  disabled={isUploadingBatch || (pendingCount === 0 && failedCount === 0)}
                  onClick={() => processUploadQueue(false)}
                  className="inline-flex items-center gap-1.5 bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] text-xs font-extrabold px-3.5 py-1 rounded-lg cursor-pointer disabled:opacity-40"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {isUploadingBatch ? 'Enviando...' : `Enviar ${pendingCount + failedCount} Arquivo(s)`}
                  </span>
                </button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto space-y-1.5 divide-y divide-slate-100 pr-1">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="pt-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-semibold text-slate-800 truncate">{item.name}</span>
                      <span className="text-[10px] text-slate-400">({formatBytes(item.sizeBytes)})</span>
                      {item.autoClassified && (
                        <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded">
                          Auto: {CATEGORY_LABELS[item.category] || item.category}
                        </span>
                      )}
                    </div>

                    {/* Progress Bar */}
                    {item.status === 'UPLOADING' && (
                      <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden mt-1">
                        <div
                          className="bg-[#FFD400] h-full transition-all duration-300"
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                    )}
                    {item.status === 'ERROR' && (
                      <p className="text-[10px] font-bold text-red-600 mt-0.5">
                        {item.errorMessage || 'Falha no envio.'}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.status !== 'UPLOADING' && item.status !== 'SUCCESS' && (
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updateQueuedFileCategory(item.id, e.target.value as FreightAttachmentCategory)
                        }
                        aria-label={`Classificação de ${item.name}`}
                        className="px-2 py-1 rounded border border-slate-300 text-[11px] bg-white font-semibold text-slate-800"
                      >
                        {optionsIncluding(item.category).map((catKey) => (
                          <option key={catKey} value={catKey}>
                            {CATEGORY_LABELS[catKey] || catKey}
                          </option>
                        ))}
                      </select>
                    )}
                    {item.status === 'SUCCESS' && (
                      <span className="text-emerald-600 flex items-center gap-1 font-bold text-[11px]">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Enviado</span>
                      </span>
                    )}
                    {item.status === 'UPLOADING' && (
                      <span className="text-slate-500 font-bold text-[11px]">Enviando...</span>
                    )}
                    {item.status === 'ERROR' && (
                      <span className="text-red-600 font-bold text-[11px]">Falhou</span>
                    )}
                    {item.status !== 'UPLOADING' && item.status !== 'SUCCESS' && (
                      <button
                        type="button"
                        onClick={() => removeFromQueue(item.id)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        title="Remover da fila"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Saved Attachments List */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-extrabold text-[#15191D]">
              Documentos Salvos no Servidor ({savedAttachments.length})
            </span>
          </div>

          {canBulkDelete && savedAttachments.length > 0 && (
            <button
              type="button"
              onClick={() => setShowConfirmDeleteAll(true)}
              className="text-[11px] font-bold text-red-600 hover:text-red-800 hover:bg-red-50 px-2.5 py-1 rounded-lg border border-red-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Excluir Todos os Documentos</span>
            </button>
          )}
        </div>

        {savedAttachments.length === 0 ? (
          <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 text-slate-400 text-xs">
            Nenhum documento salvo ou anexado a este frete ainda.
          </div>
        ) : (
          <div className="space-y-2">
            {savedAttachments.map((att) => (
              <div
                key={att.id}
                className="p-3 bg-white border border-slate-200/90 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAssignedOrManager ? (
                      <select
                        value={att.category}
                        disabled={reclassifyingAttId === att.id}
                        onChange={(e) =>
                          handleReclassifyAttachment(
                            att,
                            e.target.value as FreightAttachmentCategory
                          )
                        }
                        title="Corrigir classificação do documento"
                        className="text-[10px] font-extrabold bg-[#080B0D] text-[#FFD400] px-2 py-0.5 rounded cursor-pointer border border-slate-700"
                      >
                        {optionsIncluding(att.category).map((catKey) => (
                          <option key={catKey} value={catKey} className="bg-white text-slate-900">
                            {CATEGORY_LABELS[catKey] || catKey}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-[10px] font-extrabold bg-[#080B0D] text-[#FFD400] px-2 py-0.5 rounded">
                        {CATEGORY_LABELS[att.category] || att.category}
                      </span>
                    )}
                    <span className="text-xs font-bold text-slate-900 truncate">{att.fileName}</span>
                    {att.sizeBytes && (
                      <span className="text-[10px] text-slate-400 font-mono">
                        ({formatBytes(att.sizeBytes)})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-1">
                    <span>Enviado por: {att.uploadedByName || 'Colaborador'}</span>
                    <span>•</span>
                    <span>{att.uploadedAtFormatted}</span>
                    {att.conferido && (
                      <>
                        <span>•</span>
                        <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 inline-flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>Validado por {att.conferidoPorNome} ({att.conferidoEmFormatado})</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {/* Download Button */}
                  <button
                    type="button"
                    onClick={() => apiDownloadFreightAttachment(freight.id, att.id, att.fileName)}
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1 text-xs font-bold cursor-pointer"
                    title="Baixar documento oficial"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Baixar</span>
                  </button>

                  {/* Verify / Conferir Button */}
                  {canVerify && isAssignedOrManager && (
                    <button
                      type="button"
                      onClick={() => handleVerify(att, !att.conferido)}
                      className={`p-1.5 rounded-lg inline-flex items-center gap-1 text-xs font-bold cursor-pointer transition ${
                        att.conferido
                          ? 'bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
                      }`}
                      title={att.conferido ? 'Desmarcar validação' : 'Validar documento'}
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>{att.conferido ? '✓ Validado' : 'Validar'}</span>
                    </button>
                  )}

                  {/* Delete Single Button (Requires Confirmation) */}
                  {isAssignedOrManager && (
                    <button
                      type="button"
                      onClick={() => setDeletingAtt(att)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 transition cursor-pointer"
                      title="Excluir documento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Confirmation Modal: Ignorar Documento Obrigatório (CT-e, MDF-e ou RPA) */}
      {ignoringDocType && (
        <div className="fixed inset-0 z-60 bg-[#080B0D]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-amber-300 max-w-lg w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-[#15191D]">
                    Ignorar Documento Obrigatório:{' '}
                    {MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].short}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].full}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={ignoreBusy}
                onClick={() => setIgnoringDocType(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
              <p className="font-bold">Aviso de Compliance Operacional e Fiscal:</p>
              <p className="text-[11px] text-amber-900 leading-relaxed">
                A dispensa permite avançar no fluxo interno para o Monitoramento, mas{' '}
                <strong>
                  não declara regularidade fiscal nem substitui documentos exigidos legalmente
                </strong>
                . O frete ficará sinalizado com alerta de pendência documental e a justificativa será
                registrada com seu usuário ({currentUser.name}), data e hora.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-extrabold text-slate-700 uppercase tracking-wider mb-1">
                Justificativa Obrigatória *
              </label>
              <textarea
                rows={3}
                value={ignoreReason}
                onChange={(e) => setIgnoreReason(e.target.value)}
                placeholder={`Descreva o motivo operacional para dispensar o ${MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].short} neste momento...`}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#080B0D]"
              />
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ignoreConfirmed}
                onChange={(e) => setIgnoreConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-300"
              />
              <span>
                Confirmo a dispensa interna de{' '}
                <strong>{MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].short}</strong> sob minha
                responsabilidade ({currentUser.name}) e estou ciente da manutenção do alerta de
                pendência documental.
              </span>
            </label>

            <div className="pt-2 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={ignoreBusy}
                onClick={() => setIgnoringDocType(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={ignoreBusy || ignoreReason.trim().length < 3 || !ignoreConfirmed}
                onClick={handleConfirmIgnoreDocument}
                className="px-4 py-1.5 rounded-lg bg-[#080B0D] hover:bg-slate-800 text-[#FFD400] text-xs font-extrabold cursor-pointer disabled:opacity-40"
              >
                {ignoreBusy
                  ? 'Registrando...'
                  : `Confirmar Dispensa de ${MANDATORY_FREIGHT_DOC_LABELS[ignoringDocType].short}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete Single Attachment */}
      {deletingAtt && (
        <div className="fixed inset-0 z-60 bg-[#080B0D]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-300 max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-100 text-[#E5252A] flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#15191D]">Excluir documento salvo?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Confirma a exclusão definitiva do arquivo <strong>"{deletingAtt.fileName}"</strong>? Esta ação não pode ser desfeita.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingSingle}
                onClick={() => setDeletingAtt(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingSingle}
                onClick={handleDeleteSingleConfirm}
                className="px-3.5 py-1.5 rounded-lg bg-[#E5252A] hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {isDeletingSingle ? 'Excluindo...' : 'Sim, Excluir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal: Delete All Attachments */}
      {showConfirmDeleteAll && (
        <div className="fixed inset-0 z-60 bg-[#080B0D]/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-red-300 max-w-md w-full p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-100 text-[#E5252A] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-[#15191D]">Excluir TODOS os documentos?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Confirma a remoção de todos os <strong>{savedAttachments.length}</strong> documentos salvos deste frete? Esta ação é irreversível e ficará registrada na auditoria.
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isDeletingAll}
                onClick={() => setShowConfirmDeleteAll(false)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isDeletingAll}
                onClick={handleDeleteAllConfirm}
                className="px-3.5 py-1.5 rounded-lg bg-[#E5252A] hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
              >
                {isDeletingAll ? 'Excluindo...' : 'Excluir Todos os Documentos'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

