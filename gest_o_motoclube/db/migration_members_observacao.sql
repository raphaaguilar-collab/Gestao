-- Adiciona o campo de observacao na tabela de membros (PostgreSQL/Supabase)
ALTER TABLE IF EXISTS public.members
ADD COLUMN IF NOT EXISTS observacao TEXT;
