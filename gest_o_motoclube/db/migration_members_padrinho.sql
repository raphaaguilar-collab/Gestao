-- Adiciona o campo de nome/apelido do padrinho na tabela de membros (PostgreSQL/Supabase)
ALTER TABLE IF EXISTS public.members
ADD COLUMN IF NOT EXISTS padrinho TEXT;