-- ============================================================
--  MIGRAÇÃO: Tabela de usuários com senhas hasheadas (bcrypt)
--  Execute este script no Supabase SQL Editor.
-- ============================================================

CREATE TABLE IF NOT EXISTS users (
  id            TEXT        NOT NULL PRIMARY KEY,
  username      TEXT        NOT NULL,
  password_hash TEXT        NOT NULL,
  role          TEXT        NOT NULL DEFAULT 'user',
  member_id     TEXT,
  grants        JSONB       NOT NULL DEFAULT '[]',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT users_username_unique UNIQUE (username),
  CONSTRAINT users_role_check CHECK (role IN ('admin', 'user'))
);

CREATE INDEX IF NOT EXISTS users_username_idx  ON users (username);
CREATE INDEX IF NOT EXISTS users_member_id_idx ON users (member_id);

DROP TRIGGER IF EXISTS users_updated_at ON users;
CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Verificação
SELECT 'Tabela users criada com sucesso!' AS status;
