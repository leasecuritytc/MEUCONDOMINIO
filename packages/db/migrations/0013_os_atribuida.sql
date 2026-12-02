-- 0013 — OS atribuída (M06, pedido do usuário): prestador ou zelador com login vê e atualiza só as OS atribuídas a ele.
ALTER TABLE app.work_orders ADD COLUMN assignee_user_id uuid REFERENCES app.users(id);
CREATE INDEX work_orders_assignee ON app.work_orders (tenant_id, assignee_user_id) WHERE assignee_user_id IS NOT NULL;
