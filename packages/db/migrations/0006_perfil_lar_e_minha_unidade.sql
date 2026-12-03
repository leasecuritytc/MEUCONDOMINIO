-- 0006 — Perfil do contratante, composição do lar e "Minha unidade" (M02, E2.5, E2.6, E2.9, T2.5; sprint S4).

-- Perfil: nome fantasia, tipo de portaria e rótulos próprios (vazios = padrão do subtipo).
ALTER TABLE app.tenants
  ADD COLUMN trade_name       text CHECK (trade_name IS NULL OR length(trade_name) BETWEEN 2 AND 120),
  ADD COLUMN concierge        text CHECK (concierge IN ('own_staff','outsourced','remote','hybrid','none')),
  ADD COLUMN label_structure  text CHECK (label_structure IS NULL OR length(label_structure) BETWEEN 2 AND 30),
  ADD COLUMN label_unit       text CHECK (label_unit IS NULL OR length(label_unit) BETWEEN 2 AND 30),
  -- Início da última campanha de recadastramento (todas as unidades); base do percentual do painel.
  ADD COLUMN review_campaign_at timestamptz;

-- Composição do lar: situação da unidade, quantidade declarada pelo titular e recadastramento.
-- A quantidade cadastrada é sempre calculada (vínculos residentes ativos); a declarada nunca é menor (regra na API).
ALTER TABLE app.units
  ADD COLUMN occupancy_status     text CHECK (occupancy_status IN ('occupied_owner','occupied_tenant','vacant','under_renovation','for_rent','for_sale')),
  ADD COLUMN declared_count       smallint CHECK (declared_count BETWEEN 0 AND 30),
  ADD COLUMN declared_at          timestamptz,
  ADD COLUMN declared_by          uuid,
  ADD COLUMN last_review_at       timestamptz,
  ADD COLUMN review_requested_at  timestamptz,
  ADD CONSTRAINT units_declared_chk CHECK ((declared_count IS NULL) = (declared_at IS NULL));

-- Proprietário que não mora na unidade continua "owner", mas não conta como residente.
ALTER TABLE app.occupancies ADD COLUMN is_resident boolean NOT NULL DEFAULT true;
UPDATE app.occupancies SET is_resident = false WHERE relation = 'employee';

-- Contato no diretório de moradores só com consentimento (LGPD, minimização).
ALTER TABLE app.people
  ADD COLUMN directory_opt_in     boolean NOT NULL DEFAULT false,
  ADD COLUMN directory_opt_in_at  timestamptz;

CREATE INDEX people_user ON app.people (tenant_id, user_id) WHERE user_id IS NOT NULL AND ended_at IS NULL;
