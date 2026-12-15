-- =============================================================
-- Maquininha (aplicacao independente) - Etapa 08A
-- Banco: o MESMO do Supermercado Simulator. Requisito: os arquivos
-- sql/001 a 004 daquele projeto ja executados (users, supermarkets).
-- Como executar: Supabase > SQL Editor > cole tudo > Run.
-- Nao altera tabelas existentes. Pode rodar mais de uma vez.
-- =============================================================
begin;

create table if not exists public.card_terminals (
  id             uuid primary key default gen_random_uuid(),
  supermarket_id uuid        not null references public.supermarkets (id) on delete restrict,
  code           text        not null,
  token_hash     text        not null unique,
  linked_by      uuid        references public.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  revoked_at     timestamptz,
  unique (supermarket_id, id)
);

create table if not exists public.card_transactions (
  id                 uuid primary key default gen_random_uuid(),
  nsu                bigint generated always as identity unique,
  supermarket_id     uuid        not null references public.supermarkets (id) on delete restrict,
  terminal_id        uuid        not null,
  terminal_code      text        not null,
  merchant_name      text        not null,
  user_id            uuid        references public.users (id) on delete set null,
  operator_name      text        not null,
  amount_cents       bigint      not null check (amount_cents between 1 and 99999999),
  mode               text        not null check (mode in ('credit', 'debit')),
  entry              text        not null check (entry in ('contactless', 'insert')),
  pin_used           boolean     not null default false,
  status             text        not null check (status in ('approved', 'declined', 'cancelled')),
  reason             text,
  auth_code          text,
  request_id         uuid        not null,
  -- Reservado para o PDV (integracao futura; hoje sempre 'standalone').
  source             text        not null default 'standalone' check (source in ('standalone', 'pos')),
  external_reference text,
  created_at         timestamptz not null default now(),

  unique (supermarket_id, request_id),
  -- O terminal precisa ser da mesma partida da operacao.
  foreign key (supermarket_id, terminal_id)
    references public.card_terminals (supermarket_id, id) on delete restrict
);

create index if not exists card_transactions_history_idx
  on public.card_transactions (supermarket_id, nsu desc);

-- Acesso somente pelo backend. Operacoes: apenas leitura e inclusao.
alter table public.card_terminals enable row level security;
alter table public.card_transactions enable row level security;
revoke all on table public.card_terminals, public.card_transactions
  from public, anon, authenticated, service_role;
grant select, insert, update on table public.card_terminals to service_role;
grant select, insert on table public.card_transactions to service_role;

commit;

notify pgrst, 'reload schema';
