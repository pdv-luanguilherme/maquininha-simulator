'use strict';

// Autorizacao de administrador, usada SOMENTE para vincular ou desvincular
// o aparelho. Consulta os mesmos usuarios do Supermercado Simulator e nao
// cria sessao nem cookie de login.

const bcrypt = require('bcryptjs');
const { db } = require('./db');

// Hash de referencia: gasta o mesmo tempo quando o usuario nao existe.
const DUMMY_HASH = '$2a$12$nGiSy/IFfKKWdWb9iRYqPe2I6BItlr/t2pSmNAnPnDpfNrnWvLYTG';

// Devolve { userId, stores } (partidas que a pessoa administra) ou { status, error }.
async function authorizeAdmin(body) {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const invalid = { status: 401, error: 'Usuário ou senha inválidos.' };
  if (!username || !password || username.length > 32 || password.length > 200) return invalid;

  const { data: user, error } = await db().from('users')
    .select('id, password_hash, role, status').eq('username', username).maybeSingle();
  if (error) throw new Error(`consultar usuario: ${error.message}`);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return invalid;
  if (user.status !== 'active') return { status: 403, error: 'Conta bloqueada.' };

  let stores;
  if (user.role === 'global_admin') {
    const result = await db().from('supermarkets').select('id, name, status').order('name');
    if (result.error) throw new Error(`listar partidas: ${result.error.message}`);
    stores = result.data || [];
  } else {
    const result = await db().from('supermarket_members')
      .select('role, supermarket:supermarkets(id, name, status)').eq('user_id', user.id);
    if (result.error) throw new Error(`listar partidas: ${result.error.message}`);
    stores = (result.data || []).filter((r) => r.role === 'admin' && r.supermarket).map((r) => r.supermarket);
  }
  stores = stores.filter((s) => s.status === 'active' || s.status === 'paused')
    .map((s) => ({ id: s.id, name: s.name }));
  return { userId: user.id, stores };
}

module.exports = { authorizeAdmin };
