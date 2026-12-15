'use strict';
// Testes das APIs com banco e sessao simulados: npm test
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const mock = require('./mock');

const terminalApi = require('../api/terminal');
const transactionsApi = require('../api/transactions');

function call(handler, { user, cookie = '', body, url = '/api/x' }) {
  return new Promise((done) => {
    const headers = {};
    const res = {
      setHeader: (k, v) => { headers[k] = v; },
      end(text) { done({ status: this.statusCode, body: JSON.parse(text), headers }); }
    };
    handler({ method: body ? 'POST' : 'GET', url, body, headers: { cookie: `${user ? `u=${user};` : ''}${cookie}` } }, res);
  });
}

async function link(user, supermarketId) {
  const res = await call(terminalApi, { user, body: { action: 'link', supermarketId } });
  return { ...res, cookie: String(res.headers['Set-Cookie'] || '').split(';')[0] };
}

const sale = (extra) => ({ requestId: randomUUID(), amountCents: 1000, mode: 'credit', entry: 'contactless', pin: 'none', ...extra });

test('sem sessao: 401', async () => {
  assert.equal((await call(terminalApi, {})).status, 401);
  assert.equal((await call(transactionsApi, { body: sale() })).status, 401);
});

test('jogador nao vincula; admin nao vincula partida alheia', async () => {
  assert.equal((await link('jogador', mock.A)).status, 403);
  assert.equal((await link('chefe', mock.B)).status, 403);
});

test('operacoes: aprovacao, recusa, senha, cancelamento e reenvio', async () => {
  const { cookie } = await link('chefe', mock.A);
  const send = (extra) => call(transactionsApi, { user: 'jogador', cookie, body: sale(extra) });
  const status = async (extra) => (await send(extra)).body.transaction.status;

  assert.equal(await status(), 'approved');
  assert.equal(await status({ amountCents: 1051 }), 'declined');
  assert.equal(await status({ entry: 'insert', pin: 'wrong' }), 'declined');
  assert.equal(await status({ cancel: true }), 'cancelled');
  assert.equal((await send({ entry: 'insert' })).status, 400);
  assert.equal((await send({ amountCents: 20001 })).status, 400);
  assert.equal((await send({ amountCents: 0 })).status, 400);

  const requestId = randomUUID();
  const before = mock.data.card_transactions.length;
  await send({ requestId });
  await send({ requestId });
  assert.equal(mock.data.card_transactions.length, before + 1);
  assert.equal((await send({ requestId, amountCents: 2000 })).status, 409);
});

test('isolamento: partida vem do aparelho, nunca do corpo', async () => {
  const a = await link('chefe', mock.A);
  const b = await link('global', mock.B);
  await call(transactionsApi, { user: 'global', cookie: b.cookie, body: sale({ supermarketId: mock.A }) });
  assert.equal(mock.data.card_transactions.at(-1).supermarket_id, mock.B);

  const list = await call(transactionsApi, { user: 'jogador', cookie: a.cookie });
  assert.ok(list.body.transactions.every((t) => t.merchant_name === 'Loja A'));
  assert.equal((await call(transactionsApi, { user: 'jogador', cookie: b.cookie })).status, 403);
  const state = await call(terminalApi, { user: 'jogador', cookie: b.cookie });
  assert.deepEqual(state.body.terminal, { denied: true });
});

test('desvincular invalida o aparelho', async () => {
  const { cookie } = await link('chefe', mock.A);
  assert.equal((await call(terminalApi, { user: 'jogador', cookie, body: { action: 'unlink' } })).status, 403);
  assert.equal((await call(terminalApi, { user: 'chefe', cookie, body: { action: 'unlink' } })).status, 200);
  assert.equal((await call(transactionsApi, { user: 'chefe', cookie })).status, 403);
});
