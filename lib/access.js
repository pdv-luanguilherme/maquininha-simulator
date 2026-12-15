'use strict';

// Autorizacao de administrador, usada SOMENTE para vincular ou desvincular
// o aparelho. Consulta os mesmos usuarios do Supermercado Simulator e nao
// cria sessao nem cookie de login.

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { db } = require('./db');

// Hash de referencia: gasta o mesmo tempo quando o usuario nao existe.
const DUMMY_HASH = '$2a$12$nGiSy/IFfKKWdWb9iRYqPe2I6BItlr/t2pSmNAnPnDpfNrnWvLYTG';

const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_USER = 5;
const MAX_PER_IP = 20;

function must(result, context) {
  if (result.error) throw new Error(`${context}: ${result.error.message}`);
  return result;
}

// Registra a tentativa ANTES de conferir a senha, para que pedidos
// simultaneos se enxerguem. Acerto apaga o registro; erro permanece.
async function reserveAttempt(req, username) {
  const address = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    || (req.socket && req.socket.remoteAddress) || 'desconhecido';
  const ipHash = crypto.createHash('sha256').update(address).digest('hex');
  const since = new Date(Date.now() - WINDOW_MS).toISOString();
  const table = () => db().from('card_auth_attempts');

  must(await table().delete().eq('username', username).lt('created_at', since), 'limpar tentativas');
  const { data } = must(await table()
    .insert({ username, ip_hash: ipHash, created_at: new Date().toISOString() })
    .select('id').single(), 'registrar tentativa');
  const count = async (column, value) => must(await table()
    .select('id', { count: 'exact', head: true }).eq(column, value).gte('created_at', since), 'contar tentativas').count;

  const release = async () => must(await table().delete().eq('id', data.id), 'liberar tentativa');
  const blocked = await count('username', username) > MAX_PER_USER || await count('ip_hash', ipHash) > MAX_PER_IP;
  return { blocked, release };
}

// Devolve { userId, stores } (partidas que a pessoa administra, em qualquer
// situacao) ou { status, error }.
async function authorizeAdmin(req, body) {
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const invalid = { status: 401, error: 'Usuário ou senha inválidos.' };
  if (!username || !password || username.length > 32 || password.length > 200) return invalid;

  const attempt = await reserveAttempt(req, username);
  if (attempt.blocked) {
    await attempt.release(); // pedidos bloqueados nao prolongam a espera
    return { status: 429, error: 'Muitas tentativas. Aguarde 15 minutos.' };
  }

  const { data: user, error } = await db().from('users')
    .select('id, password_hash, role, status').eq('username', username).maybeSingle();
  if (error) throw new Error(`consultar usuario: ${error.message}`);
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return invalid;
  await attempt.release();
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
  return { userId: user.id, stores };
}

module.exports = { authorizeAdmin };
