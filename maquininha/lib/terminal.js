'use strict';

// Vinculo aparelho <-> partida. O aparelho guarda um token em cookie
// HttpOnly; o banco guarda so o hash. A partida NUNCA vem do navegador
// durante a operacao.

const { db } = require('../../lib/db');
const { parseCookies, hashToken } = require('../../lib/auth');
const { loadSupermarket, accessRole } = require('../../lib/supermarkets');

const COOKIE = 'mq_terminal';
const ONE_YEAR = 365 * 24 * 3600;

// Sem Domain: o vinculo vale somente no endereco da maquininha.
function terminalCookie(req, token) {
  const https = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? ONE_YEAR : 0}${https ? '; Secure' : ''}`;
}

// { terminal: null }                        aparelho sem vinculo
// { terminal, supermarket, role }           role null = usuario sem acesso
async function resolveTerminal(req, user) {
  const token = parseCookies(req)[COOKIE];
  if (!token || token.length > 200) return { terminal: null };

  const { data, error } = await db().from('card_terminals')
    .select('id, code, supermarket_id, revoked_at')
    .eq('token_hash', hashToken(token)).maybeSingle();
  if (error) throw new Error(`ler terminal: ${error.message}`);
  if (!data || data.revoked_at) return { terminal: null };

  const supermarket = await loadSupermarket(data.supermarket_id);
  if (!supermarket) return { terminal: null };
  return { terminal: data, supermarket, role: await accessRole(user, supermarket.id) };
}

const canManage = (role) => role === 'admin' || role === 'global_admin';

module.exports = { resolveTerminal, terminalCookie, canManage };
