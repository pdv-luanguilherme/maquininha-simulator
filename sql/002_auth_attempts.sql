-- =============================================================
-- Maquininha - Etapa 08C: limite de tentativas da senha de administrador
-- Requisito: sql/001_maquininha.sql ja executado.
-- Como executar: Supabase > SQL Editor > cole tudo > Run.
-- Nao altera nem apaga tabelas ou registros existentes. Pode repetir.
-- =============================================================
begin;

create table if not exists public.card_auth_attempts (
  id         bigint generated always as identity primary key,
  username   text        not null,
  ip_hash    text        not null,
  created_at timestamptz not null default now()
);

create index if not exists card_auth_attempts_user_idx
  on public.card_auth_attempts (username, created_at);
create index if not exists card_auth_attempts_ip_idx
  on public.card_auth_attempts (ip_hash, created_at);

-- Acesso somente pelo backend.
alter table public.card_auth_attempts enable row level security;
revoke all on table public.card_auth_attempts from public, anon, authenticated, service_role;
grant select, insert, delete on table public.card_auth_attempts to service_role;

commit;

notify pgrst, 'reload schema';
