CREATE TABLE eventos (
  id             TEXT PRIMARY KEY,
  organizador_id TEXT NOT NULL REFERENCES usuarios(id),
  nome           TEXT NOT NULL,
  inicio         TIMESTAMPTZ NOT NULL,
  local          TEXT NOT NULL,
  lotacao        INTEGER NOT NULL CHECK (lotacao >= 1),
  preco_cents    INTEGER NOT NULL CHECK (preco_cents > 0),
  status         TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'publicado', 'cancelado')),
  criado_em      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX eventos_organizador_id_idx ON eventos (organizador_id);
