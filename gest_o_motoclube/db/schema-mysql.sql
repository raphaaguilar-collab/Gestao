-- SCRIPT DE CRIAÇÃO DO BANCO DE DADOS MYSQL - Sistema de Gestão Motoclube
-- Execute este script no seu MySQL (phpMyAdmin, Workbench ou CLI)

CREATE TABLE IF NOT EXISTS app_state (
  id         INT         NOT NULL PRIMARY KEY DEFAULT 1,
  state_json TEXT        NOT NULL DEFAULT '{}',
  updated_at TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT IGNORE INTO app_state (id, state_json) VALUES (1, '{}');

-- Tabela de membros
CREATE TABLE IF NOT EXISTS members (
  id                    VARCHAR(64)   NOT NULL PRIMARY KEY,
  nome                  VARCHAR(255),
  codinome              VARCHAR(255)  NOT NULL,
  padrinho              VARCHAR(255),
  patente               VARCHAR(255),
  nascimento            DATE,
  entrada               DATE,
  celular               VARCHAR(11),
  sede                  VARCHAR(255),
  cidade                VARCHAR(255),
  estado                VARCHAR(2),
  cep                   VARCHAR(8),
  endereco              VARCHAR(255),
  numero                VARCHAR(64),
  complemento           VARCHAR(255),
  bairro                VARCHAR(255),
  email                 VARCHAR(255),
  cnh                   VARCHAR(11),
  cnh_categoria         VARCHAR(32),
  cpf                   VARCHAR(11)   NOT NULL,
  redes                 VARCHAR(255),
  observacao            TEXT,
  photo                 VARCHAR(255),
  status                ENUM('Ativo','Inativo','Ex-membro') NOT NULL DEFAULT 'Ativo',
  sangue                VARCHAR(16),
  alergias              VARCHAR(255),
  medicacoes            VARCHAR(255),
  condicoes             VARCHAR(255),
  contato_emergencia    VARCHAR(255),
  telefone_emergencia   VARCHAR(11),
  cns                   VARCHAR(32),
  parentesco            VARCHAR(64),
  info_saude            VARCHAR(255),
  possui_moto           ENUM('sim','nao') NOT NULL DEFAULT 'nao',
  moto_marca            VARCHAR(64),
  moto_modelo           VARCHAR(64),
  moto_ano              INT,
  moto_placa            VARCHAR(16),
  moto_cor              VARCHAR(32),
  created_at            TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY members_cpf_unique (cpf),
  KEY members_codinome_idx (codinome),
  KEY members_status_idx (status)
);

-- Tabela de mensalidades
CREATE TABLE IF NOT EXISTS mensalidade (
  id                VARCHAR(64)    NOT NULL PRIMARY KEY,
  member_id         VARCHAR(64),
  competencia       VARCHAR(16),
  data              DATE,
  vencimento        DATE,
  valor             DECIMAL(10,2)  NOT NULL DEFAULT 0,
  observacao        VARCHAR(255),
  tipo              ENUM('pagamento','cobranca') NOT NULL DEFAULT 'pagamento',
  status            ENUM('Pago','Pendente')      NOT NULL DEFAULT 'Pendente',
  pix_key           VARCHAR(255),
  comprovante       VARCHAR(255),
  comprovante_nome  VARCHAR(255),
  created_at        TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY mensalidade_member_id_idx (member_id),
  KEY mensalidade_competencia_idx (competencia)
);
