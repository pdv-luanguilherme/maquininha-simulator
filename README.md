# Tostão, a maquininha simulada

Projeto independente. Usa o **mesmo Supabase** do Supermercado Simulator
(mesmos usuários e partidas), mas não depende do código dele.
Nenhum dinheiro e nenhum dado de cartão.

## Banco
Com o banco do supermercado já preparado (`sql/001` a `004` daquele projeto),
execute no SQL Editor, nesta ordem, `sql/001_maquininha.sql` e
`sql/002_auth_attempts.sql`. Podem ser repetidos sem perder dados.

Tabelas lidas do supermercado: `users` (id, username, password_hash, role,
status), `supermarkets` (id, name, status) e `supermarket_members`
(supermarket_id, user_id, role). Tabelas próprias: `card_terminals`,
`card_transactions` e `card_auth_attempts`. Se aparecer erro de permissão
em `supermarkets` ou `supermarket_members`, execute o `sql/003_grants.sql` do supermercado.

## Local
Node 22 ou mais novo (exigência do cliente do Supabase).

    cp .env.example .env.local   # preencha as duas variáveis do Supabase
    npm ci
    npm run dev                  # http://127.0.0.1:3100

Verificações: `npm run check` e `npm test` (banco simulado).

## Vercel
Projeto novo apontando para este repositório, sem Root Directory.
Variáveis: `SUPABASE_URL` e `SUPABASE_SECRET_KEY`.

## Uso e regras
- Um administrador da partida (ou global) informa a senha para vincular ou desvincular.
- "Gerenciar aparelhos" revoga à distância um aparelho perdido.
- Após 5 senhas de administrador erradas para um usuário (ou 20 do mesmo
  endereço de rede), a autorização espera 15 minutos.
- Depois de vinculado, o aparelho opera sem login. Quem tiver acesso a ele
  faz operações e vê o histórico daquela partida.
- Senha de teste do cartão: 1234 (conferida no aparelho, nunca enviada).
- Pede senha na inserção e na aproximação acima de R$ 200,00.
- Valor terminado em ,51 é recusado; três senhas erradas também.
