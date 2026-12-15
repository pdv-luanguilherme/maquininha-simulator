'use strict';

// GET  /api/transactions[?page]   historico da partida vinculada
// POST /api/transactions { requestId, amountCents, mode, entry, pin, cancel }
//
// SIMULACAO. Nao existe dado de cartao. A senha ficticia e conferida no
// proprio aparelho e NUNCA e enviada: chega so 'ok', 'wrong' ou 'none'.
// Valor terminado em ,51 e recusado (regra de teste). O resto e aprovado.

const crypto = require('crypto');
const { db } = require('../../lib/db');
const { json, readJson } = require('../../lib/http');
const { getSessionUser } = require('../../lib/auth');
const { isUuid } = require('../../lib/supermarkets');
const { resolveTerminal } = require('../lib/terminal');

const PAGE_SIZE = 8;
const MAX_CENTS = 99999999;
const PIN_ABOVE_CENTS = 20000; // aproximacao acima de R$ 200,00 pede senha
const FIELDS = 'id, nsu, amount_cents, mode, entry, pin_used, status, reason, auth_code, ' +
  'operator_name, terminal_code, merchant_name, created_at';

function decide({ amountCents, entry, pin, cancel }) {
  if (cancel) return { status: 'cancelled', reason: 'Cancelada pelo operador', pinUsed: false };
  const needsPin = entry === 'insert' || amountCents > PIN_ABOVE_CENTS;
  if (needsPin && pin === 'wrong') return { status: 'declined', reason: 'Senha incorreta', pinUsed: true };
  if (needsPin && pin !== 'ok') return null;
  if (amountCents % 100 === 51) return { status: 'declined', reason: 'Saldo insuficiente', pinUsed: needsPin };
  return { status: 'approved', reason: null, pinUsed: needsPin };
}

async function byRequest(storeId, requestId) {
  const { data, error } = await db().from('card_transactions').select(FIELDS)
    .eq('supermarket_id', storeId).eq('request_id', requestId).maybeSingle();
  if (error) throw new Error(`ler operacao: ${error.message}`);
  return data;
}

async function process_(res, user, current, body) {
  const { requestId, amountCents, mode, entry, pin, cancel } = body;
  if (!isUuid(requestId) || !Number.isInteger(amountCents) || amountCents < 1 || amountCents > MAX_CENTS
      || !['credit', 'debit'].includes(mode) || !['contactless', 'insert'].includes(entry)) {
    return json(res, 400, { error: 'Dados da operação inválidos.' });
  }
  const storeId = current.supermarket.id;

  // Reenvio (ex.: queda de rede) devolve o mesmo resultado.
  const replay = (row) => (row.amount_cents === amountCents && row.mode === mode && row.entry === entry
    ? json(res, 200, { transaction: row })
    : json(res, 409, { error: 'Operação já registrada. Confira o histórico.' }));
  const existing = await byRequest(storeId, requestId);
  if (existing) return replay(existing);

  if (current.supermarket.status !== 'active') {
    return json(res, 409, { error: 'A partida não está ativa.' });
  }
  const result = decide({ amountCents, entry, pin, cancel: cancel === true });
  if (!result) return json(res, 400, { error: 'Essa operação exige a senha de teste.' });

  const { data, error } = await db().from('card_transactions').insert({
    supermarket_id: storeId,
    terminal_id: current.terminal.id,
    terminal_code: current.terminal.code,
    merchant_name: current.supermarket.name,
    user_id: user.id,
    operator_name: user.username,
    amount_cents: amountCents,
    mode,
    entry,
    pin_used: result.pinUsed,
    status: result.status,
    reason: result.reason,
    auth_code: result.status === 'approved' ? String(crypto.randomInt(0, 1000000)).padStart(6, '0') : null,
    request_id: requestId
  }).select(FIELDS).single();

  if (error) {
    if (error.code === '23505') {
      const row = await byRequest(storeId, requestId);
      if (row) return replay(row);
    }
    throw new Error(`gravar operacao: ${error.message}`);
  }
  return json(res, 200, { transaction: data });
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
    if (!current.terminal || !current.role) {
      return json(res, 403, { error: 'Aparelho sem vínculo ou usuário sem acesso à partida.' });
    }

    if (req.method === 'POST') {
      let body;
      try {
        body = await readJson(req);
      } catch (err) {
        return json(res, 400, { error: 'Dados inválidos.' });
      }
      return await process_(res, user, current, body);
    }

    const params = new URL(req.url, 'http://local').searchParams;
    const page = Math.min(Math.max(parseInt(params.get('page'), 10) || 1, 1), 10000);
    const { data, error, count } = await db().from('card_transactions').select(FIELDS, { count: 'exact' })
      .eq('supermarket_id', current.supermarket.id)
      .order('nsu', { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
    if (error && error.code !== 'PGRST103') throw new Error(`historico: ${error.message}`);
    return json(res, 200, { transactions: data || [], total: count || 0, page, pageSize: PAGE_SIZE });
  } catch (err) {
    console.error('[maquininha/transactions]', err.message);
    return json(res, 500, { error: 'Falha interna. Consulte o histórico antes de repetir.' });
  }
};
