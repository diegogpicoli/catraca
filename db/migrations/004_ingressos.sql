CREATE TABLE ingressos (
  id                 TEXT PRIMARY KEY,
  evento_id          TEXT NOT NULL REFERENCES eventos(id),
  comprador_id       TEXT NULL REFERENCES usuarios(id), -- NULL nas compras da API (F05)
  comprador_email    TEXT NOT NULL,
  canal              TEXT NOT NULL CHECK (canal IN ('vitrine', 'api')),
  codigo             TEXT NOT NULL UNIQUE,
  status             TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'confirmed', 'declined', 'cancelled', 'refunded')),
  preco_cents        INTEGER NOT NULL,
  cartao_final       TEXT NOT NULL, -- só os 4 últimos dígitos; o número completo nunca é guardado
  gateway_decisao    TEXT NOT NULL CHECK (gateway_decisao IN ('aprovar', 'recusar')),
  gateway_resolve_em TIMESTAMPTZ NOT NULL,
  checked_in         BOOLEAN NOT NULL DEFAULT false,
  criado_em          TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolvido_em       TIMESTAMPTZ NULL
);

CREATE INDEX ingressos_evento_status_idx ON ingressos (evento_id, status);
CREATE INDEX ingressos_comprador_id_idx ON ingressos (comprador_id);
