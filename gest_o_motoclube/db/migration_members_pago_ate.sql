-- Competencia (AAAA-MM) ate a qual o membro ja pagou antecipadamente.
ALTER TABLE members ADD COLUMN IF NOT EXISTS pago_ate VARCHAR(7);
