-- Adiciona o campo de observacao na tabela de membros (MySQL)
ALTER TABLE members
ADD COLUMN IF NOT EXISTS observacao TEXT;
