-- Adiciona o campo de nome/apelido do padrinho na tabela de membros (MySQL)
ALTER TABLE members
ADD COLUMN IF NOT EXISTS padrinho VARCHAR(255);