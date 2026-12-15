'use strict';
// Substitui lib/db por um banco em memoria. So para teste.
const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');

const PASSWORD = 'senha-de-teste';
const hash = bcrypt.hashSync(PASSWORD, 4);
const user = (id, role = 'user') => ({ id, username: id, role, status: 'active', password_hash: hash });

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const store = (id, name) => ({ id, name, status: 'active' });
const data = {
  users: [user('chefe'), user('jogador'), user('global', 'global_admin')],
  supermarkets: [store(A, 'Loja A'), store(B, 'Loja B')],
  supermarket_members: [{ supermarket_id: A, user_id: 'chefe', role: 'admin' },
    { supermarket_id: A, user_id: 'jogador', role: 'player' }],
  card_terminals: [],
  card_transactions: [],
  card_auth_attempts: []
};

function from(table) {
  const filters = [];
  let inserted = null;
  let patch = null;
  let range = null;
  let removing = false;
  const rows = () => data[table].filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (inserted) return { data: inserted, error: null };
    if (removing) {
      data[table] = data[table].filter((r) => !filters.every((f) => f(r)));
      return { data: null, error: null };
    }
    if (patch) rows().forEach((r) => Object.assign(r, patch));
    let list = rows();
    // vinculo com a partida embutida, usado por listSupermarkets
    if (table === 'supermarket_members') {
      list = list.map((r) => ({ ...r, supermarket: data.supermarkets.find((s) => s.id === r.supermarket_id) }));
    }
    const count = list.length;
    if (table === 'card_transactions') list = [...list].reverse();
    if (range) list = list.slice(range[0], range[1] + 1);
    return { data: list, count, error: null };
  };
  const q = {
    select: () => q,
    order: () => q,
    eq: (key, value) => { filters.push((r) => r[key] === value); return q; },
    in: (key, values) => { filters.push((r) => values.includes(r[key])); return q; },
    is: (key, value) => { filters.push((r) => (r[key] ?? null) === value); return q; },
    gte: (key, value) => { filters.push((r) => r[key] >= value); return q; },
    lt: (key, value) => { filters.push((r) => r[key] < value); return q; },
    delete: () => { removing = true; return q; },
    range: (a, b) => { range = [a, b]; return q; },
    insert: (row) => {
      inserted = { id: randomUUID(), nsu: data[table].length + 1, created_at: new Date().toISOString(), ...row };
      data[table].push(inserted);
      return q;
    },
    update: (value) => { patch = value; return q; },
    single: async () => run(),
    maybeSingle: async () => ({ data: inserted || rows()[0] || null, error: null }),
    then: (ok, no) => Promise.resolve(run()).then(ok, no)
  };
  return q;
}

function stub(id, exports) {
  const file = require.resolve(id);
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
}

stub('../lib/db', { db: () => ({ from }) });

module.exports = { A, B, PASSWORD, data };
