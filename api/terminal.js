'use strict';

// GET  /api/terminal                                      estado do aparelho
// POST /api/terminal { action: 'authorize', username, password }
// POST /api/terminal { action: 'link', username, password, supermarketId }
// POST /api/terminal { action: 'unlink', username, password }
//
// Operar nao exige login. Vincular e desvincular exigem administrador.

const crypto = require('crypto');
const { db } = require('../lib/db');
const { json, readJson } = require('../lib/http');
const { authorizeAdmin } = require('../lib/access');
const { resolveTerminal, terminalCookie, hashToken, isUuid } = require('../lib/terminal');

function state(res, current) {
  if (!current.terminal) return json(res, 200, { terminal: null });
  return json(res, 200, {
    terminal: {
      code: current.terminal.code,
      supermarket: current.supermarket.name,
      active: current.supermarket.status === 'active'
    }
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'Método não permitido.' });
  }

  try {
    const current = await resolveTerminal(req);
    if (req.method === 'GET') return state(res, current);

    let body;
    try {
      body = await readJson(req);
    } catch (err) {
      return json(res, 400, { error: 'Dados inválidos.' });
    }
    if (!['authorize', 'link', 'unlink'].includes(body.action)) {
      return json(res, 400, { error: 'Pedido inválido.' });
    }

    const admin = await authorizeAdmin(body);
    if (admin.error) return json(res, admin.status, { error: admin.error });

    if (body.action === 'authorize') return json(res, 200, { stores: admin.stores });

    if (body.action === 'unlink') {
      if (!current.terminal || !admin.stores.some((s) => s.id === current.supermarket.id)) {
        return json(res, 403, { error: 'Somente um administrador desta partida pode desvincular.' });
      }
      const { error } = await db().from('card_terminals')
        .update({ revoked_at: new Date().toISOString() }).eq('id', current.terminal.id);
      if (error) throw new Error(`desvincular: ${error.message}`);
      res.setHeader('Set-Cookie', terminalCookie(req, ''));
      return json(res, 200, { ok: true });
    }

    if (current.terminal) return json(res, 409, { error: 'Este aparelho já está vinculado.' });
    const target = isUuid(body.supermarketId) && admin.stores.find((s) => s.id === body.supermarketId);
    if (!target) return json(res, 403, { error: 'Você não pode vincular o aparelho a essa partida.' });

    const token = crypto.randomBytes(32).toString('base64url');
    const { error } = await db().from('card_terminals').insert({
      supermarket_id: target.id,
      code: `TS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      token_hash: hashToken(token),
      linked_by: admin.userId
    });
    if (error) throw new Error(`vincular: ${error.message}`);
    res.setHeader('Set-Cookie', terminalCookie(req, token));
    return json(res, 200, { ok: true });
  } catch (err) {
    console.error('[maquininha/terminal]', err.message);
    return json(res, 500, { error: 'Falha interna. Confira se o SQL da maquininha foi executado.' });
  }
};
