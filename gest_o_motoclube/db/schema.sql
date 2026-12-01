-- ============================================================
--  SCRIPT DE SETUP DO BANCO DE DADOS - Sistema de Gestão Motoclube
--  Execute este script UMA VEZ no Supabase SQL Editor.
--
--  Acesse: https://supabase.com/dashboard -> SQL Editor
--  Cole este conteúdo e clique em "Run".
-- ============================================================

DROP TABLE IF EXISTS app_state;

-- ============================================================
--  Tabela app_state: armazena o estado geral da aplicação
--  (configurações, vendas, usuários, etc.)
-- ============================================================
CREATE TABLE IF NOT EXISTS app_state (
  id         INTEGER      NOT NULL PRIMARY KEY DEFAULT 1,
  state_json TEXT         NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

INSERT INTO app_state (id, state_json) VALUES (1, '{}')
ON CONFLICT (id) DO NOTHING;

-- Trigger para atualizar updated_at automaticamente
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
--  Tabela de membros: estrutura relacional com todos os campos
--  do cadastro exibido na aba Membros.
-- ============================================================
CREATE TABLE IF NOT EXISTS members (
  id                    TEXT         NOT NULL PRIMARY KEY,
  nome                  TEXT,
  codinome              TEXT         NOT NULL,
  padrinho              TEXT,
  patente               TEXT,
  nascimento            DATE,
  entrada               DATE,
  celular               VARCHAR(11),
  sede                  TEXT,
  cidade                TEXT,
  estado                VARCHAR(2),
  cep                   VARCHAR(8),
  endereco              TEXT,
  numero                TEXT,
  complemento           TEXT,
  bairro                TEXT,
  email                 TEXT,
  cnh                   VARCHAR(11),
  cnh_categoria         TEXT,
  cpf                   VARCHAR(11) NOT NULL,
  redes                 TEXT,
  observacao            TEXT,
  photo                 TEXT,
  status                TEXT         NOT NULL DEFAULT 'Ativo',
  sangue                TEXT,
  alergias              TEXT,
  medicacoes            TEXT,
  condicoes             TEXT,
  contato_emergencia    TEXT,
  telefone_emergencia   VARCHAR(11),
  cns                   TEXT,
  parentesco            TEXT,
  info_saude            TEXT,
  possui_moto           TEXT         NOT NULL DEFAULT 'nao',
  moto_marca            TEXT,
  moto_modelo           TEXT,
  moto_ano              INTEGER,
  moto_placa            TEXT,
  moto_cor              TEXT,
  pago_ate              VARCHAR(7),
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT members_status_check CHECK (status IN ('Ativo', 'Inativo', 'Ex-membro')),
  CONSTRAINT members_cpf_unique UNIQUE (cpf)
);

CREATE INDEX IF NOT EXISTS members_codinome_idx ON members (codinome);
CREATE INDEX IF NOT EXISTS members_status_idx ON members (status);

-- Remove triggers legados da tabela members antes de recriar o trigger oficial.
-- Instalacoes antigas podem manter um trigger que ainda referencia a coluna senha.
DO $$
DECLARE
  trigger_name TEXT;
BEGIN
  FOR trigger_name IN
    SELECT tgname
    FROM pg_trigger
    WHERE tgrelid = 'public.members'::regclass
      AND NOT tgisinternal
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.members', trigger_name);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS members_updated_at ON members;
CREATE TRIGGER members_updated_at
  BEFORE UPDATE ON members
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
--  Tabela de mensalidades: armazena todos os pagamentos,
--  cobranças e comprovantes da aba Mensalidade.
-- ============================================================
CREATE TABLE IF NOT EXISTS mensalidade (
  id                TEXT          NOT NULL PRIMARY KEY,
  member_id         TEXT,
  competencia       TEXT,
  data              DATE,
  vencimento        DATE,
  valor             NUMERIC(10,2) NOT NULL DEFAULT 0,
  observacao        TEXT,
  tipo              TEXT          NOT NULL DEFAULT 'pagamento',
  status            TEXT          NOT NULL DEFAULT 'Pendente',
  pix_key           TEXT,
  comprovante       TEXT,
  comprovante_nome  TEXT,
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  CONSTRAINT mensalidade_tipo_check   CHECK (tipo   IN ('pagamento', 'cobranca')),
  CONSTRAINT mensalidade_status_check CHECK (status IN ('Pago', 'Pendente'))
);

CREATE INDEX IF NOT EXISTS mensalidade_member_id_idx  ON mensalidade (member_id);
CREATE INDEX IF NOT EXISTS mensalidade_competencia_idx ON mensalidade (competencia);

DROP TRIGGER IF EXISTS mensalidade_updated_at ON mensalidade;
CREATE TRIGGER mensalidade_updated_at
  BEFORE UPDATE ON mensalidade
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- ============================================================
--  Verificação: deve retornar 1 linha confirmando o setup.
-- ============================================================
SELECT
  COUNT(*)                         AS total_membros,
  MAX(updated_at)                  AS ultima_atualizacao,
  'Setup concluido com sucesso!'   AS status
FROM members;
