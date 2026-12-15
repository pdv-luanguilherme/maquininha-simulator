# Tostão, a maquininha simulada

Aplicação independente. Usa o mesmo banco, os mesmos usuários e as mesmas
partidas do Supermercado Simulator, com tela e endereço próprios.
Nenhum dinheiro e nenhum dado de cartão.

## Banco
Execute `maquininha/sql/001_maquininha.sql` no SQL Editor do Supabase.

## Local
Na raiz: `npm install`. Depois: `cd maquininha && npm run dev`
(http://127.0.0.1:3100). Usa o `.env.local` da raiz.

## Vercel (segundo projeto, mesmo repositório)
1. Add New > Project > o mesmo repositório.
2. Root Directory: `maquininha`.
3. Mantenha ligado "Include source files outside of the Root Directory".
4. Variáveis: `SUPABASE_URL` e `SUPABASE_SECRET_KEY` (as mesmas do projeto principal).

## Regras da simulação
- Senha de teste: 1234 (conferida no aparelho, nunca enviada).
- Pede senha na inserção e na aproximação acima de R$ 200,00.
- Valor terminado em ,51 é recusado; três senhas erradas também.
- Só administrador da partida (ou global) vincula e desvincula o aparelho.
