'use strict';
// Testes das APIs com banco simulado: npm test
const test = require('node:test');
const assert = require('node:assert');
const { randomUUID } = require('node:crypto');
const mock = require('./mock');

const terminalApi = require('../api/terminal');
const transactionsApi = require('../api/transactions');

function call(handler, { cookie = '', body, url = '/api/x' } = {}) {
  return new Promise((done) => {
    const headers = {};
    const res = {
      setHeader: (k, v) => { headers[k] = v; },
      end(text) { done({ status: this.statusCode, body: JSON.parse(text), headers }); }
    };
    handler({ method: body ? 'POST' : 'GET', url, body, headers: { cookie } }, res);
  });
}

const admin = (username, extra) => call(terminalApi, { body: { username, password: mock.PASSWORD, ...extra } });

async function link(username, supermarketId) {
  const res = await admin(username, { action: 'link', supermarketId });
  return { ...res, cookie: String(res.headers['Set-Cookie'] || '').split(';')[0] };
}

const sale = (extra) => ({ requestId: randomUUID(), amountCents: 1000, mode: 'credit', entry: 'contactless', pin: 'none', ...extra });

test('sem vinculo nao opera', async () => {
  assert.equal((await call(transactionsApi, { body: sale() })).status, 403);
  assert.equal((await call(transactionsApi)).status, 403);
  assert.deepEqual((await call(terminalApi)).body, { terminal: null });
});

test('vincular exige administrador da partida', async () => {
  const wrong = { action: 'link', username: 'chefe', password: 'errada', supermarketId: mock.A };
  assert.equal((await call(terminalApi, { body: wrong })).status, 401);
  assert.equal((await link('jogador', mock.A)).status, 403);
  assert.equal((await link('chefe', mock.B)).status, 403);
  assert.deepEqual((await admin('chefe', { action: 'authorize' })).body.stores, [{ id: mock.A, name: 'Loja A' }]);
  assert.equal(mock.data.card_terminals.length, 0);
});

test('opera sem login: aprovacao, recusa, senha, cancelamento e reenvio', async () => {
  const { cookie } = await link('chefe', mock.A);
  const send = (extra) => call(transactionsApi, { cookie, body: sale(extra) });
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
  await call(transactionsApi, { cookie: b.cookie, body: sale({ supermarketId: mock.A }) });
  assert.equal(mock.data.card_transactions.at(-1).supermarket_id, mock.B);
  const list = await call(transactionsApi, { cookie: a.cookie });
  assert.ok(list.body.transactions.every((t) => t.merchant_name === 'Loja A'));
});

test('desvincular exige administrador e invalida o aparelho', async () => {
  const { cookie } = await link('chefe', mock.A);
  const unlink = (username) => call(terminalApi, { cookie, body: { action: 'unlink', username, password: mock.PASSWORD } });
  assert.equal((await unlink('jogador')).status, 403);
  assert.equal((await unlink('chefe')).status, 200);
  assert.equal((await call(transactionsApi, { cookie })).status, 403);
});

test('partida encerrada: nao vincula, mas permite desvincular', async () => {
  mock.data.card_auth_attempts.length = 0;
  const { cookie } = await link('chefe', mock.A);
  mock.data.supermarkets[0].status = 'closed';
  assert.equal((await link('chefe', mock.A)).status, 403);
  const res = await call(terminalApi, { cookie, body: { action: 'unlink', username: 'chefe', password: mock.PASSWORD } });
  assert.equal(res.status, 200);
  mock.data.supermarkets[0].status = 'active';
});

test('revogacao a distancia so nas partidas administradas', async () => {
  const a = await link('chefe', mock.A);
  const b = await link('global', mock.B);
  const list = (await admin('chefe', { action: 'list' })).body.terminals;
  assert.ok(list.every((t) => t.supermarket === 'Loja A'));
  const idB = mock.data.card_terminals.at(-1).id;
  assert.equal((await admin('chefe', { action: 'revoke', terminalId: idB })).status, 404);
  assert.equal((await admin('jogador', { action: 'revoke', terminalId: idB })).status, 404);
  for (const t of list) assert.equal((await admin('chefe', { action: 'revoke', terminalId: t.id })).status, 200);
  assert.equal((await call(transactionsApi, { cookie: a.cookie })).status, 403);
  assert.equal((await call(transactionsApi, { cookie: b.cookie })).status, 200);
});

test('limite de tentativas: 5 erros por usuario, inclusive simultaneos', async () => {
  mock.data.card_auth_attempts.length = 0;
  const wrong = () => call(terminalApi, { body: { action: 'authorize', username: 'chefe', password: 'errada' } });
  const codes = await Promise.all(Array.from({ length: 12 }, wrong));
  assert.ok(codes.filter((r) => r.status === 401).length <= 5);
  for (let i = 0; i < 6; i += 1) await wrong();
  assert.equal((await admin('chefe', { action: 'authorize' })).status, 429);
  assert.ok(mock.data.card_auth_attempts.length <= 5);
  assert.equal((await admin('global', { action: 'authorize' })).status, 200);
  mock.data.card_auth_attempts.forEach((r) => { r.created_at = '2000-01-01T00:00:00.000Z'; });
  assert.equal((await admin('chefe', { action: 'authorize' })).status, 200);
});
