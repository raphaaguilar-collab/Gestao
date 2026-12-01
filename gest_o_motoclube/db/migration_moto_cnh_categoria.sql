-- ============================================================
--  MIGRAÇÃO: Colunas faltantes na tabela members
--  Execute no Supabase SQL Editor caso o banco já exista.
-- ============================================================

-- Coluna senha (usada para reset de senha do membro)
ALTER TABLE members ADD COLUMN IF NOT EXISTS senha TEXT;

-- Campos de Categoria CNH
ALTER TABLE members ADD COLUMN IF NOT EXISTS cnh_categoria TEXT;

-- Campos de Moto / Triciclo
ALTER TABLE members ADD COLUMN IF NOT EXISTS possui_moto  TEXT NOT NULL DEFAULT 'nao';
ALTER TABLE members ADD COLUMN IF NOT EXISTS moto_marca   TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS moto_modelo  TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS moto_ano     INTEGER;
ALTER TABLE members ADD COLUMN IF NOT EXISTS moto_placa   TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS moto_cor     TEXT;

SELECT 'Migração aplicada com sucesso!' AS status;
