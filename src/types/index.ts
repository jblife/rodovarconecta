export type UserRole = 'FUNCIONARIO' | 'ADMINISTRADOR' | 'DIRETORIA';

export type AccountApprovalStatus = 'PENDENTE' | 'APROVADO' | 'RECUSADO' | 'SUSPENSO';

export type Department =
  | 'Administrativo'
  | 'Operacional'
  | 'Recursos Humanos'
  | 'Financeiro'
  | 'Segurança'
  | 'Diretoria'
  | 'Logística'
  | 'Comercial'
  | 'Expedição'
  | 'Monitoramento'
  | 'Emissão de Documentos'
  | 'Painel TV';

export type MenuSection =
  | 'inicio'
  | 'estatisticas'
  | 'clientes'
  | 'painel_tv'
  | 'motoristas_bloqueados'
  | 'escritorio_gerente'
  | 'atendimento_rh'
  | 'rh_pessoas'
  | 'monitora_2xr'
  | 'comunicados'
  | 'fretes_comercial'
  | 'propostas_frete'
  | 'fretes_expedicao'
  | 'acompanhamento_cte'
  | 'fretes_ativos'
  | 'roteirizacao'
  | 'frota_rodovar'
  | 'autorizacoes_coleta'
  | 'emissao_documentos'
  | 'centro_logistico'
  | 'solicitacoes'
  | 'financeiro'
  | 'agenda'
  | 'documentos'
  | 'diretorio'
  | 'mensagens'
  | 'sala_reuniao'
  | 'perfil'
  | 'administracao'
  | 'ajuda'
  | 'fluxo_notificacoes';

export interface Employee {
  accessProfile?: import('../lib/accessPolicy').AccessProfile;
  id: string;
  name: string;
  email: string;
  login?: string;
  password?: string;
  mustChangePassword?: boolean;
  roleTitle: string;
  department: Department;
  accessLevel: UserRole;
  avatar: string;
  hasCustomAvatar?: boolean;
  approvalStatus?: AccountApprovalStatus;
  requestedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  statusReason?: string;
  migratedFromGoogle?: boolean;
  phoneExt: string;
  joinedAt: string;
  active: boolean;
  location?: string;
  phone?: string;
  role?: string;
  permissoesPaginas?: string[];
  notificationPreferences?: PortalNotificationPreferences;
  coverUrl?: string;
}

export interface PortalNotificationPreferences {
  comunicados: boolean;
  fretesMovimentacoes: boolean;
  ocorrenciasMonitoramento: boolean;
  financeiroPagamentos: boolean;
  solicitacoesPrazos: boolean;
  agendaEventos: boolean;
}

export const DEFAULT_PORTAL_NOTIFICATION_PREFERENCES: PortalNotificationPreferences = {
  comunicados: true,
  fretesMovimentacoes: true,
  ocorrenciasMonitoramento: true,
  financeiroPagamentos: true,
  solicitacoesPrazos: true,
  agendaEventos: true,
};

export interface AccessDecisionRecord {
  id: string;
  targetUserId: string;
  targetName: string;
  targetLogin: string;
  adminId: string;
  adminName: string;
  action: 'APROVAR' | 'RECUSAR' | 'SUSPENDER' | 'ALTERAR_PERMISSOES';
  newStatus: AccountApprovalStatus;
  accessLevel: UserRole;
  permissoesPaginas: string[];
  reason?: string;
  timestampIso: string;
  timestampFormatted: string;
}

export interface WelcomeBannerItem {
  id: string;
  imageUrl: string;
  altText: string;
  isDecorative: boolean;
  focusX: number; // 0 to 100
  focusY: number; // 0 to 100
  width?: number;
  height?: number;
}

export interface SystemConfig {
  revision: number;
  updatedAtIso: string;
  updatedBy: string;
  sidebarPoster: {
    imageUrl: string;
    focusX: number;
    focusY: number;
    width?: number;
    height?: number;
  };
  topHeader: {
    imageUrl: string;
    focusX: number;
    focusY: number;
    width?: number;
    height?: number;
  };
  welcomeBanner: {
    carouselEnabled: boolean;
    intervalSeconds: number; // 3 to 15, default 5
    items: WelcomeBannerItem[]; // 1 to 5 items
  };
  defaultAvatar: {
    imageUrl: string;
    width?: number;
    height?: number;
  };
  profileCover?: {
    imageUrl: string;
    focusX: number;
    focusY: number;
    width?: number;
    height?: number;
  };
}

export type AnnouncementCategory =
  | 'Notícias da Estrada'
  | 'Comunicado Geral'
  | 'Importante'
  | 'Urgente'
  | 'Recursos Humanos'
  | 'Segurança'
  | 'Operacional'
  | 'Eventos'
  | 'Diretoria';

export interface AnnouncementComment {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  authorAvatar: string;
  content: string;
  createdAt: string;
}

export interface AnnouncementReadReceipt {
  userId: string;
  userName: string;
  department: Department;
  confirmedAt: string;
}

export interface AnnouncementEditEntry {
  id: string;
  editedAt: string;
  editorName: string;
  editorRole: string;
  note: string;
}

export interface AnnouncementAttachment {
  name: string;
  size: string;
  type: string;
  url?: string;
}

export interface Announcement {
  id: string;
  title: string;
  summary: string;
  content: string;
  authorName: string;
  department: Department;
  dateFormatted: string;
  createdAtIso: string;
  coverImage?: string;
  category: AnnouncementCategory;
  priority: 'Normal' | 'Importante' | 'Urgente';
  targetAudience: Department | 'Todos';
  requireReadConfirmation: boolean;
  pinned?: boolean;
  archived?: boolean;
  likes: string[]; // array of userIds
  comments: AnnouncementComment[];
  readReceipts: AnnouncementReadReceipt[];
  attachments?: AnnouncementAttachment[];
  editHistory?: AnnouncementEditEntry[];
  pdfUrl?: string;
}

export type RequestStatus =
  | 'Aberta'
  | 'Em análise'
  | 'Em andamento'
  | 'Aguardando funcionário'
  | 'Concluída'
  | 'Cancelada';

export interface RequestHistoryEntry {
  id: string;
  timestamp: string;
  actorName: string;
  action: string;
  note?: string;
}

export interface InternalRequest {
  completedAtIso?: string;
  attachments?: RequestAttachment[];
  assignedToId?: string;
  assignedToName?: string;
  id: string;
  protocol: string;
  requesterId: string;
  requesterName: string;
  requesterDepartment: Department;
  targetDepartment: Department;
  subject: string;
  description: string;
  priority: 'Baixa' | 'Média' | 'Alta' | 'Urgente';
  status: RequestStatus;
  createdAtIso: string;
  originalDueAtIso: string; // 48 hours from creation
  currentDueAtIso: string;
  attachmentName?: string;
  escalatedToDiretoria?: boolean;
  history: RequestHistoryEntry[];
}

export interface RequestAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  uploadedById: string;
  createdAtIso: string;
}

export interface FinancialDeadlineNotificationMeta {
  freightId: string;
  protocol: string;
  installmentId: string;
  installmentLabel: string;
  valorCentavos: number;
  valorFormatted: string;
  responsavelNome: string;
  vencimentoIso: string;
  vencimentoFormatted: string;
  paymentStatus: 'NO_PRAZO' | 'VENCIDO' | 'ATRASADO_CRITICO' | 'PAGO';
  delayMs: number;
  delayHours: number;
  delayLabel: string;
  paid: boolean;
}

export interface CorporateNotification {
  id: string;
  type: 'comunicado' | 'solicitacao' | 'evento' | 'documento' | 'mensagem' | 'prazo' | 'alerta_sla';
  dotColor: 'red' | 'yellow' | 'blue';
  title: string;
  subtitle: string;
  timeLabel: string;
  read: boolean;
  targetSection: MenuSection;
  targetId?: string;
  recipientId?: string;
  publicationId?: string;
  createdAtIso?: string;
  dedupeKey?: string;
  financialDeadlineMeta?: FinancialDeadlineNotificationMeta;
}

export interface CorporateEvent {
  id: string;
  day: string;
  monthShort: string;
  dateIso: string;
  time: string;
  location: string;
  title: string;
  organizer: string;
  department: Department | 'Empresa';
  badgeLabel:
    | 'Importante'
    | 'Evento'
    | 'Reunião'
    | 'Treinamento'
    | 'TREINAMENTO SSMA'
    | 'REUNIÃO EXECUTIVA'
    | 'INTEGRAÇÃO RH';
  badgeColor: 'red' | 'blue' | 'gray';
  description: string;
  attendees: string[]; // userIds
  pdfUrl?: string;
}

export type DocumentCategory =
  | 'Políticas da Empresa'
  | 'Manual do Colaborador'
  | 'Recursos Humanos'
  | 'Segurança do Trabalho'
  | 'Formulários'
  | 'Treinamentos'
  | 'Documentos Administrativos';

export interface DocumentAttachmentItem {
  id: string;
  name: string;
  size: string;
  fileType: 'PDF' | 'DOC' | 'DOCX' | 'XLS' | 'XLSX' | string;
  url?: string;
  dataBase64?: string;
}

export interface CorporateDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  version: string;
  updatedAt: string;
  author: string;
  size: string;
  fileType: 'PDF' | 'DOCX' | 'XLSX' | 'DOC' | 'XLS' | string;
  allowedDepartments: 'Todos' | Department[];
  description: string;
  contentPreview: string;
  pdfUrl?: string;
  attachments?: DocumentAttachmentItem[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  text: string;
  timestamp: string;
  status: 'delivered' | 'read';
  attachment?: string;
  attachmentSize?: string;
  mediaType?: 'image' | 'video' | 'audio' | 'document';
  mediaUrl?: string;
  audioDuration?: string;
  forwardedFrom?: string;
  reactions?: string[];
  pinned?: boolean;
}

export interface ChatThread {
  id: string;
  isGroup: boolean;
  name: string;
  roleOrDept: string;
  department?: Department | 'Todos';
  avatar?: string;
  unreadCount: number;
  participantsCount?: number;
  participantIds?: string[];
  pinnedNotice?: string;
  time?: string;
  messages: ChatMessage[];
}

export interface EmployeeInvite {
  id: string;
  fullName: string;
  email: string;
  roleTitle: string;
  department: Department;
  accessLevel: UserRole;
  token: string;
  createdAt?: string;
  expiresAt: string;
  status: 'Pendente' | 'Ativado' | 'Expirado';
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actor: string;
  role: UserRole;
  action: string;
  details: string;
}

export type ActiveCarrierBrand = 'RODOVAR' | 'VL TRANSPORTES' | 'RCK FLUX LOG LTDA';
export type CarrierBrand = ActiveCarrierBrand | 'AXD';

// Unidades padrão + filiais cadastradas na Administração (nome livre, ex.: 'BA - Feira de Santana')
export type OperationalUnit = 'BA - Salvador' | 'SP - Guarulhos' | (string & {});

export type FreightRuleType = '70_30' | 'INTEGRAL_100' | 'PERSONALIZADO';

export type PaymentCalculationMode = 'PERCENTUAL' | 'VALOR';

export interface FreightPaymentInstallment {
  id: string;
  numero: number;
  tipo: 'ADIANTAMENTO' | 'PARCELA' | 'SALDO';
  descricao: string;
  percentual: number;
  valorCentavos: number;
  vencimentoIso: string;
  condicaoVencimento?: string;
  pago?: boolean;
  pagoEmIso?: string;
  pagoEmFormatado?: string;
}

export interface FreightPaymentConditionsConfig {
  modoCalculo: PaymentCalculationMode;
  preset?: '70_30' | '80_20' | '50_50' | '100_0' | 'LIVRE';
  resumoTexto: string;
  valorTotalCentavos: number;
  adiantamentoPercentual: number;
  adiantamentoCentavos: number;
  vencimentoAdiantamentoIso?: string;
  condicaoAdiantamento?: string;
  saldoPercentual: number;
  saldoCentavos: number;
  vencimentoSaldoIso?: string;
  condicaoSaldo?: string;
  parcelas: FreightPaymentInstallment[];
}

export type FreightStatus =
  | 'Pendente Adiantamento'
  | 'Adiantamento Pago'
  | 'Aguardando Entrega'
  | 'Pendente Saldo'
  | 'Pago';

export interface FreightDocumentFile {
  id: string;
  type: 'CT-e' | 'MDF-e' | 'RPA' | 'COMPROVANTE_ADIANTAMENTO' | 'COMPROVANTE_SALDO' | 'COMPROVANTE_ENTREGA';
  label: string;
  fileName: string;
  mimeType: string;
  sizeLabel: string;
  uploadedAt: string;
  uploadedBy: string;
  dataUrl?: string;
}

export interface FreightRecord {
  id: string;
  /** Pagamento separado de uma coleta/entrega adicional: id do frete de origem. */
  pagamentoPaiId?: string;
  /** Parte do pagamento separado (ex.: 2 de 3 — Entrega adicional 1). */
  pagamentoParte?: { numero: number; total: number; label: string; cidadeUf?: string };
  /** Pagamento de chapa, ajudante ou munk programado no MONITORA 2XR (gerado quando o frete fica Entregue). */
  pagamentoApoio?: { tipo: 'CHAPA' | 'AJUDANTE' | 'MUNK' | 'GUINDASTE' | 'EQUIPE'; label: string; favorecido: string };
  /** Viagem consolidada (VG-001) da qual o frete faz parte. */
  viagemProtocolo?: string;
  /** Financeiro confirmou que recebeu o canhoto pelo WhatsApp (libera o saldo sem anexo). */
  canhotoWhatsappEm?: string;
  canhotoWhatsappPor?: string;
  canhotoWhatsappObs?: string;
  code: string; // e.g., "#0842"
  createdAtDate: string; // e.g., "26/10/2026"
  createdAtIso: string;
  // Campos da Ficha Padrão de Carregamento Operacional (Script de Tráfego)
  empresaMarca?: CarrierBrand; // 'RODOVAR' | 'VL TRANSPORTES' | 'AXD'
  dataCarregamento?: string; // e.g., "27/10/2026"
  unidadeOperacional?: OperationalUnit; // 'BA - Salvador' | 'SP - Guarulhos'
  comercialResponsavel?: string; // e.g., "Jeise / César"
  expedicaoResponsavel?: string; // e.g., "Marcos Silva"
  /** Quem acompanha o frete no Monitoramento / Operacional logístico */
  monitoramentoResponsavel?: string;
  monitoramentoResponsavelId?: string;
  cliente: string;
  telefoneCliente?: string;
  motoristaNome?: string;
  motoristaTelefone?: string;
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  origem: string;
  destino: string;
  dataColeta: string; // e.g., "26/10"
  dataEntrega: string; // e.g., "27/10"
  valorFreteEmpresa?: number; // Valor Cobrado do Cliente
  valorFreteMotorista?: number; // Valor Pago ao Terceiro/Agregado
  // Preenchido pelo servidor: motivo do bloqueio do saldo (falta canhoto conferido) ou null quando liberado
  saldoBloqueio?: { code: string; error: string } | null;
  regraTipo: FreightRuleType;
  regraLabel: string; // e.g., "70% / 30%" or "Integral (100%)"
  percentualAdiantamento: number;
  percentualSaldo: number;
  valorTotal: number;
  valorAdiantamento: number;
  valorSaldo: number;
  favorecido: string;
  banco: string;
  agencia: string;
  conta: string;
  tipoChavePix: 'CPF/CNPJ' | 'Celular' | 'E-mail' | 'Chave Aleatória';
  chavePix: string;
  status: FreightStatus;
  adiantamentoPago: boolean;
  adiantamentoPagoEm?: string;
  codigoTransacaoAdiantamento?: string;
  entregaConfirmada: boolean;
  entregaConfirmadaEm?: string;
  saldoPago: boolean;
  saldoPagoEm?: string;
  codigoTransacaoSaldo?: string;
  observacoes?: string;
  solicitanteNome: string;
  configuracaoPagamento?: FreightPaymentConditionsConfig;
  vencimentoAdiantamentoIso?: string;
  vencimentoSaldoIso?: string;
  condicaoPagamentoTexto?: string;
  responsavelNome?: string;
  docs: {
    cte?: FreightDocumentFile;
    mdfe?: FreightDocumentFile;
    rpa?: FreightDocumentFile;
    comprovanteAdiantamento?: FreightDocumentFile;
    comprovanteSaldo?: FreightDocumentFile;
    comprovanteEntrega?: FreightDocumentFile;
  };
  adiantamentoVerificacaoStatus?: PaymentVerificationStatus;
  adiantamentoComprovanteId?: string;
  adiantamentoConfirmadoPorId?: string;
  adiantamentoConfirmadoPorNome?: string;
  adiantamentoConfirmadoEm?: string;
  saldoVerificacaoStatus?: PaymentVerificationStatus;
  saldoComprovanteId?: string;
  saldoConfirmadoPorId?: string;
  saldoConfirmadoPorNome?: string;
  saldoConfirmadoEm?: string;
  comprovantesList?: PaymentReceiptRecord[];
  historicoPagamentos?: PaymentAuditHistoryEntry[];
  /** PIX ou conta errado (vem do frete): o Financeiro não paga enquanto está aberta. */
  pixPendencia?: import('../lib/pixIssue').PixPendencia;
}

// ============================================================================
// MÓDULO DE PAGAMENTOS MOBILE, INTENÇÃO DE PAGAMENTO & WEB SHARE TARGET
// ============================================================================
export type PaymentInstallmentType = 'ADIANTAMENTO' | 'SALDO';

export type PaymentIntentStatus =
  | 'AGUARDANDO_COMPROVANTE'
  | 'COMPROVANTE_VINCULADO'
  | 'CONCLUIDA'
  | 'EXPIRADA'
  | 'CANCELADA';

export type PaymentReceiptOrigin = 'COMPARTILHAMENTO' | 'ANEXACAO_MANUAL';

export type PaymentReceiptUploadState =
  | 'RECEBIDO_NO_CELULAR'
  | 'AGUARDANDO_ENVIO_OFFLINE'
  | 'ENVIANDO'
  | 'SALVO_NO_SERVIDOR'
  | 'FALHA_NO_ENVIO';

export type PaymentVerificationStatus =
  | 'SEM_COMPROVANTE'
  | 'COMPROVANTE_RECEBIDO'
  | 'AGUARDANDO_CONFERENCIA'
  | 'PAGAMENTO_CONFIRMADO'
  | 'REJEITADO';

export interface PaymentIntentRecord {
  id: string;
  freightId: string;
  freightCode: string;
  installmentId: string; // e.g., "frete-0842:ADIANTAMENTO"
  installmentType: PaymentInstallmentType;
  expectedAmountCentavos: number;
  expectedAmountBRL: number;
  favorecido: string;
  chavePix?: string;
  banco?: string;
  origem: string;
  destino: string;
  cliente: string;
  responsibleUserId: string;
  responsibleUserName: string;
  responsibleUserEmail: string;
  createdAtIso: string;
  createdAtFormatted: string;
  expiresAtIso: string;
  expiresAtFormatted: string;
  validityMinutes: number;
  status: PaymentIntentStatus;
  linkedReceiptId?: string;
}

export interface PaymentReceiptRecord {
  id: string;
  freightId: string;
  freightCode: string;
  installmentId: string;
  installmentType: PaymentInstallmentType;
  title: string; // "Comprovante de Adiantamento" | "Comprovante de Saldo"
  expectedAmountCentavos: number;
  expectedAmountBRL: number;
  favorecido: string;
  uploadedByUserId: string;
  uploadedByUserName: string;
  uploadedByUserEmail: string;
  originalFileName: string;
  storageFileName: string;
  storageRelativePath: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  sizeBytes: number;
  sizeLabel: string;
  sha256Hash: string;
  idempotencyKey: string;
  origin: PaymentReceiptOrigin;
  isScheduledProof?: boolean; // Comprovante de agendamento (exige conferência adicional)
  transactionCode?: string;
  observations?: string;
  intentId?: string;
  uploadStatus: PaymentReceiptUploadState;
  verificationStatus: PaymentVerificationStatus;
  verifiedByUserId?: string;
  verifiedByUserName?: string;
  verifiedAtIso?: string;
  verifiedAtFormatted?: string;
  rejectionReason?: string;
  isDuplicateHashWarning?: boolean;
  duplicateOfReceiptId?: string;
  replacedReceiptId?: string;
  serverCreatedAtIso: string;
  serverCreatedAtFormatted: string;
  downloadUrl: string;
}

export type PaymentAuditEventType =
  | 'INTENCAO_CRIADA'
  | 'INTENCAO_EXPIRADA'
  | 'INTENCAO_CANCELADA'
  | 'COMPROVANTE_ANEXADO'
  | 'COMPROVANTE_SUBSTITUIDO'
  | 'PAGAMENTO_CONFIRMADO'
  | 'COMPROVANTE_REJEITADO';

export interface PaymentAuditHistoryEntry {
  id: string;
  freightId: string;
  freightCode: string;
  installmentType: PaymentInstallmentType;
  eventType: PaymentAuditEventType;
  actorId: string;
  actorName: string;
  actorRole: string;
  timestampIso: string;
  timestampFormatted: string;
  summary: string;
  receiptId?: string;
  intentId?: string;
  previousReceiptId?: string;
  amountBRL?: number;
}


// ============================================================================
// MEUS FRETES — COMERCIAL, EXPEDIÇÃO & MONITORAMENTO (UNIFIED SERVER RECORD)
// ============================================================================
export type CommercialFreightStatus =
  | 'CONCLUIDO' // Compatibility with existing completed commercial records.
  | 'EM_NEGOCIACAO'
  | 'CONTRATADO'
  | 'AGUARDANDO_EXPEDICAO'
  | 'NA_EXPEDICAO'
  | 'EM_MONITORAMENTO'
  | 'EM_TRANSPORTE'
  | 'FINALIZADO'
  | 'CANCELADO';

export type OperationalFreightStatus =
  | 'NAO_ENVIADO'
  | 'DISPONIVEL_FILA'
  | 'RECEBIDO'
  | 'EM_PREPARACAO'
  | 'AGUARDANDO_FECHAMENTO'
  | 'DEVOLVIDO_CORRECAO'
  | 'FECHADO'
  | 'LIBERADO_MONITORAMENTO'
  | 'AGUARDANDO_COLETA'
  | 'EM_TRANSPORTE'
  | 'CONCLUIDO'
  | 'CANCELADO';

export type MonitoringFreightStatus =
  | 'DEVOLVIDO_EXPEDICAO'
  | 'NAO_LIBERADO'
  | 'NOVO_PARA_CARREGAR'
  | 'EM_DESLOCAMENTO_COLETA'
  | 'NO_LOCAL_COLETA'
  /** Carregado: aguardando a Emissão (CT-e, MDF-e e CIOT) para sair em viagem. */
  | 'AGUARDANDO_EMISSAO'
  | 'CARREGADO_EM_TRANSPORTE'
  | 'NO_LOCAL_ENTREGA'
  | 'ENTREGUE'
  | 'FINALIZADO'
  | 'CANCELADO';

export type FinancialFreightStatus =
  | 'PENDENTE' // Existing reactivation records.
  | 'NAO_INICIADO'
  | 'PENDENTE_ADIANTAMENTO'
  | 'ADIANTAMENTO_PAGO'
  | 'PENDENTE_SALDO'
  | 'PAGO'
  | 'CANCELADO';

export interface UnifiedFreightChecklist {
  videochamadaRealizadaEmIso?: string;
  videochamadaRealizadaEmFormatado?: string;
  ordemColetaEnviadaEmFormatado?: string;
  motoristaConfirmado: boolean;
  veiculoConfirmado: boolean;
  condicoesConferidas: boolean;
  documentosConferidos: boolean;
  videochamadaRealizada?: boolean;
  videochamadaRealizadaPorId?: string;
  videochamadaRealizadaPorNome?: string;
  videochamadaRealizadaEm?: string;
  videochamadaObservacoes?: string;
  videochamadaComprovanteAnexoId?: string;
  videochamadaComprovanteNome?: string;
  videochamadaComprovanteEnviadoEm?: string;
  videochamadaComprovanteEnviadoPorNome?: string;
  ordemColetaEnviadaMotorista?: boolean;
  ordemColetaEnviadaPorId?: string;
  ordemColetaEnviadaPorNome?: string;
  ordemColetaEnviadaEm?: string;
  conferidoPorId?: string;
  conferidoPorNome?: string;
  conferidoEmIso?: string;
  conferidoEmFormatado?: string;
}

export type FreightAttachmentCategory =
  | 'COMERCIAL'
  | 'CTE'
  | 'MDFE'
  | 'CIOT'
  | 'NOTA_FISCAL'
  | 'RPA'
  | 'COMPROVANTE_VIDEOCHAMADA'
  | 'COMPROVANTE_ENTREGA'
  | 'COMPROVANTE_PAGAMENTO'
  | 'ORDEM_CARREGAMENTO'
  // Documentos do motorista e do veículo (anexados pela Expedição)
  | 'DOC_MOTORISTA_CNH_RG'
  | 'DOC_MOTORISTA_ANTT'
  | 'DOC_VEICULO_CRLV'
  | 'DOC_MOTORISTA_RESIDENCIA'
  | 'OUTRO';

export interface UnifiedFreightAttachment {
  id: string;
  freightId: string;
  category: FreightAttachmentCategory;
  label: string;
  fileName: string;
  storageName: string;
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  conferido: boolean;
  conferidoPorId?: string;
  conferidoPorNome?: string;
  conferidoEmFormatado?: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedAtIso: string;
  uploadedAtFormatted: string;
}

export interface UnifiedFreightComment {
  id: string;
  freightId: string;
  authorId: string;
  authorName: string;
  authorRole: string;
  sector: 'COMERCIAL' | 'EXPEDICAO' | 'MONITORAMENTO' | 'GESTAO';
  text: string;
  createdAtIso: string;
  createdAtFormatted: string;
}

export interface UnifiedFreightOccurrence {
  id: string;
  freightId: string;
  severity: 'BAIXA' | 'MEDIA' | 'IMPEDITIVA';
  title: string;
  description: string;
  resolved: boolean;
  /** Como foi encerrada: resolvida de fato, ou sem solução possível (ex.: frete já entregue). */
  resolutionType?: 'RESOLVIDA' | 'SEM_SOLUCAO';
  resolvedById?: string;
  resolvedByName?: string;
  resolvedAtFormatted?: string;
  createdById: string;
  createdByName: string;
  createdAtIso: string;
  createdAtFormatted: string;
  attachmentId?: string;
  attachmentName?: string;
  attachmentMimeType?: string;
}

export type MandatoryFreightDocType = 'CTE' | 'MDFE' | 'RPA';

/** Documentos que o setor Emissão emite depois do carregamento. */
export type EmissionDocType = 'CTE' | 'MDFE' | 'CIOT' | 'RPA';
export type EmissionDocStatus = 'PENDENTE' | 'EMITIDO' | 'DISPENSADO';

export interface EmissionDocRecord {
  status: EmissionDocStatus;
  numero?: string;
  serie?: string;
  /** Chave de acesso (44 dígitos) do CT-e ou MDF-e. */
  chave?: string;
  /** Motivo da dispensa. */
  motivo?: string;
  /** RPA: gerado pelo próprio sistema ou arquivo de fora (ex.: GW Sistemas). */
  origem?: 'SISTEMA' | 'ARQUIVO';
  emitidoEmIso?: string;
  emitidoEmFormatado?: string;
  emitidoPorId?: string;
  emitidoPorNome?: string;
}

export interface FreightDocumentEmission {
  solicitadaEmIso: string;
  solicitadaEmFormatado: string;
  solicitadaPorId: string;
  solicitadaPorNome: string;
  /** Notas fiscais da carga informadas no carregamento. */
  notasFiscais?: string;
  responsavelId?: string;
  responsavelNome?: string;
  /** RPA entrou na Emissão em 13/12/2026: registros antigos não têm a chave (use emissionDoc). */
  docs: Record<Exclude<EmissionDocType, 'RPA'>, EmissionDocRecord> & { RPA?: EmissionDocRecord };
  concluidaEmIso?: string;
  concluidaEmFormatado?: string;
  concluidaPorNome?: string;
  /** Baixa depois da entrega: quem emitiu encerra o MDF-e e dá baixa no CT-e (setor Emissão, não o Financeiro). */
  baixa?: {
    feitaEmIso: string;
    feitaEmFormatado: string;
    feitaPorId: string;
    feitaPorNome: string;
    observacao?: string;
  };
}

export type MandatoryFreightDocStatus = 'PENDENTE' | 'ANEXADO' | 'VALIDADO' | 'IGNORADO';

export interface MandatoryDocDispensation {
  docType: MandatoryFreightDocType;
  ignored: boolean;
  reason: string;
  ignoredById: string;
  ignoredByName: string;
  ignoredAtIso: string;
  ignoredAtFormatted: string;
  undoneAtIso?: string;
  undoneAtFormatted?: string;
  undoneById?: string;
  undoneByName?: string;
}

export interface VideochamadaStageDispensation {
  ignored: boolean;
  reason: string;
  ignoredById: string;
  ignoredByName: string;
  ignoredAtIso: string;
  ignoredAtFormatted: string;
  undoneAtIso?: string;
  undoneAtFormatted?: string;
  undoneById?: string;
  undoneByName?: string;
}

export type FreightHistoryEventType =
  | 'VIAGEM_CONSOLIDADA'
  | 'DIVERGENCIA_MERCADORIA'
  | 'PIX_ERRADO'
  | 'PIX_CORRIGIDO'
  | 'PIX_CONFERIDO'
  | 'PROPOSTA_VINCULADA'
  | 'EMISSAO_ORDEM_COLETA'
  | 'OCORRENCIA_CRIADA'
  | 'REGISTRO_LOCALIZACAO'
  | 'EXCLUSAO_ANEXO'
  | 'EXCLUSAO_TODOS_ANEXOS'
  | 'REATIVACAO_FRETE'
  | 'CRIACAO'
  | 'EDICAO_COMERCIAL'
  | 'CONTRATACAO'
  | 'ENVIO_EXPEDICAO'
  | 'ASSUMIR_FILA'
  | 'TRANSFERENCIA'
  | 'FECHAMENTO'
  | 'VIDEOCHAMADA_MOTORISTA'
  | 'INCLUSAO_FOTO_VIDEOCHAMADA'
  | 'REMOCAO_FOTO_VIDEOCHAMADA'
  | 'DISPENSA_VIDEOCHAMADA'
  | 'REVOGACAO_DISPENSA_VIDEOCHAMADA'
  | 'ENVIO_ORDEM_MOTORISTA'
  | 'LIBERACAO_MONITORAMENTO'
  | 'BLOQUEIO_LIBERACAO_MONITORAMENTO'
  | 'AVANCO_MONITORAMENTO'
  | 'ATUALIZACAO_LOCALIZACAO'
  | 'DEVOLUCAO_EXPEDICAO'
  | 'PROGRAMACAO_COLETA'
  | 'CONFIRMACAO_COLETA'
  | 'ATUALIZACAO_PREVISAO'
  | 'OCORRENCIA'
  | 'RESOLUCAO_OCORRENCIA'
  | 'DEVOLUCAO_COMERCIAL'
  | 'REENVIO_EXPEDICAO'
  | 'UPLOAD_ANEXO'
  | 'CONFERENCIA_ANEXO'
  | 'RECLASSIFICACAO_ANEXO'
  | 'DISPENSA_DOCUMENTO_OBRIGATORIO'
  | 'REVOGACAO_DISPENSA_DOCUMENTO'
  | 'ATUALIZACAO_CLIENTE'
  | 'ALTERACAO_CONDICOES_PAGAMENTO'
  | 'ALTERACAO_VENCIMENTO_PAGAMENTO'
  | 'CONFIRMACAO_PAGAMENTO'
  | 'CONCLUSAO_OPERACAO'
  | 'REABERTURA_MONITORAMENTO'
  | 'ALTERACAO_RELEVANTE_POS_FECHAMENTO'
  | 'ORDEM_COLETA_PENDENTE'
  | 'ATUALIZACAO_CTE'
  | 'EMISSAO_DOCUMENTO'
  | 'VINCULO_FROTA_PROPRIA'
  | 'VINCULO_ROTA'
  | 'AUTORIZACAO_COLETA'
  | 'CUSTO_FROTA_PROPRIA'
  | 'CANCELAMENTO';

export type FreightCommercialOrigin =
  | 'FRETEBRAS'
  | 'CLIENTE_DIRETO'
  | 'CONTRATO'
  | 'OUTRAS_ORIGENS';

export type FreightExecutionModality =
  | 'FROTA_PROPRIA'
  | 'TRANSPORTADOR_TERCEIRIZADO'
  | 'MOTORISTA_AUTONOMO'
  | 'VEICULO_CONTRATADO';

export type FreightCteFiscalStatus =
  | 'PENDENTE'
  | 'VINCULADO'
  | 'XML_IMPORTADO'
  | 'VALIDADO_INTERNAMENTE';

export interface FreightCteControl {
  numero?: string;
  serie?: string;
  chaveAcesso44?: string;
  dataEmissaoIso?: string;
  emitenteNome?: string;
  emitenteCnpj?: string;
  statusFiscal: FreightCteFiscalStatus;
  xmlAnexoId?: string;
  xmlFileName?: string;
  dacteAnexoId?: string;
  dacteFileName?: string;
  ultimaAtualizacaoEm?: string;
  atualizadoPorId?: string;
  atualizadoPorNome?: string;
  observacoes?: string;
}

export interface FreteBrasExternalInfo {
  anuncioRef?: string;
  linkOrigem?: string;
  dataContratacaoIso?: string;
  modalidadeTransporte?: FreightExecutionModality;
  statusIntegracao?: 'MANUAL' | 'ARQUIVO_IMPORTADO' | 'API_OFICIAL_PENDENTE';
  importadoDeArquivo?: string;
  observacoesExternas?: string;
}

export interface OwnFleetTripCosts {
  combustivelCentavos: number;
  pedagioCentavos: number;
  despesasOperacionaisCentavos: number;
  kmPercorridos: number;
  custoEstimadoCentavos: number;
  custoRealizadoCentavos: number;
  observacoes?: string;
  atualizadoEm?: string;
  atualizadoPorId?: string;
  atualizadoPorNome?: string;
}

export interface FreightOperationalDatesSummary {
  ultimoFreteDataIso?: string;
  ultimoFreteProtocol?: string;
  ultimaColetaDataIso?: string;
  ultimaEntregaConcluidaEm?: string;
  proximaOperacaoDataIso?: string;
  proximaOperacaoProtocol?: string;
  dataPrevistaConclusaoIso?: string;
  totalViagensConcluidas: number;
  ultimaAtualizacaoOperacional?: string;
  historicoViagens?: Array<{
    freightId: string;
    protocol: string;
    cliente: string;
    origemCidadeUf: string;
    destinoCidadeUf: string;
    dataColetaIso: string;
    dataEntregaIso: string;
    situacaoOperacional: string;
  }>;
}

export type FleetVehicleStatus =
  | 'DISPONIVEL'
  | 'RESERVADO'
  | 'EM_COLETA'
  | 'EM_TRANSITO'
  | 'MANUTENCAO'
  | 'QUEBRADO'
  | 'INDISPONIVEL';

export interface FleetDocumentRecord {
  id: string;
  tipo: 'CRLV' | 'ANTT' | 'SEGURO' | 'TACOGRAFO' | 'OUTRO';
  numero: string;
  vencimentoIso: string;
  situacao: 'VIGENTE' | 'PROXIMO_VENCIMENTO' | 'VENCIDO';
  observacoes?: string;
}

export interface FleetMaintenanceRecord {
  id: string;
  dataIso: string;
  tipo: 'PREVENTIVA' | 'CORRETIVA' | 'PNEUS' | 'REVISAO';
  descricao: string;
  kmNoMomento: number;
  custoCentavos: number;
  oficina?: string;
  status: 'CONCLUIDA' | 'EM_ANDAMENTO' | 'AGENDADA';
  registradoPorNome: string;
}

export interface RodovarFleetVehicle {
  id: string;
  codigoInterno: string; // ex: FROTA-01
  placa: string;
  placaCarreta?: string;
  modelo: string;
  tipoVeiculo: string; // ex: Truck Baú, Carreta Sider, VUC, Fiorino, Toco
  tipoCarroceria: string; // ex: Sider, Baú Seco, Grade Baixa, Graneleiro, Prancha
  capacidadeKg: number;
  capacidadeVolumeM3: number;
  alturaMetros: number;
  larguraMetros: number;
  comprimentoMetros: number;
  eixos: number;
  motoristaResponsavelId?: string;
  motoristaResponsavelNome: string;
  motoristaResponsavelCpf?: string;
  motoristaResponsavelTelefone?: string;
  statusOperacional: FleetVehicleStatus;
  quilometragemAtualKm: number;
  unidadeBase: OperationalUnit;
  documentos: FleetDocumentRecord[];
  historicoManutencao: FleetMaintenanceRecord[];
  observacoes?: string;
  // Veículo de exemplo criado automaticamente em versões anteriores (não é frota real)
  exemplo?: boolean;
  // Foto do veículo (servida por /api/logistica/frota/:id/foto)
  fotoUrl?: string;
  fotoMimeType?: string;
  freteAtivoId?: string;
  freteAtivoProtocol?: string;
  rotaAtivaId?: string;
  autorizacaoAtivaId?: string;
  // Calculados dinamicamente dos fretes reais:
  ultimoFreteDataIso?: string;
  ultimoFreteProtocol?: string;
  ultimaColetaDataIso?: string;
  ultimaEntregaConcluidaEm?: string;
  proximaColetaDataIso?: string;
  proximaColetaProtocol?: string;
  dataPrevistaConclusaoAtualIso?: string;
  totalViagensRealizadas?: number;
  historicoViagens?: FreightOperationalDatesSummary['historicoViagens'];
  updatedAtIso: string;
  updatedAtFormatted: string;
}

export type CollectionAuthorizationStatus =
  | 'SOLICITADA'
  | 'EM_ANALISE'
  | 'AUTORIZADA'
  | 'EM_COLETA'
  | 'CONCLUIDA'
  | 'REJEITADA'
  | 'CANCELADA';

export type CollectionUrgencyLevel = 'NORMAL' | 'ALTA' | 'CRITICA';

export interface CollectionAuthorizationHistoryItem {
  id: string;
  timestampIso: string;
  timestampFormatted: string;
  actorId: string;
  actorName: string;
  actorSector: string;
  statusAnterior?: CollectionAuthorizationStatus;
  statusNovo: CollectionAuthorizationStatus;
  summary: string;
  reason?: string;
}

export interface CollectionAuthorizationRecord {
  id: string;
  protocol: string; // AUT-RDV-001
  solicitanteId: string;
  solicitanteNome: string;
  solicitanteSetor: string;
  dataColetaIso: string;
  horarioColeta: string;
  cliente: string;
  clienteCnpj?: string;
  origemCidadeUf: string;
  enderecoColeta: string;
  destinoCidadeUf: string;
  enderecoEntrega: string;
  material: string;
  pesoKg: number;
  volumes: number;
  volumeM3?: number;
  veiculoFrotaId: string;
  veiculoPlaca: string;
  veiculoModelo: string;
  motoristaNome: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  urgencia: CollectionUrgencyLevel;
  observacoes?: string;
  freteVinculadoId?: string;
  freteVinculadoProtocol?: string;
  rotaVinculadaId?: string;
  rotaVinculadaProtocol?: string;
  status: CollectionAuthorizationStatus;
  aprovadoPorId?: string;
  aprovadoPorNome?: string;
  aprovadoPorCargo?: string;
  aprovadoEmIso?: string;
  aprovadoEmFormatado?: string;
  motivoDecisao?: string;
  createdAtIso: string;
  createdAtFormatted: string;
  updatedAtIso: string;
  updatedAtFormatted: string;
  historico: CollectionAuthorizationHistoryItem[];
}

export type RouteStatus =
  | 'RASCUNHO'
  | 'OTIMIZADA'
  | 'PUBLICADA'
  | 'EM_EXECUCAO'
  | 'CONCLUIDA'
  | 'CANCELADA';

export type RouteStopType = 'ORIGEM_COLETA' | 'PARADA_INTERMEDIARIA' | 'ENTREGA_FINAL' | 'COLETA_ADICIONAL' | 'ENTREGA_PARCIAL';

export interface RouteStopItem {
  id: string;
  ordem: number;
  tipo: RouteStopType;
  cidadeUf: string;
  endereco: string;
  clienteNome?: string;
  freightId?: string;
  freightProtocol?: string;
  janelaInicio?: string;
  janelaFim?: string;
  pesoKg?: number;
  volumes?: number;
  latitude: number;
  longitude: number;
  distanciaTrechoKm?: number;
  tempoTrechoMinutos?: number;
  concluida?: boolean;
  observacoes?: string;
}

export interface RouteConflictAlert {
  id: string;
  severidade: 'AVISO' | 'BLOQUEIO';
  categoria: 'CAPACIDADE_PESO' | 'CAPACIDADE_VOLUME' | 'DIMENSAO_ALTURA' | 'RESTRICAO_CAMINHAO' | 'CONFLITO_HORARIO' | 'VEICULO_INDISPONIVEL' | 'JANELA_OPERACIONAL' | 'LOCALIZACAO_IMPRECISA';
  titulo: string;
  detalhe: string;
}

export interface RouteRescheduleHistoryEntry {
  id: string;
  timestampIso: string;
  timestampFormatted: string;
  actorId: string;
  actorName: string;
  dataAnteriorIso: string;
  dataNovaIso: string;
  justificativa: string;
}

/** Operação com caminhão Munk (guindauto) vinculada à rota: agenda e pagamento antecipado. */
export interface RouteMunkOperation {
  necessaria: boolean;
  local: 'COLETA' | 'ENTREGA' | 'AMBOS';
  dataIso: string;
  horarioInicio: string;
  horarioFim?: string;
  fornecedorNome: string;
  fornecedorContato?: string;
  valorCentavos: number;
  pagamentoAntecipado: boolean;
  pagamentoStatus: 'PENDENTE' | 'PAGO';
  pagamentoVencimentoIso?: string;
  pagamentoPagoEmIso?: string;
  observacoes?: string;
  atualizadoPorNome?: string;
  atualizadoEmIso?: string;
}

export interface IntelligentRouteRecord {
  id: string;
  protocol: string; // ROTA-RDV-001
  titulo: string;
  operacaoMunk?: RouteMunkOperation;
  equipeApoio?: EquipeApoio;
  status: RouteStatus;
  dataOperacaoIso: string;
  horarioSaidaPrevisto: string;
  dataConclusaoPrevistaIso: string;
  modalidadeExecucao: FreightExecutionModality;
  veiculoFrotaId?: string;
  placaVeiculo: string;
  modeloVeiculo: string;
  tipoCarroceria: string;
  capacidadeMaxKg: number;
  capacidadeMaxM3: number;
  alturaVeiculoMetros: number;
  eixosVeiculo: number;
  motoristaNome: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  fretesVinculadosIds: string[];
  fretesVinculadosProtocols: string[];
  autorizacaoColetaId?: string;
  paradas: RouteStopItem[];
  pesoTotalCargaKg: number;
  volumesTotais: number;
  volumeTotalM3: number;
  distanciaTotalKm: number;
  tempoEstimadoMinutos: number;
  combustivelEstimadoLitros: number;
  custoCombustivelEstimadoCentavos: number;
  custoPedagioEstimadoCentavos: number;
  custoOperacionalTotalEstimadoCentavos: number;
  provedorRoteirizacao: 'OSRM_OPENSTREETMAP_TRUCK_VALIDATED';
  validacaoRestricaoCaminhaoOk: boolean;
  observacoesRota?: string;
  alertasConflito: RouteConflictAlert[];
  reprogramacoes: RouteRescheduleHistoryEntry[];
  linkNavegacaoGoogleMaps: string;
  linkNavegacaoOpenStreetMap: string;
  criadoPorId: string;
  criadoPorNome: string;
  createdAtIso: string;
  createdAtFormatted: string;
  updatedAtIso: string;
  updatedAtFormatted: string;
}

export interface UnifiedFreightHistoryEntry {
  id: string;
  freightId: string;
  timestampIso: string;
  timestampFormatted: string;
  timeShort: string;
  horarioRealEvento?: string;
  actorId: string;
  actorName: string;
  actorSector: string;
  eventType: FreightHistoryEventType;
  summary: string;
  reason?: string;
  previousResponsibleName?: string;
  newResponsibleName?: string;
}

export interface FreightRouteStop {
  id: string;
  cidadeUf: string;
  endereco: string;
  dataPrevistaIso?: string;
  observacao?: string;
  /** Valor cobrado do cliente por esta entrega (quando os valores são por entrega). */
  valorClienteCentavos?: number;
  /** Valor pago ao motorista por esta entrega (vai para o RPA). */
  valorMotoristaCentavos?: number;
  /** Cliente/empresa desta parada (quando a viagem junta cargas de clientes diferentes). */
  cliente?: string;
  /** Pessoa do Comercial que vendeu esta parada. */
  comercialNome?: string;
}

/** Chapas e ajudantes da operação, com quantidade e valor de cada um. */
export interface EquipeApoio {
  chapas: number;
  valorChapaCentavos: number;
  ajudantes: number;
  valorAjudanteCentavos: number;
  /** Quem paga: a transportadora (entra no RPA/custo) ou o cliente (só informativo). */
  pagoPor: 'TRANSPORTADORA' | 'CLIENTE';
  observacao?: string;
  /** PIX do chapa combinado no frete: opcional (a Expedição confirma quando souber o dado). */
  chapaPixChave?: string;
  chapaNomeFavorecido?: string;
}

/** Valores com várias entregas: um valor só para o frete ou um valor por entrega. */
export type ValoresEntregaModo = 'UNICO' | 'POR_ENTREGA';
/** Pagamento ao motorista: tudo junto em um RPA ou um RPA por entrega. */
export type RpaModo = 'JUNTO' | 'SEPARADO';

export interface FreightSecondaryDriver {
  id: string;
  nome: string;
  cpf: string;
  cnh?: string;
  telefone?: string;
}

export interface UnifiedFreightRecord {
  id: string;
  protocol: string; // e.g., "#0842"
  empresaMarca: CarrierBrand;
  unidadeOperacional: OperationalUnit;
  // Classificações Independentes (RODOVAR CONECTA 2027)
  origemComercial?: FreightCommercialOrigin;
  modalidadeExecucao?: FreightExecutionModality;
  cteControle?: FreightCteControl;
  fretebrasInfo?: FreteBrasExternalInfo;
  custosFrotaPropria?: OwnFleetTripCosts;
  veiculoFrotaId?: string;
  rotaVinculadaId?: string;
  rotaVinculadaProtocol?: string;
  autorizacaoColetaId?: string;
  autorizacaoColetaProtocol?: string;
  datasOperacionaisResumo?: FreightOperationalDatesSummary;
  // Cliente e Rota
  cliente: string;
  clienteNomeFantasia?: string;
  clienteCnpj?: string;
  clienteInscricaoEstadual?: string;
  clienteResponsavel?: string;
  clienteContato?: string;
  clienteTelefone?: string;
  clienteEmail?: string;
  clienteEndereco?: string;
  clienteObservacoes?: string;
  origemCidadeUf: string;
  enderecoColeta: string;
  multiStopColetas?: FreightRouteStop[];
  destinoCidadeUf: string;
  enderecoEntrega: string;
  multiStopEntregas?: FreightRouteStop[];
  /** Valor da entrega principal (destino) quando os valores são por entrega. */
  valorEntregaPrincipalClienteCentavos?: number;
  valorEntregaPrincipalMotoristaCentavos?: number;
  valoresEntregaModo?: ValoresEntregaModo;
  rpaModo?: RpaModo;
  equipeApoio?: EquipeApoio;
  /** Carga livre de descarga: o cliente descarrega (sem chapa por nossa conta). */
  cargaLivreDescarga?: boolean;
  instrucoesColetaEntrega?: string;
  // Carga e Veículo Necessário
  tipoCarga: string;
  pesoKg: number;
  volumes: number;
  veiculoNecessario: string;
  // Datas e Janelas (America/Sao_Paulo)
  dataColetaIso: string; // YYYY-MM-DD
  janelaColetaInicio: string; // HH:mm
  janelaColetaFim: string; // HH:mm
  coletaProgramadaEm?: string;
  coletaConfirmadaEm?: string;
  dataEntregaPrevistaIso: string; // YYYY-MM-DD
  janelaEntregaInicio: string; // HH:mm
  janelaEntregaFim?: string;
  entregaComprovadaEm?: string;
  // Três Responsáveis no Mesmo Registro
  comercialResponsavelId: string;
  comercialResponsavelNome: string;
  expedicaoResponsavelId: string | null;
  expedicaoResponsavelNome: string | null;
  monitoramentoResponsavelId?: string | null;
  monitoramentoResponsavelNome?: string | null;
  // Valores Monetários em Centavos Inteiros
  valorCobradoClienteCentavos?: number; // Protegido por permissão comercial/financeira/admin
  valorContratadoCentavos: number;
  valorOculto?: boolean;
  // Alerta de margem (frete empresa ÷ frete motorista). Visível só para quem vê o valor cobrado do cliente.
  margemIndice?: number;
  margemNivel?: 'VERDE' | 'AMARELO' | 'VERMELHO';
  // Motorista, Segundo Motorista, Transportador, Veículo e Carreta
  transportadorNome?: string;
  transportadorDocumento?: string;
  motoristaNome?: string;
  motoristaCpf?: string;
  motoristaRg?: string;
  motoristaCnh?: string;
  motoristaTelefone?: string;
  motoristasSecundarios?: FreightSecondaryDriver[];
  emergenciaNome?: string;
  emergenciaTelefone?: string;
  comercialScriptRef?: string;
  placaVeiculo?: string;
  placaCarreta?: string;
  placaBitrem?: string;
  // Dados adicionais para Ordem de Coleta (RODOVAR / VL TRANSPORTES)
  numeroPedido?: string;
  numeroOrcamento?: string;
  pontoReferencia?: string;
  especieCarga?: string;
  embalagemCarga?: string;
  valorMercadoriaCentavos?: number;
  quantidadeEntregas?: number;
  /** Proposta de Frete que originou o frete (botão "Gerar frete"). */
  propostaId?: string;
  propostaNumero?: string;
  /** Valor da mercadoria declarado na proposta, para conferir com a nota/CT-e. */
  propostaValorMercadoriaCentavos?: number;
  /** Valor da carga informado pela Emissão ao emitir o CT-e (soma das notas fiscais). */
  valorNotaFiscalCentavos?: number;
  /** Alerta aberto quando o valor informado foge do valor da proposta. */
  divergenciaMercadoria?: import('../lib/merchandiseDivergence').DivergenciaMercadoria;
  /** PIX ou conta errado: aviso do Financeiro, correção do Monitoramento e conferência final. */
  pixPendencia?: import('../lib/pixIssue').PixPendencia;
  remetenteNome?: string;
  remetenteCnpjCpf?: string;
  remetenteIe?: string;
  remetenteTelefone?: string;
  remetenteEndereco?: string;
  remetenteBairro?: string;
  remetenteMunicipio?: string;
  remetenteCep?: string;
  destinatarioNome?: string;
  destinatarioCnpjCpf?: string;
  destinatarioIe?: string;
  destinatarioTelefone?: string;
  destinatarioEndereco?: string;
  destinatarioBairro?: string;
  destinatarioMunicipio?: string;
  destinatarioCep?: string;
  // Condições Financeiras / Solicitação ao Financeiro
  condicoesPagamento?: string;
  configuracaoPagamento?: FreightPaymentConditionsConfig;
  favorecidoPagamento?: string;
  bancoPagamento?: string;
  tipoChavePix?: string;
  chavePix?: string;
  // Condições, Observações, Monitoramento e Pendências
  condicoesComerciais: string;
  condicoesOperacionais: string;
  observacoes?: string;
  orientacoesMotorista?: string;
  ultimaLocalizacaoInformada?: string;
  ultimaLocalizacaoAtualizadaEm?: string;
  ultimaLocalizacaoAtualizadaPor?: string;
  /** Emissão de documentos (CT-e, MDF-e, CIOT) feita pelo setor Emissão depois do carregamento. */
  emissaoDocumentos?: FreightDocumentEmission;
  /** Viagem consolidada: um motorista leva fretes de vários vendedores (cada um com seu cliente e valor). */
  viagemId?: string;
  viagemProtocolo?: string;
  /** Ordem de entrega dentro da viagem (1 = primeira parada). */
  viagemOrdem?: number;
  /** MONITORA 2XR: programação de chapa e munk, lembretes e prioridade. */
  monitora?: import('../lib/monitora2xr').FreightMonitora;
  /** Situação do veículo marcada no Painel TV (quebrado, em manutenção ou parado → oficina). */
  veiculoSituacao?: 'QUEBRADO' | 'MANUTENCAO' | 'PARADO';
  veiculoSituacaoEm?: string;
  veiculoSituacaoPor?: string;
  camposPendentesExpedicao?: string[];
  pendenciaPrincipal?: string;
  devolvidoParaCorrecao: boolean;
  motivoDevolucao?: string;
  /** Etapa do Monitoramento quando o frete foi devolvido à Expedição: volta para ela quando a Expedição corrigir. */
  etapaAntesDevolucao?: MonitoringFreightStatus;
  requerReconfirmacaoOperacional: boolean;
  motivoReconfirmacao?: string;
  motivoCancelamento?: string;
  preCancelComercial?: CommercialFreightStatus;
  preCancelOperacional?: OperationalFreightStatus;
  preCancelMonitoramento?: MonitoringFreightStatus;
  comprovanteEntregaAnexoId?: string;
  comprovanteEntregaConferido: boolean;
  ordemCarregamentoEmitidaEm?: string;
  ordemCarregamentoNumero?: string;
  ordemColetaAno?: number;
  ordemColetaSequencia?: number;
  ordemColetaPendente?: boolean;
  ordemColetaIgnoradaEm?: string;
  ordemColetaIgnoradaPorId?: string;
  ordemColetaIgnoradaPorNome?: string;
  ordemColetaIgnoradaMotivo?: string;
  // Conferência de Documentos Obrigatórios da Expedição (CT-e, MDF-e, RPA)
  documentosObrigatoriosStatus?: Record<MandatoryFreightDocType, MandatoryFreightDocStatus>;
  documentosObrigatoriosDispensas?: Partial<Record<MandatoryFreightDocType, MandatoryDocDispensation>>;
  documentosObrigatoriosHistorico?: MandatoryDocDispensation[];
  pendenciaDocumentalIgnorada?: boolean;
  // Comprovação e Dispensa Auditada da Videochamada
  videochamadaDispensa?: VideochamadaStageDispensation;
  videochamadaDispensasHistorico?: VideochamadaStageDispensation[];
  liberadoMonitoramentoEm?: string;
  /** Mesmo momento em ISO, para ordenar a fila do Monitoramento pela chegada. */
  liberadoMonitoramentoIso?: string;
  /** Quando o frete chegou na Expedição (enviado pelo Comercial ou devolvido). */
  chegadaExpedicaoEm?: string;
  chegadaExpedicaoIso?: string;
  liberadoMonitoramentoPorId?: string;
  liberadoMonitoramentoPorNome?: string;
  // Situações separadas por setor
  situacaoComercial: CommercialFreightStatus;
  situacaoOperacional: OperationalFreightStatus;
  situacaoMonitoramento?: MonitoringFreightStatus;
  situacaoFinanceira: FinancialFreightStatus;
  // Checklist de Fechamento e Conferências da Expedição (5 itens)
  checklistFechamento: UnifiedFreightChecklist;
  // Contadores leves para listagem e Kanban (evita trafegar histórico/anexos pesados)
  anexosCount: number;
  comentariosCount: number;
  ocorrenciasAbertasCount: number;
  ocorrenciasImpeditivasCount: number;
  checklistConcluidosCount: number;
  // Auditoria e Controle de Concorrência
  autorId: string;
  autorNome: string;
  createdAtIso: string;
  createdAtFormatted: string;
  updatedAtIso: string;
  updatedAtFormatted: string;
  revision: number;
}

export interface UnifiedFreightDetailsPayload {
  freight: UnifiedFreightRecord;
  anexos: UnifiedFreightAttachment[];
  comentarios: UnifiedFreightComment[];
  ocorrencias: UnifiedFreightOccurrence[];
  historico: UnifiedFreightHistoryEntry[];
}

export interface SocialLinks {
  instagram?: string;
  linkedin?: string;
  facebook?: string;
  youtube?: string;
  tiktok?: string;
  website?: string;
}

export interface UserSocialProfile {
  userId: string;
  coverUrl?: string;
  bio?: string;
  customDisplayName?: string;
  phone?: string;
  location?: string;
  socialLinks: SocialLinks;
  hiddenPhotos?: string[];
  updatedAt?: string;
}

export interface SocialComment {
  id: string;
  postId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorRole?: string;
  content: string;
  createdAt: string;
  mentions?: string[];
  isBot?: boolean;
}

export interface SocialPost {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  authorRole?: string;
  authorDepartment?: string;
  content: string;
  images: string[];
  audioUrl?: string;
  videoUrl?: string;
  likes: string[]; // array of user IDs
  congrats?: string[]; // array of user IDs who congratulated
  comments: SocialComment[];
  commentsCount: number;
  audience?: string; // 'Público' | 'Comercial' | etc.
  createdAt: string;
  updatedAt?: string;
  /** Pessoas marcadas com @ (ids). */
  mentions?: string[];
  /** Frete marcado na publicação (resumo; o status é atualizado ao listar). */
  freightRef?: SocialFreightRef;
  /** Publicação do Rodovinho (mascote). */
  isBot?: boolean;
}

export interface SocialFreightRef {
  id: string;
  protocol: string;
  cliente: string;
  origem: string;
  destino: string;
  status: string;
  estado: 'ATIVO' | 'PARADO' | 'ENCERRADO';
  motorista?: string;
  placa?: string;
  previsao?: string;
}




export type TripAllocationMode = 'VALOR' | 'PESO' | 'MANUAL';

/** Viagem consolidada (VG-001): um motorista e um caminhão para vários fretes. */
export interface FreightTripRecord {
  id: string;
  protocol: string;
  freightIds: string[];
  motoristaNome: string;
  motoristaCpf?: string;
  motoristaTelefone?: string;
  transportadorNome?: string;
  placaVeiculo: string;
  placaCarreta?: string;
  modalidadeExecucao: FreightExecutionModality;
  /** Valor total combinado com o motorista para a viagem inteira. */
  valorMotoristaCentavos: number;
  rateioModo: TripAllocationMode;
  /** Parte do valor do motorista que cabe a cada frete (vira o valor contratado do frete). */
  rateio: Record<string, number>;
  condicoesPagamento: string;
  criadaPorId: string;
  criadaPorNome: string;
  criadaEmIso: string;
  criadaEmFormatado: string;
  canceladaEmIso?: string;
  historico: { emIso: string; emFormatado: string; porNome: string; texto: string }[];
}
