-- ============================================================================
-- RODOVAR CONECTA — BLUEPRINT SQL ESCALÁVEL (50.000+ A 500.000+ FRETES)
-- Compatível com PostgreSQL 15+ (e facilmente adaptável para MySQL 8 / MariaDB)
-- Motor de banco ainda a definir: este schema serve como contrato oficial
-- para migração futura sem alterações nas regras de negócio.
-- ============================================================================

-- Extensão opcional em PostgreSQL para busca textual ultrarrápida ILIKE/trigram:
-- CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS freights (
  id                       VARCHAR(64) PRIMARY KEY,
  protocol                 VARCHAR(32) NOT NULL UNIQUE,
  ordem_coleta_numero      VARCHAR(48),
  empresa_marca            VARCHAR(32) NOT NULL DEFAULT 'RODOVAR',
  unidade_operacional      VARCHAR(64) NOT NULL DEFAULT 'BA - Salvador',

  -- Classificação 2027 (Origem x Modalidade)
  origem_comercial         VARCHAR(40) NOT NULL DEFAULT 'CLIENTE_DIRETO',
  modalidade_execucao      VARCHAR(40) NOT NULL DEFAULT 'MOTORISTA_AUTONOMO',

  -- Status de Fluxo (Comercial -> Expedição -> Monitoramento -> Finalização)
  situacao_comercial       VARCHAR(48) NOT NULL,
  situacao_operacional     VARCHAR(48) NOT NULL,
  situacao_monitoramento   VARCHAR(48) NOT NULL DEFAULT 'NAO_LIBERADO',

  -- Dados de Cliente e Rota
  cliente                  VARCHAR(255) NOT NULL,
  cliente_cnpj             VARCHAR(32),
  origem_cidade_uf         VARCHAR(120) NOT NULL,
  destino_cidade_uf        VARCHAR(120) NOT NULL,
  data_coleta_iso          DATE,
  data_entrega_prevista    DATE,

  -- Motorista / Veículo / Frota Própria
  motorista_nome           VARCHAR(180),
  motorista_cpf            VARCHAR(24),
  placa_cavalo             VARCHAR(16),
  placa_carreta            VARCHAR(16),
  veiculo_frota_id         VARCHAR(64),

  -- Controle Fiscal CT-e
  cte_numero               VARCHAR(32),
  cte_serie                VARCHAR(16),
  cte_chave_acesso         CHAR(44),
  cte_status_fiscal        VARCHAR(40),

  -- Valores em centavos (inteiros evitam erro de ponto flutuante)
  valor_frete_empresa_centavos    BIGINT NOT NULL DEFAULT 0,
  valor_frete_motorista_centavos  BIGINT NOT NULL DEFAULT 0,

  -- Documento JSON completo para campos estendidos / histórico de alterações
  payload_json             TEXT NOT NULL,

  created_at_iso           TIMESTAMP NOT NULL,
  updated_at_iso           TIMESTAMP NOT NULL
);

-- Índices compostos críticos para listagens e contadores em < 15ms com 50.000+ linhas
CREATE INDEX IF NOT EXISTS idx_freights_updated_id
  ON freights (updated_at_iso DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_freights_stages
  ON freights (situacao_comercial, situacao_operacional, situacao_monitoramento);

CREATE INDEX IF NOT EXISTS idx_freights_coleta_status
  ON freights (data_coleta_iso DESC, situacao_operacional);

CREATE INDEX IF NOT EXISTS idx_freights_cliente
  ON freights (cliente);

CREATE INDEX IF NOT EXISTS idx_freights_origem_modalidade
  ON freights (origem_comercial, modalidade_execucao);

CREATE INDEX IF NOT EXISTS idx_freights_cte_chave
  ON freights (cte_numero, cte_serie, cte_chave_acesso);

-- Índice opcional PostgreSQL pg_trgm para pesquisa parcial com 50k+ linhas:
-- CREATE INDEX IF NOT EXISTS idx_freights_search_trgm
--   ON freights USING gin ((protocol || ' ' || cliente || ' ' || COALESCE(motorista_nome, '') || ' ' || COALESCE(placa_cavalo, '')) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS freight_subdocs (
  freight_id               VARCHAR(64) PRIMARY KEY REFERENCES freights(id) ON DELETE CASCADE,
  anexos_count             INTEGER NOT NULL DEFAULT 0,
  comentarios_count        INTEGER NOT NULL DEFAULT 0,
  ocorrencias_count        INTEGER NOT NULL DEFAULT 0,
  subdoc_json              TEXT NOT NULL,
  updated_at_iso           TIMESTAMP NOT NULL
);

CREATE TABLE IF NOT EXISTS freight_attachments (
  id                       VARCHAR(64) PRIMARY KEY,
  freight_id               VARCHAR(64) NOT NULL REFERENCES freights(id) ON DELETE CASCADE,
  categoria                VARCHAR(48) NOT NULL, -- 'CTE' | 'MDFE' | 'RPA' | 'COMPROVANTE_ENTREGA' | etc.
  original_file_name       VARCHAR(255) NOT NULL,
  mime_type                VARCHAR(120) NOT NULL,
  size_bytes               BIGINT NOT NULL,
  storage_key              VARCHAR(512) NOT NULL, -- caminho local ou URL object storage (S3/R2/Blob)
  conferido                BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by_id           VARCHAR(64) NOT NULL,
  uploaded_by_name         VARCHAR(180) NOT NULL,
  uploaded_at_iso          TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_freight_attachments_freight_cat
  ON freight_attachments (freight_id, categoria);

-- ============================================================================
-- TABELAS FINANCEIRAS & COMPROVANTES (ESCALA 50.000+ PAGAMENTOS)
-- ============================================================================
CREATE TABLE IF NOT EXISTS payment_freights (
  id                       VARCHAR(64) PRIMARY KEY,
  code                     VARCHAR(32) NOT NULL,
  unified_freight_id       VARCHAR(64) REFERENCES freights(id) ON DELETE SET NULL,
  empresa_marca            VARCHAR(32) NOT NULL DEFAULT 'RODOVAR',
  unidade_operacional      VARCHAR(64) NOT NULL DEFAULT 'BA - Salvador',
  cliente                  VARCHAR(255) NOT NULL,
  motorista_nome           VARCHAR(180),
  favorecido               VARCHAR(180) NOT NULL,
  status                   VARCHAR(48) NOT NULL, -- 'Pendente Adiantamento' | 'Aguardando Entrega' | 'Pendente Saldo' | 'Pago'
  regra_tipo               VARCHAR(32) NOT NULL,
  percentual_adiantamento  SMALLINT NOT NULL,
  percentual_saldo         SMALLINT NOT NULL,
  valor_total_centavos     BIGINT NOT NULL,
  valor_adiantamento_cent  BIGINT NOT NULL,
  valor_saldo_centavos     BIGINT NOT NULL,
  adiantamento_pago        BOOLEAN NOT NULL DEFAULT FALSE,
  saldo_pago               BOOLEAN NOT NULL DEFAULT FALSE,
  entrega_confirmada       BOOLEAN NOT NULL DEFAULT FALSE,
  vencimento_adiant_iso    TIMESTAMP,
  vencimento_saldo_iso     TIMESTAMP,
  payload_json             TEXT NOT NULL,
  created_at_iso           TIMESTAMP NOT NULL,
  updated_at_iso           TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_freights_status_sla
  ON payment_freights (status, adiantamento_pago, saldo_pago, vencimento_adiant_iso, vencimento_saldo_iso);

CREATE INDEX IF NOT EXISTS idx_payment_freights_updated
  ON payment_freights (updated_at_iso DESC, id DESC);

CREATE TABLE IF NOT EXISTS payment_receipts (
  id                       VARCHAR(64) PRIMARY KEY,
  freight_id               VARCHAR(64) NOT NULL REFERENCES payment_freights(id) ON DELETE CASCADE,
  installment_type         VARCHAR(24) NOT NULL, -- 'ADIANTAMENTO' | 'SALDO'
  verification_status      VARCHAR(32) NOT NULL,
  amount_centavos          BIGINT NOT NULL DEFAULT 0,
  bank_transaction_id      VARCHAR(128),
  original_file_name       VARCHAR(255) NOT NULL,
  mime_type                VARCHAR(120) NOT NULL,
  storage_key              VARCHAR(512) NOT NULL,
  confirmed_by_id          VARCHAR(64),
  confirmed_at_iso         TIMESTAMP,
  created_at_iso           TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_payment_receipts_freight
  ON payment_receipts (freight_id, installment_type, created_at_iso DESC);
