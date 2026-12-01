-- 0008 — Ocorrências, reclamações e sugestões (M04, sprint S6).
-- Sigilo do reclamante: a identidade fica em tickets.reporter_user_id/reporter_unit_id e só a gestão (supervisão) a lê;
-- o reclamado recebe apenas a sanção e o resumo aprovado (projeção na API, com teste de contrato).
-- Nada é apagado: chamados encerram-se; mensagens e eventos são só de inserção (histórico imutável).

CREATE TABLE app.tickets (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES app.tenants(id),
  protocol            bigint GENERATED ALWAYS AS IDENTITY,
  type                text NOT NULL CHECK (type IN ('incident','complaint_general','complaint_neighbor','suggestion','request')),
  category            text NOT NULL CHECK (length(category) BETWEEN 2 AND 40),
  title               text NOT NULL CHECK (length(title) BETWEEN 5 AND 120),
  description         text NOT NULL CHECK (length(description) BETWEEN 10 AND 4000),
  priority            text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','critical')),
  status              text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','waiting_reporter','waiting_respondent','resolved','closed','dismissed')),
  reporter_user_id    uuid NOT NULL REFERENCES app.users(id),
  reporter_unit_id    uuid,
  respondent_unit_id  uuid,
  anonymous           boolean NOT NULL DEFAULT false,
  occurred_at         timestamptz,
  assigned_to         uuid REFERENCES app.users(id),
  sla_due_at          timestamptz NOT NULL,
  first_response_at   timestamptz,
  resolved_at         timestamptz,
  closed_at           timestamptz,
  dismissal_reason    text,
  rating              smallint CHECK (rating BETWEEN 1 AND 5),
  rating_comment      text CHECK (length(rating_comment) <= 1000),
  reopen_count        integer NOT NULL DEFAULT 0,
  version             integer NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (protocol),
  FOREIGN KEY (tenant_id, reporter_unit_id) REFERENCES app.units (tenant_id, id),
  FOREIGN KEY (tenant_id, respondent_unit_id) REFERENCES app.units (tenant_id, id),
  CHECK ((type = 'complaint_neighbor') = (respondent_unit_id IS NOT NULL)),
  CHECK (type <> 'complaint_neighbor' OR reporter_unit_id IS NOT NULL),
  CHECK (respondent_unit_id IS NULL OR respondent_unit_id <> reporter_unit_id),
  CHECK (NOT anonymous OR type = 'suggestion'),
  CHECK (status <> 'dismissed' OR dismissal_reason IS NOT NULL),
  CHECK (status NOT IN ('resolved','closed') OR resolved_at IS NOT NULL),
  CHECK (rating IS NULL OR resolved_at IS NOT NULL)
);
CREATE INDEX tickets_queue ON app.tickets (tenant_id, status, sla_due_at);
CREATE INDEX tickets_reporter ON app.tickets (tenant_id, reporter_user_id, created_at DESC);
CREATE INDEX tickets_respondent ON app.tickets (tenant_id, respondent_unit_id) WHERE respondent_unit_id IS NOT NULL;

CREATE TABLE app.ticket_messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid NOT NULL REFERENCES app.tenants(id),
  ticket_id       uuid NOT NULL,
  author_user_id  uuid NOT NULL REFERENCES app.users(id),
  author_side     text NOT NULL CHECK (author_side IN ('reporter','management','respondent')),
  audience        text NOT NULL CHECK (audience IN ('reporter','respondent','internal')),
  body            text NOT NULL CHECK (length(body) BETWEEN 1 AND 4000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES app.tickets (tenant_id, id),
  -- Quem não é a gestão só escreve no próprio canal.
  CHECK (author_side = 'management' OR audience = author_side)
);
CREATE INDEX ticket_messages_ticket ON app.ticket_messages (ticket_id, created_at);

-- Linha do tempo imutável. visible_to_reporter: o autor só vê eventos neutros ("em tratativa"), nunca a sanção.
CREATE TABLE app.ticket_events (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id           uuid NOT NULL REFERENCES app.tenants(id),
  ticket_id           uuid NOT NULL,
  kind                text NOT NULL CHECK (length(kind) BETWEEN 3 AND 40),
  from_status         text,
  to_status           text,
  actor_user_id       uuid REFERENCES app.users(id),
  note                text CHECK (length(note) <= 500),
  visible_to_reporter boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES app.tickets (tenant_id, id)
);
CREATE INDEX ticket_events_ticket ON app.ticket_events (ticket_id, created_at);

-- Ação escalonada, sempre decidida pelo síndico: aviso amigável → advertência → multa.
CREATE TABLE app.ticket_sanctions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         uuid NOT NULL REFERENCES app.tenants(id),
  ticket_id         uuid NOT NULL,
  level             text NOT NULL CHECK (level IN ('informal_notice','formal_warning','fine')),
  rule_article      text NOT NULL CHECK (length(rule_article) BETWEEN 3 AND 200),
  summary           text NOT NULL CHECK (length(summary) BETWEEN 10 AND 2000), -- escrito/aprovado pelo síndico, sem dados do autor
  fine_cents        bigint CHECK (fine_cents > 0),
  defense_deadline  date NOT NULL,
  defense_text      text CHECK (length(defense_text) BETWEEN 10 AND 4000),
  defense_at        timestamptz,
  decision          text CHECK (decision IN ('upheld','revoked')),
  decision_note     text CHECK (length(decision_note) <= 1000),
  decided_by        uuid REFERENCES app.users(id),
  decided_at        timestamptz,
  billing_status    text CHECK (billing_status IN ('pending_billing')), -- consumido pelo financeiro (M05)
  created_by        uuid NOT NULL REFERENCES app.users(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, ticket_id) REFERENCES app.tickets (tenant_id, id),
  CHECK ((level = 'fine') = (fine_cents IS NOT NULL)),
  CHECK ((defense_text IS NULL) = (defense_at IS NULL)),
  CHECK ((decision IS NULL) = (decided_at IS NULL)),
  CHECK (billing_status IS NULL OR (level = 'fine' AND decision = 'upheld'))
);
CREATE INDEX ticket_sanctions_ticket ON app.ticket_sanctions (ticket_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['tickets','ticket_messages','ticket_events','ticket_sanctions'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id())', t);
  END LOOP;
  -- Sem DELETE para a API (invariante 7). Mensagens e eventos nunca mudam depois de gravados.
  FOREACH t IN ARRAY ARRAY['tickets','ticket_sanctions'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO s3c_app, s3c_platform', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['ticket_messages','ticket_events'] LOOP
    EXECUTE format('GRANT SELECT, INSERT ON app.%I TO s3c_app, s3c_platform', t);
  END LOOP;
END $$;
