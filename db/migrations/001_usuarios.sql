CREATE TABLE usuarios (
  id         TEXT PRIMARY KEY,
  nome       TEXT NOT NULL,
  email      TEXT NOT NULL UNIQUE CHECK (email = lower(email)),
  senha_hash TEXT NOT NULL,
  papel      TEXT NOT NULL CHECK (papel IN ('participante', 'organizador')),
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);
