# Tostão, a maquininha simulada

Projeto independente. Usa o **mesmo Supabase** do Supermercado Simulator
(mesmos usuários e partidas), mas não depende do código dele.
Nenhum dinheiro e nenhum dado de cartão.

## Banco
Com o banco do supermercado já preparado (`sql/001` a `004` daquele projeto),
execute `sql/001_maquininha.sql` no SQL Editor. Pode repetir sem perder dados.

## Local
Node 20 ou mais novo.

    cp .env.example .env.local   # preencha as duas variáveis do Supabase
    npm ci
    npm run dev                  # http://127.0.0.1:3100

Verificações: `npm run check` e `npm test` (banco simulado).

## Vercel
Projeto novo apontando para este repositório, sem Root Directory.
Variáveis: `SUPABASE_URL` e `SUPABASE_SECRET_KEY`.

## Uso e regras
- Um administrador da partida (ou global) informa a senha para vincular ou desvincular.
- Depois de vinculado, o aparelho opera sem login. Quem tiver acesso a ele
  faz operações e vê o histórico daquela partida.
- Senha de teste do cartão: 1234 (conferida no aparelho, nunca enviada).
- Pede senha na inserção e na aproximação acima de R$ 200,00.
- Valor terminado em ,51 é recusado; três senhas erradas também.
