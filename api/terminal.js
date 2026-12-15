'use strict';

// GET  /api/terminal                                      estado do aparelho
// POST /api/terminal { action: 'authorize', username, password }
// POST /api/terminal { action: 'link', username, password, supermarketId }
// POST /api/terminal { action: 'unlink', username, password }          este aparelho
// POST /api/terminal { action: 'list', username, password }            aparelhos ativos
// POST /api/terminal { action: 'revoke', username, password, terminalId }
//
// Operar nao exige login. Vincular e desvincular exigem administrador.

const crypto = require('crypto');
const { db } = require('../lib/db');
const { json, readJson, failure } = require('../lib/http');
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

async function revoke(terminalId) {
  const { error } = await db().from('card_terminals')
    .update({ revoked_at: new Date().toISOString() }).eq('id', terminalId);
  if (error) throw new Error(`desvincular: ${error.message}`);
}

async function activeTerminals(stores) {
  if (!stores.length) return [];
  const { data, error } = await db().from('card_terminals')
    .select('id, code, supermarket_id, created_at')
    .in('supermarket_id', stores.map((s) => s.id))
    .is('revoked_at', null)
    .order('created_at', { ascending: false });
  if (error) throw new Error(`listar aparelhos: ${error.message}`);
  return data || [];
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
    if (!['authorize', 'link', 'unlink', 'list', 'revoke'].includes(body.action)) {
      return json(res, 400, { error: 'Pedido inválido.' });
    }

    const admin = await authorizeAdmin(req, body);
    if (admin.error) return json(res, admin.status, { error: admin.error });

    // Vincular: so partida ativa ou pausada. Desvincular: qualquer situacao.
    const linkable = admin.stores.filter((s) => s.status === 'active' || s.status === 'paused')
      .map((s) => ({ id: s.id, name: s.name }));
    if (body.action === 'authorize') return json(res, 200, { stores: linkable });

    if (body.action === 'list') {
      const names = new Map(admin.stores.map((s) => [s.id, s.name]));
      const terminals = (await activeTerminals(admin.stores)).map((t) => ({
        id: t.id,
        code: t.code,
        supermarket: names.get(t.supermarket_id),
        createdAt: t.created_at,
        current: Boolean(current.terminal && current.terminal.id === t.id)
      }));
      return json(res, 200, { terminals });
    }

    if (body.action === 'revoke') {
      const target = (await activeTerminals(admin.stores)).find((t) => t.id === body.terminalId);
      if (!target) return json(res, 404, { error: 'Aparelho não encontrado nas suas partidas.' });
      await revoke(target.id);
      if (current.terminal && current.terminal.id === target.id) {
        res.setHeader('Set-Cookie', terminalCookie(req, ''));
      }
      return json(res, 200, { ok: true });
    }

    if (body.action === 'unlink') {
      if (!current.terminal || !admin.stores.some((s) => s.id === current.supermarket.id)) {
        return json(res, 403, { error: 'Somente um administrador desta partida pode desvincular.' });
      }
      await revoke(current.terminal.id);
      res.setHeader('Set-Cookie', terminalCookie(req, ''));
      return json(res, 200, { ok: true });
    }

    if (current.terminal) return json(res, 409, { error: 'Este aparelho já está vinculado.' });
    const target = isUuid(body.supermarketId) && linkable.find((s) => s.id === body.supermarketId);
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
    return failure(res, '[maquininha/terminal]', err, 'Falha interna. Confira se os arquivos de sql/ foram executados.');
  }
};
