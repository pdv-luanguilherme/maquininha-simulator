'use strict';

// GET  /api/terminal                                  estado do aparelho
// POST /api/terminal { action: 'link', supermarketId } somente admin da partida
// POST /api/terminal { action: 'unlink' }              somente admin da partida

const crypto = require('crypto');
const { db } = require('../../lib/db');
const { json, readJson } = require('../../lib/http');
const { getSessionUser, hashToken } = require('../../lib/auth');
const { listSupermarkets, isUuid } = require('../../lib/supermarkets');
const { resolveTerminal, terminalCookie, canManage } = require('../lib/terminal');

async function state(res, user, current) {
  const base = { user: { username: user.username } };

  if (!current.terminal) {
    const linkable = (await listSupermarkets(user))
      .filter((s) => canManage(s.role) && (s.status === 'active' || s.status === 'paused'))
      .map((s) => ({ id: s.id, name: s.name }));
    return json(res, 200, { ...base, terminal: null, linkable });
  }
  // Sem acesso a partida vinculada: nao revela qual e.
  if (!current.role) return json(res, 200, { ...base, terminal: { denied: true } });

  return json(res, 200, {
    ...base,
    terminal: {
      code: current.terminal.code,
      supermarket: current.supermarket.name,
      active: current.supermarket.status === 'active',
      canUnlink: canManage(current.role)
    }
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return json(res, 405, { error: 'Método não permitido.' });
  }

  try {
    const user = await getSessionUser(req);
    if (!user) return json(res, 401, { error: 'Não autenticado.' });
    const current = await resolveTerminal(req, user);
    if (req.method === 'GET') return await state(res, user, current);

    let body;
    try {
      body = await readJson(req);
    } catch (err) {
      return json(res, 400, { error: 'Dados inválidos.' });
    }

    if (body.action === 'unlink') {
      if (!current.terminal || !canManage(current.role)) {
        return json(res, 403, { error: 'Somente um administrador desta partida pode desvincular.' });
      }
      const { error } = await db().from('card_terminals')
        .update({ revoked_at: new Date().toISOString() }).eq('id', current.terminal.id);
      if (error) throw new Error(`desvincular: ${error.message}`);
      res.setHeader('Set-Cookie', terminalCookie(req, ''));
      return json(res, 200, { ok: true });
    }

    if (body.action !== 'link' || !isUuid(body.supermarketId)) {
      return json(res, 400, { error: 'Pedido inválido.' });
    }
    if (current.terminal) return json(res, 409, { error: 'Este aparelho já está vinculado.' });

    const target = (await listSupermarkets(user)).find((s) => s.id === body.supermarketId);
    if (!target || !canManage(target.role) || !['active', 'paused'].includes(target.status)) {
      return json(res, 403, { error: 'Você não pode vincular o aparelho a essa partida.' });
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const { error } = await db().from('card_terminals').insert({
      supermarket_id: target.id,
      code: `TS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      token_hash: hashToken(token),
      linked_by: user.id
    });
    if (error) throw new Error(`vincular: ${error.message}`);
    res.setHeader('Set-Cookie', terminalCookie(req, token));
    return json(res, 200, { ok: true });
  } catch (err) {
    console.error('[maquininha/terminal]', err.message);
    return json(res, 500, { error: 'Falha interna. Confira se o SQL da maquininha foi executado.' });
  }
};
