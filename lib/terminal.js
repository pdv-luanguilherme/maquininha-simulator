'use strict';

// Vinculo aparelho <-> partida. O aparelho guarda um token em cookie
// HttpOnly; o banco guarda so o hash. A partida NUNCA vem do navegador
// durante a operacao.

const crypto = require('crypto');
const { db } = require('./db');

const COOKIE = 'mq_terminal';
const ONE_YEAR = 365 * 24 * 3600;

// Sem Domain: o vinculo vale somente no endereco da maquininha.
function terminalCookie(req, token) {
  const https = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? ONE_YEAR : 0}${https ? '; Secure' : ''}`;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

function readCookie(req) {
  const part = String(req.headers.cookie || '').split(';').map((c) => c.trim())
    .find((c) => c.startsWith(`${COOKIE}=`));
  return part ? part.slice(COOKIE.length + 1) : '';
}

// { terminal: null }           aparelho sem vinculo
// { terminal, supermarket }    partida vinculada ao aparelho
async function resolveTerminal(req) {
  const token = readCookie(req);
  if (!token || token.length > 200) return { terminal: null };

  const { data, error } = await db().from('card_terminals')
    .select('id, code, supermarket_id, revoked_at')
    .eq('token_hash', hashToken(token)).maybeSingle();
  if (error) throw new Error(`ler terminal: ${error.message}`);
  if (!data || data.revoked_at) return { terminal: null };

  const found = await db().from('supermarkets')
    .select('id, name, status').eq('id', data.supermarket_id).maybeSingle();
  if (found.error) throw new Error(`ler partida: ${found.error.message}`);
  if (!found.data) return { terminal: null };
  return { terminal: data, supermarket: found.data };
}

module.exports = { resolveTerminal, terminalCookie, hashToken, isUuid };
