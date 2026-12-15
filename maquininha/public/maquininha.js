'use strict';

const view = document.getElementById('view');
const money = (cents) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const MODE = { credit: 'Crédito', debit: 'Débito' };
const ENTRY = { contactless: 'Aproximação', insert: 'Inserção' };
const STATUS = { approved: 'APROVADA', declined: 'RECUSADA', cancelled: 'CANCELADA' };
const TEST_PIN = '1234'; // ficticia; nunca sai do aparelho
const PIN_ABOVE_CENTS = 20000;

let keys = {};   // acoes das teclas fisicas na tela atual
let sale = null; // operacao em andamento
let terminal = null;
let screenId = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, action, className) {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function show(nodes, actions = {}) {
  screenId += 1;
  keys = actions;
  view.replaceChildren(...nodes.filter(Boolean));
}

async function api(url, body) {
  const response = await fetch(url, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Falha na comunicação.');
    error.status = response.status;
    throw error;
  }
  return data;
}

function fail(err, retry) {
  if (err.status === 401) return login();
  return show([el('h1', 'Não foi possível'), el('p', err.message, 'error'),
    button('Tentar de novo', retry || boot, 'primary'), button('Menu', boot, 'link')], { cancel: boot });
}

function header(merchant, operator) {
  document.getElementById('merchant').textContent = merchant;
  document.getElementById('operator').textContent = operator;
}

async function logout() {
  await api('/api/logout', {}).catch(() => {});
  login();
}

function login(message) {
  sale = null;
  header('Desconectado', '');
  const user = el('input');
  user.autocomplete = 'username';
  const pass = el('input');
  pass.type = 'password';
  pass.autocomplete = 'current-password';
  const enter = async () => {
    try {
      await api('/api/login', { username: user.value, password: pass.value });
      await boot();
    } catch (err) {
      login(err.message);
    }
  };
  const userLabel = el('label', 'Usuário');
  userLabel.append(user);
  const passLabel = el('label', 'Senha da sua conta');
  passLabel.append(pass);
  show([el('h1', 'Identificação do operador'), userLabel, passLabel,
    message && el('p', message, 'error'), button('Entrar', enter, 'primary')], { enter });
  user.focus();
}

async function boot() {
  sale = null;
  try {
    const data = await api('/api/terminal');
    terminal = data.terminal;
    if (!terminal) return link(data);
    if (terminal.denied) {
      header('Aparelho vinculado', data.user.username);
      return show([el('h1', 'Acesso negado'), el('p', 'Este aparelho pertence a uma partida da qual você não participa.'),
        button('Sair', logout, 'primary')], { cancel: logout });
    }
    header(terminal.supermarket, `${data.user.username} · ${terminal.code}`);
    return menu();
  } catch (err) {
    return fail(err);
  }
}

function link(data) {
  header('Sem vínculo', data.user.username);
  if (!data.linkable.length) {
    return show([el('h1', 'Aparelho sem vínculo'), el('p', 'Peça a um administrador da partida para entrar aqui e vincular a maquininha.'),
      button('Sair', logout, 'primary')], { cancel: logout });
  }
  const select = el('select');
  select.append(...data.linkable.map((s) => new Option(s.name, s.id)));
  const confirm = () => api('/api/terminal', { action: 'link', supermarketId: select.value }).then(boot, fail);
  return show([el('h1', 'Vincular maquininha'), el('p', 'Todas as operações serão registradas nesta partida.'),
    select, button('Vincular', confirm, 'primary'), button('Sair', logout, 'link')], { enter: confirm, cancel: logout });
}

function menu() {
  sale = null;
  const unlink = () => show([el('h1', 'Desvincular este aparelho?'), el('p', 'O histórico da partida é mantido.'),
    button('Desvincular', () => api('/api/terminal', { action: 'unlink' }).then(boot, fail), 'primary'),
    button('Voltar', menu)], { cancel: menu });
  show([
    !terminal.active && el('p', 'Partida não está ativa: somente consulta.', 'error'),
    terminal.active && button('Nova venda', () => amount(0), 'primary'),
    button('Histórico e comprovantes', () => history(1)),
    terminal.canUnlink && button('Desvincular aparelho', unlink, 'link'),
    button('Sair', logout, 'link')
  ], terminal.active ? { enter: () => amount(0) } : {});
}

function amount(cents) {
  const next = () => { if (cents > 0) mode(cents); };
  const type = (digits) => { const value = Number(`${cents}${digits}`); if (value <= 99999999) amount(value); };
  show([el('h1', 'Valor da venda'), el('div', money(cents), 'amount'), el('p', 'Digite no teclado e tecle Entra.'),
    el('p', 'Teste: valor terminado em ,51 é recusado.'), button('Voltar', menu, 'link')],
  { digit: type, clear: () => amount(Math.floor(cents / 10)), enter: next, cancel: menu });
}

function mode(cents) {
  const pick = (value) => entry(cents, value);
  show([el('div', money(cents), 'amount'), el('h1', 'Forma de pagamento'),
    button('Crédito', () => pick('credit'), 'primary'), button('Débito', () => pick('debit'), 'primary'),
    button('Voltar', () => amount(cents), 'link')], { cancel: menu });
}

function entry(cents, chosen) {
  const start = (how) => {
    sale = { requestId: crypto.randomUUID(), amountCents: cents, mode: chosen, entry: how, pin: 'none' };
    card();
  };
  show([el('div', money(cents), 'amount'), el('h1', `${MODE[chosen]}: como será o cartão?`),
    button('Aproximação', () => start('contactless'), 'primary'), button('Inserção', () => start('insert'), 'primary'),
    button('Voltar', () => mode(cents), 'link')], { cancel: menu });
}

function cancelSale() {
  send({ ...sale, cancel: true });
}

function card() {
  const next = () => (sale.entry === 'insert' || sale.amountCents > PIN_ABOVE_CENTS ? pin('', 0) : send(sale));
  const contactless = sale.entry === 'contactless';
  show([el('div', money(sale.amountCents), 'amount'), el('div', contactless ? ')))' : '▭ ↓', 'waves'),
    el('h1', contactless ? 'Aproxime o cartão' : 'Insira o cartão'),
    button(contactless ? 'Simular aproximação' : 'Simular inserção', next, 'primary'),
    button('Cancelar venda', cancelSale, 'link')], { enter: next, cancel: cancelSale });
}

function pin(typed, errors) {
  const confirm = () => {
    if (typed.length < 4) return;
    if (typed === TEST_PIN) return send({ ...sale, pin: 'ok' });
    if (errors >= 2) return send({ ...sale, pin: 'wrong' });
    return pin('', errors + 1);
  };
  show([el('h1', 'Senha de teste'), el('p', `Use ${TEST_PIN}. Nunca digite uma senha real.`),
    el('div', '●'.repeat(typed.length), 'dots'),
    errors > 0 && el('p', `Senha incorreta. Tentativas restantes: ${3 - errors}`, 'error'),
    button('Cancelar venda', cancelSale, 'link')],
  { digit: (d) => pin((typed + d).slice(0, 4), errors), clear: () => pin(typed.slice(0, -1), errors), enter: confirm, cancel: cancelSale });
}

async function send(payload) {
  show([el('div', '•••', 'waves'), el('h1', 'Processando...')]);
  const current = screenId;
  try {
    const [{ transaction }] = await Promise.all([api('/api/transactions', payload),
      new Promise((resolve) => setTimeout(resolve, 900))]);
    if (current === screenId) result(transaction);
  } catch (err) {
    if (current === screenId) fail(err, () => send(payload)); // mesmo requestId: nao duplica
  }
}

function result(t) {
  sale = null;
  show([el('h1', STATUS[t.status], t.status), el('div', money(t.amount_cents), 'amount'),
    el('p', t.reason || `Autorização ${t.auth_code}`),
    button('Ver comprovante', () => receipt(t, menu), 'primary'), button('Menu', menu)], { enter: menu, cancel: menu });
}

function receipt(t, back) {
  const paper = el('div', undefined, 'receipt');
  paper.append(el('strong', 'TOSTÃO · COMPROVANTE SIMULADO'), el('strong', 'SEM VALOR FINANCEIRO'),
    ...[t.merchant_name, `Terminal ${t.terminal_code}`, `NSU ${t.nsu}`,
      new Date(t.created_at).toLocaleString('pt-BR'), `${MODE[t.mode]} · ${ENTRY[t.entry]}`,
      `Valor: ${money(t.amount_cents)}`, `Situação: ${STATUS[t.status]}`,
      t.reason || `Autorização: ${t.auth_code}`, t.pin_used && 'Com senha de teste', `Operador: ${t.operator_name}`]
      .filter(Boolean).map((line) => el('div', line)));
  show([paper, button('Imprimir', () => window.print(), 'primary'), button('Voltar', back)], { cancel: back });
}

async function history(page) {
  try {
    const data = await api(`/api/transactions?page=${page}`);
    const last = Math.max(1, Math.ceil(data.total / data.pageSize));
    const items = data.transactions.map((t) => {
      const item = button('', () => receipt(t, () => history(page)), 'item');
      item.append(el('span', `${new Date(t.created_at).toLocaleString('pt-BR')} · ${MODE[t.mode]}`),
        el('span', `${money(t.amount_cents)} ${STATUS[t.status]}`, t.status));
      return item;
    });
    const nav = el('div', undefined, 'row');
    if (page > 1) nav.append(button('Anterior', () => history(page - 1)));
    if (page < last) nav.append(button('Próxima', () => history(page + 1)));
    show([el('h1', 'Histórico'), !items.length && el('p', 'Nenhuma operação registrada.'), ...items,
      items.length > 0 && el('p', `Página ${page} de ${last}`), nav, button('Voltar', menu)], { cancel: menu });
  } catch (err) {
    fail(err, () => history(page));
  }
}

function press(key) {
  if (/^\d+$/.test(key)) {
    if (keys.digit) keys.digit(key);
  } else if (keys[key]) keys[key]();
}

for (const key of document.querySelectorAll('[data-key]')) {
  key.addEventListener('click', () => { key.blur(); press(key.dataset.key); });
}
document.addEventListener('keydown', (event) => {
  if (event.target.matches('input, select')) {
    if (event.key === 'Enter') { event.preventDefault(); press('enter'); }
    return;
  }
  if (event.key === 'Enter' && event.target.matches('button')) return; // o proprio botao trata
  const key = { Enter: 'enter', Backspace: 'clear', Escape: 'cancel' }[event.key] || (/^\d$/.test(event.key) ? event.key : null);
  if (key) { event.preventDefault(); press(key); }
});

boot().catch(fail);
