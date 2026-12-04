import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Camera,
  ChevronDown,
  Search,
  Truck,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  Lock,
  MapPin,
  RefreshCw,
  Share2,
  ShieldCheck,
  Smartphone,
  Upload,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  Employee,
  FreightRecord,
  PaymentInstallmentType,
  PaymentIntentRecord,
  PaymentReceiptRecord,
  PaymentReceiptUploadState,
} from '../types';
import { formatCurrencyBRL, formatFileSize } from '../lib/freightDatabase';
import {
  canAccessFinanceiroFreights,
  canConfirmFreightPayment,
  canViewFinancialValuesAndStats,
  canViewFinanceiroPageValues,
} from '../lib/permissions';
import { prepareMobileUploadFile } from '../lib/mobileFileHelper';
import { emitPortalToast } from './ui/GlobalToastViewport';
import { apiUploadFreightAttachment, getAuthHeaders } from '../lib/serverApi';
import {
  SharedReceiptDraft,
  clearSharedReceiptDraft,
  enqueueOfflinePendingReceipt,
  removeOfflinePendingReceipt,
  saveSharedDraftToDevice,
  usePWAInstall,
} from '../lib/pwaShareTarget';

interface ReceberComprovanteModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: Employee;
  initialDraft?: SharedReceiptDraft | null;
  /** Frete tocado no cartão/lista: a tela já abre com ele selecionado. */
  initialFreightId?: string | null;
  /** Parcela pedida no cartão (opcional). Sem ela, a tela escolhe a próxima parcela em aberto. */
  initialInstallment?: PaymentInstallmentType | null;
  freights: FreightRecord[];
  activeIntents: PaymentIntentRecord[];
  onReceiptSavedOnServer: (updatedFreight: FreightRecord, savedReceipt: PaymentReceiptRecord) => void;
  onRefreshData: () => Promise<void>;
}

function nextPendingInstallment(f: FreightRecord): PaymentInstallmentType {
  const advPaid = Boolean(f.adiantamentoPago || f.adiantamentoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO');
  const hasAdv = (Number(f.percentualAdiantamento) || 0) > 0 || (Number(f.valorAdiantamento) || 0) > 0;
  return hasAdv && !advPaid ? 'ADIANTAMENTO' : 'SALDO';
}

export const ReceberComprovanteModal: React.FC<ReceberComprovanteModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  initialDraft,
  initialFreightId,
  initialInstallment,
  freights: freightsFromProps,
  activeIntents,
  onReceiptSavedOnServer,
  onRefreshData,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, installApp } = usePWAInstall();
  const isTouchDevice = isIOS || isAndroid;

  // Atualizações locais de frete (ex.: canhoto anexado aqui) até a lista oficial ser recarregada
  const [freightPatches, setFreightPatches] = useState<Record<string, FreightRecord>>({});
  useEffect(() => {
    setFreightPatches({});
  }, [freightsFromProps]);
  const freights = freightsFromProps.map((f) => freightPatches[f.id] || f);

  const [freightSearch, setFreightSearch] = useState('');
  const [showAllFreights, setShowAllFreights] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [canhotoUploading, setCanhotoUploading] = useState(false);
  const [canhotoError, setCanhotoError] = useState<string | null>(null);
  const [showDeviceHelp, setShowDeviceHelp] = useState(false);

  const [draft, setDraft] = useState<SharedReceiptDraft | null>(initialDraft || null);
  const [eligibleIntents, setEligibleIntents] = useState<PaymentIntentRecord[]>(activeIntents);
  const [associationMode, setAssociationMode] = useState<
    'SINGLE_PREFILL' | 'MULTIPLE_CHOOSE' | 'MANUAL_SELECT'
  >('MANUAL_SELECT');

  const [selectedIntentId, setSelectedIntentId] = useState<string>('');
  const [selectedFreightId, setSelectedFreightId] = useState<string>('');
  const [selectedInstallment, setSelectedInstallment] =
    useState<PaymentInstallmentType>('ADIANTAMENTO');

  const [transactionCode, setTransactionCode] = useState('');
  const [observations, setObservations] = useState('');
  const [isScheduledProof, setIsScheduledProof] = useState(false);
  const [acknowledgeScheduled, setAcknowledgeScheduled] = useState(false);

  const [uploadState, setUploadState] = useState<PaymentReceiptUploadState>('RECEBIDO_NO_CELULAR');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    () => `idem-${currentUser.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const [savedReceipt, setSavedReceipt] = useState<PaymentReceiptRecord | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [isConfirmingSettlement, setIsConfirmingSettlement] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const hasFinanceiroAccess = canAccessFinanceiroFreights(currentUser);
  const canConfirmSettlement = canConfirmFreightPayment(currentUser);
  const canSeeFinancialValues = canViewFinanceiroPageValues(currentUser);
  const formatProtectedBRL = (val: number | string) =>
    canSeeFinancialValues ? formatCurrencyBRL(Number(val) || 0) : 'R$ ••••••';

  // Sync eligible intents from server for the current authenticated user
  useEffect(() => {
    if (!isOpen || !hasFinanceiroAccess) return;
    let cancelled = false;

    async function fetchUserIntents() {
      try {
        const res = await fetch('/api/pagamentos/intencoes', {
          headers: getAuthHeaders(),
          credentials: 'include',
        });
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;

        const userIntents: PaymentIntentRecord[] = Array.isArray(data.eligibleIntents)
          ? data.eligibleIntents
          : [];
        setEligibleIntents(userIntents);

        if (initialFreightId) {
          // Aberta a partir de um frete específico: mantém o frete tocado.
          setAssociationMode(userIntents.length > 1 ? 'MULTIPLE_CHOOSE' : 'MANUAL_SELECT');
          const match = userIntents.find((i) => i.freightId === initialFreightId);
          if (match) {
            setSelectedIntentId(match.id);
            setSelectedInstallment(match.installmentType);
          }
        } else if (userIntents.length === 1) {
          setAssociationMode('SINGLE_PREFILL');
          const only = userIntents[0];
          setSelectedIntentId(only.id);
          setSelectedFreightId(only.freightId);
          setSelectedInstallment(only.installmentType);
        } else if (userIntents.length > 1) {
          setAssociationMode('MULTIPLE_CHOOSE');
          // Require explicit user choice when >1 active intents exist
          setSelectedIntentId('');
          setSelectedFreightId('');
        } else {
          // Sem intenção ativa: nada é pré-selecionado sozinho (evita anexar no frete errado).
          setAssociationMode('MANUAL_SELECT');
        }
      } catch {
        // Offline fallback
        const localUserIntents = activeIntents.filter(
          (i) => i.responsibleUserId === currentUser.id && i.status === 'AGUARDANDO_COMPROVANTE'
        );
        setEligibleIntents(localUserIntents);
      }
    }

    void fetchUserIntents();
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUser.id, hasFinanceiroAccess, initialFreightId]);

  // Ao abrir: seleciona o frete tocado (ou abre a lista para escolher)
  useEffect(() => {
    if (!isOpen) return;
    setFreightSearch('');
    setCanhotoError(null);
    if (initialFreightId) {
      const f = freightsFromProps.find((x) => x.id === initialFreightId);
      if (f) {
        setSelectedFreightId(f.id);
        setSelectedInstallment(initialInstallment || nextPendingInstallment(f));
        setIsPickerOpen(false);
        return;
      }
    }
    setSelectedFreightId('');
    setSelectedIntentId('');
    setIsPickerOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialFreightId, initialInstallment]);

  useEffect(() => {
    if (initialDraft) {
      setDraft(initialDraft);
      setSavedReceipt(null);
      setErrorMessage(initialDraft.errorMessage || null);
      setUploadState(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'AGUARDANDO_ENVIO_OFFLINE'
          : 'RECEBIDO_NO_CELULAR'
      );
      setIdempotencyKey(
        `idem-${currentUser.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
    }
  }, [initialDraft, currentUser.id]);

  if (!isOpen) return null;

  const isInstallmentPaid = (f: FreightRecord, inst: PaymentInstallmentType) =>
    inst === 'ADIANTAMENTO'
      ? Boolean(f.adiantamentoPago || f.adiantamentoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO')
      : Boolean(f.saldoPago || f.saldoVerificacaoStatus === 'PAGAMENTO_CONFIRMADO');
  const hasInstallment = (f: FreightRecord, inst: PaymentInstallmentType) =>
    inst === 'ADIANTAMENTO'
      ? (Number(f.percentualAdiantamento) || 0) > 0 || (Number(f.valorAdiantamento) || 0) > 0
      : (Number(f.percentualSaldo) || 0) > 0 || (Number(f.valorSaldo) || 0) > 0;
  const isFreightFullyPaid = (f: FreightRecord) =>
    f.status === 'Pago' ||
    ((!hasInstallment(f, 'ADIANTAMENTO') || isInstallmentPaid(f, 'ADIANTAMENTO')) &&
      (!hasInstallment(f, 'SALDO') || isInstallmentPaid(f, 'SALDO')));
  const pendingLabel = (f: FreightRecord): { text: string; tone: 'amber' | 'red' | 'green' | 'slate' } => {
    if (isFreightFullyPaid(f)) return { text: 'Pago', tone: 'green' };
    if (hasInstallment(f, 'ADIANTAMENTO') && !isInstallmentPaid(f, 'ADIANTAMENTO'))
      return { text: 'Adiantamento em aberto', tone: 'amber' };
    if (f.saldoBloqueio) return { text: 'Saldo bloqueado • falta canhoto', tone: 'red' };
    return { text: 'Saldo liberado para pagar', tone: 'amber' };
  };

  const normalize = (v: unknown) =>
    String(v || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const intentFreightIds = new Set(eligibleIntents.map((i) => i.freightId));
  const searchTerm = normalize(freightSearch.trim());
  const pickerFreights = freights
    .filter((f) => showAllFreights || !isFreightFullyPaid(f) || f.id === selectedFreightId)
    .filter((f) =>
      !searchTerm
        ? true
        : normalize(
            `${f.code} ${f.cliente} ${f.favorecido} ${f.motoristaNome || ''} ${f.origem} ${f.destino}`
          ).includes(searchTerm)
    )
    .sort((a, b) => Number(intentFreightIds.has(b.id)) - Number(intentFreightIds.has(a.id)));
  const pendingCount = freights.filter((f) => !isFreightFullyPaid(f)).length;

  const handlePickFreight = (f: FreightRecord) => {
    setSelectedFreightId(f.id);
    setSelectedIntentId('');
    const intent = eligibleIntents.find((i) => i.freightId === f.id);
    if (intent) {
      setSelectedIntentId(intent.id);
      setSelectedInstallment(intent.installmentType);
    } else {
      setSelectedInstallment(nextPendingInstallment(f));
    }
    setIsPickerOpen(false);
    setErrorMessage(null);
    setCanhotoError(null);
  };

  const selectedFreight = freights.find((f) => f.id === selectedFreightId) || null;
  // Canhoto no WhatsApp: libera o saldo sem anexar o canhoto (Financeiro confirma)
  const [canhotoWhats, setCanhotoWhats] = useState(false);
  const [canhotoWhatsBusy, setCanhotoWhatsBusy] = useState(false);
  useEffect(() => setCanhotoWhats(false), [selectedFreightId]);
  const confirmCanhotoWhatsapp = async () => {
    if (!selectedFreight) return;
    setCanhotoWhatsBusy(true);
    setErrorMessage('');
    try {
      const r = await fetch(`/api/pagamentos/fretes/${encodeURIComponent(selectedFreight.id)}/canhoto-whatsapp`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({}),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Não foi possível confirmar o canhoto.');
      setCanhotoWhats(false);
      await onRefreshData();
    } catch (e) {
      setErrorMessage(e instanceof Error ? e.message : 'Falha ao confirmar o canhoto.');
    } finally {
      setCanhotoWhatsBusy(false);
    }
  };
  const activeInstallmentAmountBRL = selectedFreight
    ? selectedInstallment === 'ADIANTAMENTO'
      ? selectedFreight.valorAdiantamento
      : selectedFreight.valorSaldo
    : 0;

  const activeReceiptTitle =
    selectedInstallment === 'ADIANTAMENTO'
      ? 'Comprovante de Adiantamento'
      : 'Comprovante de Saldo';

  const existingInstallmentDoc = selectedFreight
    ? selectedInstallment === 'ADIANTAMENTO'
      ? selectedFreight.docs.comprovanteAdiantamento
      : selectedFreight.docs.comprovanteSaldo
    : undefined;

  const existingInstallmentVerification = selectedFreight
    ? selectedInstallment === 'ADIANTAMENTO'
      ? selectedFreight.adiantamentoVerificacaoStatus ||
        (selectedFreight.adiantamentoPago ? 'PAGAMENTO_CONFIRMADO' : 'SEM_COMPROVANTE')
      : selectedFreight.saldoVerificacaoStatus ||
        (selectedFreight.saldoPago ? 'PAGAMENTO_CONFIRMADO' : 'SEM_COMPROVANTE')
    : 'SEM_COMPROVANTE';

  const selectedInstallmentPaid = selectedFreight
    ? isInstallmentPaid(selectedFreight, selectedInstallment)
    : false;
  const saldoBlockedForSelected = Boolean(
    selectedFreight && selectedInstallment === 'SALDO' && !selectedInstallmentPaid && selectedFreight.saldoBloqueio
  );

  const handleCanhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !selectedFreight) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCanhotoError('Sem conexão. Para anexar o canhoto é preciso estar com internet.');
      return;
    }
    const freightAtStart = selectedFreight;
    setCanhotoUploading(true);
    setCanhotoError(null);
    try {
      const prepared = await prepareMobileUploadFile(file, {
        maxBytes: 900 * 1024,
        maxImageBytes: 900 * 1024,
      });
      const up = await apiUploadFreightAttachment(freightAtStart.id, {
        fileName: prepared.fileName,
        label: 'Canhoto de Entrega',
        category: 'COMPROVANTE_ENTREGA',
        dataUrl: prepared.dataUrl,
        conferido: true,
      });
      if (!up.ok || !up.attachment?.id) {
        throw new Error(up.error || 'Não foi possível anexar o canhoto no frete.');
      }
      const nowStr = new Date().toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const res = await fetch(`/api/pagamentos/fretes/${encodeURIComponent(freightAtStart.id)}`, {
        method: 'PUT',
        credentials: 'include',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          entregaConfirmada: true,
          entregaConfirmadaEm: freightAtStart.entregaConfirmadaEm || nowStr,
          docs: {
            ...freightAtStart.docs,
            comprovanteEntrega: {
              id: up.attachment.id,
              type: 'COMPROVANTE_ENTREGA',
              label: 'Canhoto de Entrega',
              fileName: prepared.fileName,
              mimeType: prepared.mimeType,
              sizeLabel: formatFileSize(prepared.sizeBytes),
              uploadedAt: nowStr,
              uploadedBy: currentUser.name,
              dataUrl: `/api/meus-fretes/${encodeURIComponent(freightAtStart.id)}/attachments/${encodeURIComponent(up.attachment.id)}/download`,
            },
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Canhoto anexado, mas a entrega não pôde ser confirmada no Financeiro.');
      }
      if (data.freight) {
        setFreightPatches((prev) => ({ ...prev, [freightAtStart.id]: data.freight as FreightRecord }));
      }
      emitPortalToast({
        type: 'success',
        title: `Canhoto conferido (${freightAtStart.code})`,
        message: 'Entrega comprovada. O saldo deste frete foi liberado para pagamento.',
      });
      void onRefreshData();
    } catch (err) {
      setCanhotoError(err instanceof Error ? err.message : 'Falha ao anexar o canhoto.');
    } finally {
      setCanhotoUploading(false);
    }
  };

  const handleSelectIntentOption = (intent: PaymentIntentRecord) => {
    setSelectedIntentId(intent.id);
    setSelectedFreightId(intent.freightId);
    setSelectedInstallment(intent.installmentType);
    setErrorMessage(null);
  };

  const handleManualFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const prepared = await prepareMobileUploadFile(file, { maxBytes: 10 * 1024 * 1024 });
      const newDraft: SharedReceiptDraft = {
        id: `manual-${Date.now()}`,
        createdAtIso: new Date().toISOString(),
        textOnly: false,
        fileName: prepared.fileName,
        mimeType: prepared.mimeType,
        sizeBytes: prepared.sizeBytes,
        dataUrl: prepared.dataUrl,
        fileBase64: prepared.base64,
        origin: 'ANEXACAO_MANUAL',
      };
      setDraft(newDraft);
      setSavedReceipt(null);
      setErrorMessage(null);
      setUploadState(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'AGUARDANDO_ENVIO_OFFLINE'
          : 'RECEBIDO_NO_CELULAR'
      );
      setIdempotencyKey(
        `idem-${currentUser.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      if (prepared.fileName.toLowerCase().includes('agendamento')) {
        setIsScheduledProof(true);
      }
      await saveSharedDraftToDevice(newDraft);
      emitPortalToast({
        type: 'info',
        title: 'Comprovante carregado no dispositivo',
        message: `${prepared.fileName} pronto para envio ao servidor.`,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Não foi possível ler o arquivo selecionado no dispositivo.'
      );
    }
  };

  const handleSaveReceiptToServer = async () => {
    if (!hasFinanceiroAccess) {
      setErrorMessage('Você não possui permissão para salvar comprovantes no módulo Financeiro.');
      return;
    }
    if (!selectedFreight) {
      setErrorMessage('Selecione o frete correspondente antes de salvar o comprovante.');
      return;
    }
    if (isInstallmentPaid(selectedFreight, selectedInstallment)) {
      setErrorMessage('Esta parcela já está paga. Escolha a parcela em aberto.');
      return;
    }
    if (selectedInstallment === 'SALDO' && selectedFreight.saldoBloqueio) {
      setErrorMessage(selectedFreight.saldoBloqueio.error);
      return;
    }
    if (associationMode === 'MULTIPLE_CHOOSE' && !selectedIntentId) {
      setErrorMessage(
        'Você possui mais de uma intenção de pagamento ativa. Selecione a qual intenção/frete este comprovante pertence.'
      );
      return;
    }
    if (!draft || draft.textOnly || !draft.fileBase64) {
      setErrorMessage(
        'Nenhum arquivo PDF, JPEG ou PNG válido foi anexado. Selecione um arquivo antes de salvar.'
      );
      return;
    }

    setErrorMessage(null);
    setStatusNotice(null);

    // Offline handling: Requirement 5 & 7
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setUploadState('AGUARDANDO_ENVIO_OFFLINE');
      enqueueOfflinePendingReceipt({
        id: draft.id,
        idempotencyKey,
        userId: currentUser.id,
        freightId: selectedFreight.id,
        freightCode: selectedFreight.code,
        installmentType: selectedInstallment,
        intentId: selectedIntentId || undefined,
        fileName: draft.fileName || 'comprovante.pdf',
        mimeType: draft.mimeType || 'application/pdf',
        sizeBytes: draft.sizeBytes || 0,
        fileBase64: draft.fileBase64,
        origin: draft.origin || 'COMPARTILHAMENTO',
        transactionCode: transactionCode.trim() || undefined,
        observations: observations.trim() || undefined,
        isScheduledProof,
        createdAtIso: new Date().toISOString(),
      });
      setStatusNotice(
        'Sem conexão no momento. O comprovante foi mantido como "Aguardando envio — ainda não salvo no servidor" e poderá ser enviado assim que a conexão retornar.'
      );
      return;
    }

    setUploadState('ENVIANDO');

    try {
      const res = await fetch('/api/pagamentos/comprovantes', {
        method: 'POST',
        headers: getAuthHeaders({
          'X-Idempotency-Key': idempotencyKey,
        }),
        credentials: 'include',
        body: JSON.stringify({
          freightId: selectedFreight.id,
          installmentType: selectedInstallment,
          intentId: selectedIntentId || undefined,
          origin: draft.origin || 'COMPARTILHAMENTO',
          fileName: draft.fileName || 'comprovante.pdf',
          fileBase64: draft.fileBase64,
          transactionCode: transactionCode.trim() || undefined,
          observations: observations.trim() || undefined,
          isScheduledProof,
          idempotencyKey,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setUploadState('FALHA_NO_ENVIO');
        setErrorMessage(
          data.error ||
            'Falha ao enviar o comprovante para o servidor. Você pode tentar reenviar sem duplicar o registro.'
        );
        return;
      }

      setUploadState('SALVO_NO_SERVIDOR');
      setSavedReceipt(data.receipt);
      removeOfflinePendingReceipt(idempotencyKey);
      await clearSharedReceiptDraft(draft.id);
      const noticeMsg =
        data.message ||
        'Comprovante anexado no servidor! Responsável do frete e Monitoramento notificados automaticamente.';
      setStatusNotice(noticeMsg);
      emitPortalToast({
        type: 'success',
        title: `Comprovante anexado (${selectedFreight.code})`,
        message: 'Responsável do frete e equipe de Monitoramento notificados.',
      });

      if (data.freight && data.receipt) {
        onReceiptSavedOnServer(data.freight, data.receipt);
      }
      await onRefreshData();
    } catch {
      setUploadState('FALHA_NO_ENVIO');
      setErrorMessage(
        'Erro de comunicação ao salvar no servidor. Verifique sua conexão e toque em "Tentar reenviar".'
      );
    }
  };

  const handleConfirmPaymentSettlement = async () => {
    if (!savedReceipt) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrorMessage(
        'Você está sem conexão. Algumas funções precisam de internet. A confirmação de pagamento exige comunicação ativa com o servidor.'
      );
      return;
    }
    if (!canConfirmSettlement) {
      setErrorMessage(
        'Apenas usuários com permissão de "Confirmar Liquidação de Pagamentos" podem confirmar a baixa definitiva.'
      );
      return;
    }
    if (savedReceipt.isScheduledProof && !acknowledgeScheduled) {
      setErrorMessage(
        'Confirme a caixa de verificação atestando que o agendamento foi efetivamente liquidado no banco.'
      );
      return;
    }

    setIsConfirmingSettlement(true);
    setErrorMessage(null);
    try {
      const confirmBody = {
          transactionCode: transactionCode.trim() || savedReceipt.transactionCode,
          acknowledgeScheduledProof: acknowledgeScheduled,
        };
      const confirmUrl = `/api/pagamentos/comprovantes/${savedReceipt.id}/confirmar`;
      let res = await fetch(confirmUrl, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include',
        body: JSON.stringify(confirmBody),
      });
      let data = await res.json().catch(() => ({}));
      // Mesmo comprovante já usado em outro frete/parcela: pede confirmação explícita
      if (res.status === 409 && data.code === 'DUPLICATE_PROOF_ACK_REQUIRED') {
        const proceed = window.confirm(`${data.error}\n\nDeseja confirmar o pagamento mesmo assim? A confirmação ficará registrada na auditoria.`);
        if (proceed) {
          res = await fetch(confirmUrl, {
            method: 'POST',
            headers: getAuthHeaders(),
            credentials: 'include',
            body: JSON.stringify({ ...confirmBody, acknowledgeDuplicateProof: true }),
          });
          data = await res.json().catch(() => ({}));
        }
      }
      if (!res.ok) {
        setErrorMessage(data.error || 'Não foi possível confirmar a liquidação do pagamento.');
        setIsConfirmingSettlement(false);
        return;
      }

      setSavedReceipt(data.receipt);
      setStatusNotice(
        data.message ||
          'PAGO! Pagamento confirmado. Responsável do frete e Monitoramento foram avisados.'
      );
      emitPortalToast({
        type: 'success',
        title: 'Pagamento confirmado (PAGO)',
        message: 'Comprovante validado e equipe de Monitoramento/Frete notificada.',
      });
      if (data.freight && data.receipt) {
        onReceiptSavedOnServer(data.freight, data.receipt);
      }
      await onRefreshData();
    } catch {
      setErrorMessage('Erro de conexão ao confirmar liquidação do pagamento.');
    } finally {
      setIsConfirmingSettlement(false);
    }
  };

  const renderUploadStatusBadge = () => {
    switch (uploadState) {
      case 'RECEBIDO_NO_CELULAR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
            <Smartphone className="w-3.5 h-3.5 text-amber-700" />
            Recebido no celular (Aguardando confirmação para salvar)
          </span>
        );
      case 'AGUARDANDO_ENVIO_OFFLINE':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
            <WifiOff className="w-3.5 h-3.5 text-amber-800" />
            Aguardando envio — ainda não salvo no servidor
          </span>
        );
      case 'ENVIANDO':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold bg-blue-100 text-blue-900 border border-blue-300">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
            Enviando para o servidor...
          </span>
        );
      case 'SALVO_NO_SERVIDOR':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
            Salvo no servidor
          </span>
        );
      case 'FALHA_NO_ENVIO':
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold bg-red-100 text-red-900 border border-red-300">
            <AlertTriangle className="w-3.5 h-3.5 text-red-700" />
            Falha no envio (Toque em Tentar reenviar)
          </span>
        );
    }
  };

  const toneClass = (tone: 'amber' | 'red' | 'green' | 'slate') =>
    tone === 'red'
      ? 'bg-red-50 text-red-800 border-red-200'
      : tone === 'green'
      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
      : tone === 'amber'
      ? 'bg-amber-50 text-amber-900 border-amber-200'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  const canSave =
    hasFinanceiroAccess &&
    uploadState !== 'ENVIANDO' &&
    Boolean(selectedFreight) &&
    Boolean(draft && !draft.textOnly) &&
    !selectedInstallmentPaid &&
    !saldoBlockedForSelected;

  return (
    <div className="fixed inset-0 z-[120] flex items-stretch sm:items-center justify-center bg-black/75 backdrop-blur-sm sm:p-4">
      <div className="bg-white w-full sm:max-w-2xl h-[100dvh] sm:h-auto sm:max-h-[92dvh] sm:rounded-2xl shadow-2xl sm:border border-slate-200 overflow-hidden flex flex-col">
        {/* Cabeçalho (respeita o entalhe do iPhone) */}
        <div className="bg-[#080B0D] text-white px-4 sm:px-5 pb-3 pt-[max(env(safe-area-inset-top),12px)] sm:pt-4 flex items-center justify-between gap-2 border-b-4 border-[#FFD400] shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-10 h-10 rounded-xl bg-[#FFD400] text-[#080B0D] flex items-center justify-center shadow-sm shrink-0">
              <Share2 className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-[#FFD400]">
                Rodovar Conecta • Financeiro
              </span>
              <h2 className="text-base sm:text-lg font-black tracking-tight leading-snug">
                Pagamento de frete
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors shrink-0 min-h-[44px] min-w-[44px] flex items-center justify-center"
            title="Fechar"
            aria-label="Fechar"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-3 sm:p-5 overflow-y-auto overscroll-contain space-y-3 sm:space-y-4 flex-1">
          {!hasFinanceiroAccess ? (
            <div className="p-5 rounded-xl bg-red-50 border border-red-200 text-red-900 space-y-2">
              <div className="flex items-center gap-2 font-black text-sm">
                <Lock className="w-5 h-5 text-red-600" />
                Acesso restrito ao Financeiro
              </div>
              <p className="text-sm leading-relaxed">
                Sua conta (<strong>{currentUser.name}</strong>) não tem permissão para enviar
                comprovantes de pagamento. Solicite liberação ao Administrador.
              </p>
            </div>
          ) : (
            <>
              {/* Ajuda do celular (compacta) */}
              <div className="rounded-xl bg-slate-900 text-white border border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowDeviceHelp((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-[44px] text-left"
                >
                  <span className="flex items-center gap-2 text-xs font-extrabold text-[#FFD400] min-w-0">
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {isIOS
                        ? 'iPhone: como enviar o comprovante do banco'
                        : isAndroid
                        ? 'Android: envie direto do app do banco'
                        : 'Como enviar o comprovante pelo celular'}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${showDeviceHelp ? 'rotate-180' : ''}`}
                  />
                </button>
                {showDeviceHelp && (
                  <div className="px-3.5 pb-3 space-y-2 text-xs text-slate-300 leading-relaxed">
                    {isIOS ? (
                      <>
                        <p>
                          1. No app do banco, toque em <strong>Compartilhar</strong> e escolha{' '}
                          <strong>Salvar em Arquivos</strong> (PDF) ou salve a imagem nas Fotos.
                        </p>
                        <p>
                          2. Aqui, toque em <strong>Escolher arquivo</strong> e selecione o
                          comprovante. Também pode usar <strong>Tirar foto</strong>.
                        </p>
                        <p className="text-slate-400">
                          Quer compartilhar direto do banco, sem salvar antes? Configure o atalho
                          abaixo uma única vez.
                        </p>
                        {!isInstalled && (
                          <p>
                            Para instalar o app: no Safari, toque em <strong>Compartilhar</strong>{' '}
                            e depois em <strong>Adicionar à Tela de Início</strong>.
                          </p>
                        )}
                      </>
                    ) : (
                      <>
                        <p>
                          Com o app Rodovar instalado, no app do banco toque em{' '}
                          <strong>Compartilhar</strong> e escolha <strong>Rodovar</strong>. O
                          comprovante chega direto nesta tela.
                        </p>
                        <p>
                          Ou toque em <strong>Escolher arquivo</strong> / <strong>Tirar foto</strong>{' '}
                          abaixo.
                        </p>
                      </>
                    )}
                    {isInstallable && (
                      <button
                        type="button"
                        onClick={() => void installApp()}
                        className="mt-1 px-3 py-2 min-h-[40px] rounded-lg bg-[#FFD400] text-[#080B0D] font-black text-xs"
                      >
                        Instalar app Rodovar
                      </button>
                    )}
                    {!isAndroid && (
                      <div className="mt-2 rounded-lg bg-white/5 border border-white/10 p-3 space-y-2">
                        <p className="text-[11px] font-black uppercase tracking-wide text-[#FFD400]">
                          iPhone: enviar direto pelo Compartilhar do banco (configurar 1 vez)
                        </p>
                        <ol className="list-decimal pl-4 space-y-1.5 text-xs text-slate-200">
                          <li>
                            Abra o app <strong>Atalhos</strong> e toque em <strong>+</strong>. Dê o
                            nome <strong>Rodovar Comprovante</strong>.
                          </li>
                          <li>
                            Toque no <strong>ⓘ</strong> (Detalhes) e ative{' '}
                            <strong>Mostrar na Folha de Compartilhamento</strong>. Em tipos, deixe só{' '}
                            <strong>PDFs</strong>, <strong>Imagens</strong> e <strong>Arquivos</strong>.
                          </li>
                          <li>
                            Adicione a ação <strong>Obter Conteúdo do URL</strong> com o endereço
                            abaixo. Em <strong>Mostrar Mais</strong>: Método <strong>POST</strong>,
                            Corpo da Solicitação <strong>Formulário</strong>, novo campo do tipo{' '}
                            <strong>Arquivo</strong> com a chave <strong>comprovante</strong> e o
                            valor <strong>Entrada do Atalho</strong>.
                          </li>
                          <li>
                            Adicione <strong>Obter Valor do Dicionário</strong>, com a chave{' '}
                            <strong>redirectUrl</strong>.
                          </li>
                          <li>
                            Adicione <strong>URL</strong> com o texto{' '}
                            <code className="text-[#FFD400] break-all">{typeof window !== 'undefined' ? window.location.origin : ''}</code>{' '}
                            seguido do <strong>Valor do Dicionário</strong> e, por fim,{' '}
                            <strong>Abrir URLs</strong>.
                          </li>
                        </ol>
                        <div className="flex items-center gap-2">
                          <code className="flex-1 min-w-0 text-[11px] bg-black/40 text-[#FFD400] rounded px-2 py-1.5 break-all">
                            {typeof window !== 'undefined' ? window.location.origin : ''}/receber-comprovante?format=json
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              const value = `${window.location.origin}/receber-comprovante?format=json`;
                              void navigator.clipboard
                                ?.writeText(value)
                                .then(() =>
                                  emitPortalToast({ type: 'success', title: 'Endereço copiado', message: value })
                                )
                                .catch(() => undefined);
                            }}
                            className="shrink-0 px-3 min-h-[36px] rounded-lg bg-[#FFD400] text-[#080B0D] font-black text-[11px]"
                          >
                            Copiar
                          </button>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Depois, no app do banco: <strong>Compartilhar → Rodovar Comprovante</strong>.
                          O comprovante abre nesta tela no Safari (entre no portal pelo Safari uma vez
                          e marque &quot;manter conectado&quot;).
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Banco compartilhou só texto/link */}
              {draft?.textOnly && (
                <div className="p-3.5 rounded-xl bg-amber-50 border-2 border-amber-400 text-amber-950 space-y-1.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <h4 className="text-xs font-black uppercase tracking-wide text-amber-900">
                        O banco enviou só texto ou link, sem o arquivo
                      </h4>
                      <p className="text-xs leading-relaxed">
                        Por segurança, links externos não são baixados. Salve o PDF ou a imagem no
                        celular e toque em <strong>Escolher arquivo</strong>.
                      </p>
                      {(draft.sharedText || draft.sharedUrl) && (
                        <div className="mt-1 p-2 rounded bg-white/80 border border-amber-200 text-[11px] font-mono text-slate-700 break-all">
                          {draft.sharedText || draft.sharedUrl}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 1. FRETE */}
              <section className="rounded-xl bg-slate-50 border border-slate-200 p-3 sm:p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-amber-600" />
                    1. Frete que você está pagando
                  </span>
                  {eligibleIntents.length > 0 && (
                    <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                      {eligibleIntents.length} preparado{eligibleIntents.length > 1 ? 's' : ''}
                    </span>
                  )}
                </div>

                {/* Frete selecionado (compacto) */}
                {selectedFreight && !isPickerOpen && (
                  <div className="rounded-xl bg-white border-2 border-[#080B0D] p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-black text-slate-950">
                            {selectedFreight.code}
                          </span>
                          <span
                            className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${toneClass(
                              pendingLabel(selectedFreight).tone
                            )}`}
                          >
                            {pendingLabel(selectedFreight).text}
                          </span>
                        </div>
                        <p className="text-sm font-bold text-slate-800 break-words leading-snug">
                          {selectedFreight.cliente}
                        </p>
                        <p className="text-xs text-slate-600 flex items-start gap-1 mt-0.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span className="break-words">
                            {selectedFreight.origem} → {selectedFreight.destino}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 flex items-start gap-1 mt-0.5">
                          <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                          <span className="break-words">
                            Favorecido: <strong>{selectedFreight.favorecido}</strong>
                          </span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsPickerOpen(true)}
                        className="shrink-0 px-3 min-h-[40px] rounded-lg border border-slate-300 text-slate-800 text-xs font-bold hover:bg-slate-100"
                      >
                        Trocar
                      </button>
                    </div>
                  </div>
                )}

                {/* Lista para escolher o frete */}
                {(isPickerOpen || !selectedFreight) && (
                  <div className="space-y-2">
                    {associationMode === 'MULTIPLE_CHOOSE' && (
                      <p className="text-xs font-semibold text-amber-900 bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                        Você tem mais de um pagamento preparado. Toque no frete deste comprovante.
                      </p>
                    )}
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={freightSearch}
                        onChange={(e) => setFreightSearch(e.target.value)}
                        placeholder="Buscar: RDV, cliente, motorista, cidade…"
                        className="w-full pl-9 pr-3 py-2.5 min-h-[44px] rounded-xl border border-slate-300 bg-white text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#FFD400]"
                        autoComplete="off"
                        enterKeyHint="search"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                      <span>
                        {showAllFreights
                          ? `${pickerFreights.length} frete(s)`
                          : `${pendingCount} frete(s) com parcela em aberto`}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllFreights((v) => !v)}
                        className="font-bold text-slate-800 underline underline-offset-2 min-h-[32px]"
                      >
                        {showAllFreights ? 'Só em aberto' : 'Mostrar pagos também'}
                      </button>
                    </div>
                    <div className="space-y-2 max-h-[58dvh] sm:max-h-80 overflow-y-auto overscroll-contain pr-0.5">
                      {pickerFreights.length === 0 && (
                        <div className="p-4 text-center text-sm text-slate-500 bg-white rounded-xl border border-dashed border-slate-300">
                          Nenhum frete encontrado.
                        </div>
                      )}
                      {pickerFreights.map((f) => {
                        const label = pendingLabel(f);
                        const isPicked = f.id === selectedFreightId;
                        const hasIntent = intentFreightIds.has(f.id);
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => handlePickFreight(f)}
                            className={`w-full text-left p-3 rounded-xl border-2 transition-all active:scale-[0.99] ${
                              isPicked
                                ? 'border-[#080B0D] bg-[#FFD400]/15'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-black text-sm text-slate-950">{f.code}</span>
                                  {hasIntent && (
                                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-[#080B0D] text-[#FFD400]">
                                      Preparado
                                    </span>
                                  )}
                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${toneClass(label.tone)}`}
                                  >
                                    {label.text}
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-slate-800 break-words leading-snug">
                                  {f.cliente}
                                </p>
                                <p className="text-[11px] text-slate-500 break-words">
                                  {f.origem} → {f.destino}
                                </p>
                                <p className="text-[11px] text-slate-500 break-words">
                                  {f.motoristaNome ? `Motorista: ${f.motoristaNome} • ` : ''}
                                  Favorecido: {f.favorecido}
                                </p>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {selectedFreight && (
                      <button
                        type="button"
                        onClick={() => setIsPickerOpen(false)}
                        className="w-full min-h-[40px] text-xs font-bold text-slate-700 rounded-lg border border-slate-300 bg-white"
                      >
                        Manter {selectedFreight.code}
                      </button>
                    )}
                  </div>
                )}

                {/* Parcela */}
                {selectedFreight && !isPickerOpen && (
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold uppercase text-slate-600">
                      Parcela
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(['ADIANTAMENTO', 'SALDO'] as PaymentInstallmentType[]).map((inst) => {
                        const isSelected = selectedInstallment === inst;
                        const paid = isInstallmentPaid(selectedFreight, inst);
                        const exists = hasInstallment(selectedFreight, inst);
                        const blocked = inst === 'SALDO' && !paid && Boolean(selectedFreight.saldoBloqueio);
                        const instValue =
                          inst === 'ADIANTAMENTO'
                            ? selectedFreight.valorAdiantamento
                            : selectedFreight.valorSaldo;
                        return (
                          <button
                            key={inst}
                            type="button"
                            disabled={paid || !exists}
                            onClick={() => {
                              setSelectedInstallment(inst);
                              setSelectedIntentId('');
                              setErrorMessage(null);
                            }}
                            className={`px-3 py-2 rounded-xl border-2 text-left transition-all min-h-[56px] disabled:opacity-60 disabled:cursor-not-allowed ${
                              isSelected && !paid
                                ? 'border-[#080B0D] bg-[#080B0D] text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            <div className="text-[11px] font-black uppercase">
                              {inst === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'}
                            </div>
                            <div
                              className={`text-sm font-black tabular-nums ${
                                isSelected && !paid ? 'text-[#FFD400]' : 'text-slate-900'
                              }`}
                            >
                              {!exists ? '—' : formatProtectedBRL(instValue)}
                            </div>
                            <div className="text-[10px] font-bold mt-0.5">
                              {!exists
                                ? 'Não se aplica'
                                : paid
                                ? 'Pago ✓'
                                : blocked
                                ? 'Bloqueado: falta canhoto'
                                : 'Em aberto'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    {existingInstallmentDoc && !selectedInstallmentPaid && (
                      <p className="text-[11px] text-slate-600 bg-white px-2.5 py-1.5 rounded-lg border border-slate-200 break-words">
                        Já existe um comprovante nesta parcela:{' '}
                        <strong className="break-all">{existingInstallmentDoc.fileName}</strong> (
                        {existingInstallmentVerification === 'PAGAMENTO_CONFIRMADO'
                          ? 'pagamento confirmado'
                          : 'aguardando conferência'}
                        ).
                      </p>
                    )}
                  </div>
                )}

                {/* Saldo bloqueado: anexar e conferir o canhoto aqui mesmo */}
                {saldoBlockedForSelected && selectedFreight && !isPickerOpen && (
                  <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-black text-red-900">Saldo bloqueado</p>
                        <p className="text-xs text-red-900 leading-relaxed">
                          {selectedFreight.saldoBloqueio?.error}
                        </p>
                        <p className="text-[11px] text-red-800">
                          Anexe o canhoto assinado abaixo. Ele fica registrado como conferido por{' '}
                          <strong>{currentUser.name}</strong>, com data e hora, na auditoria.
                        </p>
                      </div>
                    </div>
                    {canConfirmSettlement && (
                      <div className="rounded-lg border border-emerald-300 bg-white p-2.5 space-y-2">
                        <label className="flex items-center justify-between gap-3 cursor-pointer">
                          <span className="text-xs font-black text-emerald-900">Canhoto no WhatsApp</span>
                          <input
                            type="checkbox"
                            role="switch"
                            aria-label="Canhoto recebido pelo WhatsApp"
                            checked={canhotoWhats}
                            onChange={(e) => setCanhotoWhats(e.target.checked)}
                            className="w-10 h-5 accent-emerald-600 cursor-pointer"
                          />
                        </label>
                        {canhotoWhats && (
                          <>
                            <p className="text-[11px] text-emerald-900">
                              Confirma que o canhoto assinado chegou pelo WhatsApp. O saldo é liberado sem anexo e fica registrado em seu nome na auditoria.
                            </p>
                            <button
                              type="button"
                              disabled={canhotoWhatsBusy}
                              onClick={() => void confirmCanhotoWhatsapp()}
                              className="w-full px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black disabled:opacity-60"
                            >
                              {canhotoWhatsBusy ? 'Confirmando…' : 'Confirmar canhoto recebido no WhatsApp'}
                            </button>
                          </>
                        )}
                      </div>
                    )}
                    <input
                      id="rc-canhoto-camera"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={(e) => void handleCanhotoPick(e)}
                    />
                    <input
                      id="rc-canhoto-file"
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp,image/*,.pdf"
                      className="sr-only"
                      onChange={(e) => void handleCanhotoPick(e)}
                    />
                    <div className={`grid gap-2 ${isTouchDevice ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      {isTouchDevice && (
                        <label
                          htmlFor="rc-canhoto-camera"
                          className={`min-h-[48px] rounded-xl bg-red-700 text-white font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer ${canhotoUploading ? 'opacity-60 pointer-events-none' : ''}`}
                        >
                          <Camera className="w-4 h-4" />
                          Foto do canhoto
                        </label>
                      )}
                      <label
                        htmlFor="rc-canhoto-file"
                        className={`min-h-[48px] rounded-xl border-2 border-red-700 text-red-800 bg-white font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer ${canhotoUploading ? 'opacity-60 pointer-events-none' : ''}`}
                      >
                        {canhotoUploading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Upload className="w-4 h-4" />
                        )}
                        {canhotoUploading ? 'Enviando canhoto…' : 'Escolher arquivo'}
                      </label>
                    </div>
                    {canhotoError && (
                      <p className="text-xs font-bold text-red-800 bg-white border border-red-200 rounded-lg p-2">
                        {canhotoError}
                      </p>
                    )}
                  </div>
                )}

                {selectedFreight &&
                  !isPickerOpen &&
                  selectedInstallment === 'SALDO' &&
                  !selectedInstallmentPaid &&
                  !selectedFreight.saldoBloqueio &&
                  selectedFreight.docs?.comprovanteEntrega && (
                    <p className="text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      Entrega comprovada com canhoto conferido. Saldo liberado.
                    </p>
                  )}
              </section>

              {/* 2. COMPROVANTE */}
              {selectedFreight && !isPickerOpen && !selectedInstallmentPaid && !saldoBlockedForSelected && (
                <section className="rounded-xl bg-slate-50 border border-slate-200 p-3 sm:p-4 space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                      2. {activeReceiptTitle}
                    </span>
                    {draft && !draft.textOnly && renderUploadStatusBadge()}
                  </div>

                  <input
                    id="receber-comprovante-file-input"
                    ref={fileInputRef}
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp,image/*,.pdf,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => void handleManualFilePick(e)}
                    className="sr-only"
                  />
                  <input
                    id="receber-comprovante-camera-input"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => void handleManualFilePick(e)}
                    className="sr-only"
                  />

                  {!draft || draft.textOnly ? (
                    <div className="border-2 border-dashed border-slate-300 rounded-xl p-4 text-center bg-white space-y-3">
                      <p className="text-sm font-extrabold text-slate-900">
                        Anexe o comprovante do banco
                      </p>
                      <p className="text-[11px] text-slate-500">PDF ou foto • até 10 MB</p>
                      <div className={`grid gap-2 ${isTouchDevice ? 'grid-cols-2' : 'grid-cols-1 sm:max-w-xs sm:mx-auto'}`}>
                        {isTouchDevice && (
                          <label
                            htmlFor="receber-comprovante-camera-input"
                            className="min-h-[52px] rounded-xl border-2 border-[#080B0D] text-[#080B0D] bg-white font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Camera className="w-4 h-4" />
                            Tirar foto
                          </label>
                        )}
                        <label
                          htmlFor="receber-comprovante-file-input"
                          className="min-h-[52px] rounded-xl bg-[#080B0D] text-[#FFD400] font-black text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Upload className="w-4 h-4" />
                          Escolher arquivo
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-white rounded-xl border border-slate-200 p-3 space-y-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-slate-900 text-[#FFD400] flex items-center justify-center shrink-0 font-black text-xs">
                          {draft.mimeType === 'application/pdf' ? 'PDF' : 'IMG'}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-black text-slate-900 break-all">{draft.fileName}</p>
                          <p className="text-[11px] text-slate-500">
                            {formatFileSize(draft.sizeBytes || 0)} •{' '}
                            {draft.origin === 'COMPARTILHAMENTO' ? 'Recebido do app do banco' : 'Anexado aqui'}
                          </p>
                        </div>
                        {uploadState !== 'SALVO_NO_SERVIDOR' && (
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 min-h-[40px] rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold shrink-0"
                          >
                            Trocar
                          </button>
                        )}
                      </div>

                      {draft.dataUrl && draft.mimeType?.startsWith('image/') && (
                        <div className="rounded-lg overflow-hidden border border-slate-200 bg-slate-100 flex items-center justify-center">
                          <img
                            src={draft.dataUrl}
                            alt="Pré-visualização do comprovante"
                            className="max-h-56 w-auto object-contain"
                          />
                        </div>
                      )}

                      {uploadState !== 'SALVO_NO_SERVIDOR' && (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                ID / autenticação do PIX (opcional)
                              </label>
                              <input
                                type="text"
                                value={transactionCode}
                                onChange={(e) => setTransactionCode(e.target.value)}
                                placeholder="Ex: E2600091820261028PIX"
                                className="w-full px-3 py-2 min-h-[44px] rounded-lg border border-slate-300 text-base sm:text-xs font-mono"
                                autoCapitalize="characters"
                                autoCorrect="off"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                Observação (opcional)
                              </label>
                              <input
                                type="text"
                                value={observations}
                                onChange={(e) => setObservations(e.target.value)}
                                placeholder="Ex: PIX pela conta matriz"
                                className="w-full px-3 py-2 min-h-[44px] rounded-lg border border-slate-300 text-base sm:text-xs"
                              />
                            </div>
                          </div>
                          <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer min-h-[40px]">
                            <input
                              type="checkbox"
                              checked={isScheduledProof}
                              onChange={(e) => setIsScheduledProof(e.target.checked)}
                              className="mt-0.5 w-5 h-5 rounded border-slate-300 shrink-0"
                            />
                            <span>
                              É um <strong>comprovante de agendamento</strong> (precisa conferir a
                              compensação depois)
                            </span>
                          </label>
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}

              {selectedFreight && !isPickerOpen && selectedInstallmentPaid && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  {selectedInstallment === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} deste frete já
                  está pago.
                </div>
              )}

              {/* Erros e avisos */}
              {errorMessage && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {statusNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-sm font-bold flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p>{statusNotice}</p>
                    {savedReceipt?.isDuplicateHashWarning && (
                      <p className="text-amber-800 bg-amber-100 px-2 py-1 rounded border border-amber-300 text-xs">
                        Atenção: este arquivo é idêntico a outro comprovante já enviado (
                        {savedReceipt.duplicateOfReceiptId}). Confira antes de confirmar.
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* 3. CONFIRMAÇÃO DO PAGAMENTO */}
              {savedReceipt && (
                <section className="p-3.5 rounded-xl bg-slate-900 text-white space-y-3 border-l-4 border-[#FFD400]">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-5 h-5 text-[#FFD400]" />
                      <span className="text-xs font-black uppercase tracking-wider text-[#FFD400]">
                        3. Confirmar pagamento
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-black px-2.5 py-0.5 rounded ${
                        savedReceipt.verificationStatus === 'PAGAMENTO_CONFIRMADO'
                          ? 'bg-emerald-400 text-slate-950'
                          : 'bg-amber-400 text-slate-950'
                      }`}
                    >
                      {savedReceipt.verificationStatus === 'PAGAMENTO_CONFIRMADO'
                        ? 'PAGO'
                        : 'Aguardando confirmação'}
                    </span>
                  </div>

                  {savedReceipt.verificationStatus !== 'PAGAMENTO_CONFIRMADO' && (
                    <>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        O comprovante foi salvo. A parcela só fica como <strong>paga</strong> depois
                        que você confirmar abaixo.
                      </p>
                      {savedReceipt.isScheduledProof && (
                        <label className="flex items-start gap-2.5 text-xs text-amber-300 bg-amber-950/60 p-2.5 rounded-lg border border-amber-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={acknowledgeScheduled}
                            onChange={(e) => setAcknowledgeScheduled(e.target.checked)}
                            className="mt-0.5 w-5 h-5 shrink-0"
                          />
                          <span>
                            Confirmo que o agendamento já foi compensado no extrato da
                            transportadora.
                          </span>
                        </label>
                      )}
                      {canConfirmSettlement ? (
                        <button
                          type="button"
                          disabled={isConfirmingSettlement}
                          onClick={() => void handleConfirmPaymentSettlement()}
                          className="w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm uppercase tracking-wide transition-colors flex items-center justify-center gap-2 min-h-[52px]"
                        >
                          {isConfirmingSettlement ? (
                            <Loader2 className="w-5 h-5 animate-spin" />
                          ) : (
                            <UserCheck className="w-5 h-5" />
                          )}
                          <span className="text-center">
                            Confirmar pagamento • {formatProtectedBRL(activeInstallmentAmountBRL)}
                          </span>
                        </button>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-white/10 text-xs text-slate-300">
                          Seu perfil (<strong>{currentUser.roleTitle}</strong>) enviou o comprovante.
                          Um usuário autorizado do Financeiro, Diretoria ou Administração confirma o
                          pagamento.
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
            </>
          )}
        </div>

        {/* Rodapé fixo (respeita a barra inferior do iPhone) */}
        <div className="px-3 sm:px-5 pt-3 pb-[max(env(safe-area-inset-bottom),12px)] sm:pb-4 bg-slate-100 border-t border-slate-200 shrink-0 space-y-2">
          {selectedFreight && !isPickerOpen && (
            <p className="text-[11px] sm:text-xs text-slate-700 truncate">
              <strong className="text-slate-950">{selectedFreight.code}</strong> •{' '}
              {selectedInstallment === 'ADIANTAMENTO' ? 'Adiantamento' : 'Saldo'} •{' '}
              {formatProtectedBRL(activeInstallmentAmountBRL)} • {selectedFreight.favorecido}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 min-h-[48px] rounded-xl border border-slate-300 bg-white text-slate-700 font-bold text-sm hover:bg-slate-50"
            >
              Fechar
            </button>
            {hasFinanceiroAccess && uploadState !== 'SALVO_NO_SERVIDOR' && (
              <button
                type="button"
                disabled={!canSave}
                onClick={() => void handleSaveReceiptToServer()}
                className="flex-1 px-4 min-h-[48px] rounded-xl bg-[#FFD400] hover:bg-yellow-400 disabled:opacity-50 text-[#080B0D] font-black text-sm uppercase tracking-wide shadow-sm transition-colors inline-flex items-center justify-center gap-2"
              >
                {uploadState === 'ENVIANDO' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Enviando…</span>
                  </>
                ) : uploadState === 'FALHA_NO_ENVIO' ? (
                  <>
                    <RefreshCw className="w-4 h-4 shrink-0" />
                    <span>Tentar reenviar</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      {!selectedFreight
                        ? 'Escolha o frete'
                        : saldoBlockedForSelected
                        ? 'Anexe o canhoto'
                        : !draft || draft.textOnly
                        ? 'Anexe o comprovante'
                        : 'Salvar comprovante'}
                    </span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
