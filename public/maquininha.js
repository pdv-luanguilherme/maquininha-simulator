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
  const options = body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  };
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(15000) });
  } catch (err) {
    throw new Error('Sem comunicação com o servidor. Verifique a conexão.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Falha na comunicação.');
    error.status = response.status;
    throw error;
  }
  return data;
}

// Ignora toques repetidos enquanto a acao ainda esta em andamento.
function once(action) {
  let busy = false;
  return async () => {
    if (busy) return;
    busy = true;
    try {
      await action();
    } finally {
      busy = false;
    }
  };
}

function fail(err, retry) {
  return show([el('h1', 'Não foi possível'), el('p', err.message, 'error'),
    button('Tentar de novo', retry || boot, 'primary'), button('Menu', boot, 'link')], { cancel: boot });
}

function header(merchant, operator) {
  document.getElementById('merchant').textContent = merchant;
  document.getElementById('operator').textContent = operator;
}

async function boot() {
  sale = null;
  try {
    const data = await api('/api/terminal');
    terminal = data.terminal;
    if (!terminal) return authorize('Vincular maquininha', chooseStore);
    header(terminal.supermarket, terminal.code);
    return menu();
  } catch (err) {
    return fail(err);
  }
}

// Pede um administrador apenas para vincular ou desvincular. Nada fica salvo.
function authorize(title, next, back, message) {
  sale = null;
  if (!back) header('Sem vínculo', '');
  const user = el('input');
  user.autocomplete = 'off';
  const pass = el('input');
  pass.type = 'password';
  pass.autocomplete = 'off';
  const enter = once(async () => {
    const current = screenId;
    const credentials = { username: user.value, password: pass.value };
    try {
      await next(credentials, () => current !== screenId);
    } catch (err) {
      if (current === screenId) authorize(title, next, back, err.message);
    }
  });
  const userLabel = el('label', 'Usuário administrador');
  userLabel.append(user);
  const passLabel = el('label', 'Senha do administrador');
  passLabel.append(pass);
  show([el('h1', title), el('p', 'Autorização de um administrador da partida.'), userLabel, passLabel,
    message && el('p', message, 'error'), button('Continuar', enter, 'primary'),
    back && button('Voltar', back, 'link'),
    !back && button('Gerenciar aparelhos', () => manage(boot), 'link')], back ? { enter, cancel: back } : { enter });
  user.focus();
}

async function chooseStore(credentials, left) {
  const { stores } = await api('/api/terminal', { action: 'authorize', ...credentials });
  if (left()) return;
  if (!stores.length) throw new Error('Esse usuário não administra nenhuma partida.');
  const select = el('select');
  select.append(...stores.map((s) => new Option(s.name, s.id)));
  const confirm = once(() => api('/api/terminal', { action: 'link', ...credentials, supermarketId: select.value }).then(boot, fail));
  show([el('h1', 'Escolha a partida'), el('p', 'Todas as operações serão registradas nela.'),
    select, button('Vincular', confirm, 'primary'), button('Voltar', boot, 'link')], { enter: confirm, cancel: boot });
}

// Revoga a distancia um aparelho perdido (ou este), com senha de administrador.
function manage(back) {
  const list = async (credentials, left) => {
    const { terminals } = await api('/api/terminal', { action: 'list', ...credentials });
    if (left()) return;
    const items = terminals.map((t) => {
      const item = button('', () => ask(t), 'item');
      item.append(el('span', `${t.code}${t.current ? ' (este)' : ''} · ${t.supermarket}`),
        el('span', new Date(t.createdAt).toLocaleDateString('pt-BR')));
      return item;
    });
    function ask(t) {
      const again = once(() => list(credentials, () => false).catch(fail));
      const revoke = once(() => api('/api/terminal', { action: 'revoke', ...credentials, terminalId: t.id })
        .then(() => (t.current ? boot() : again()), fail));
      show([el('h1', `Revogar ${t.code}?`), el('p', `${t.supermarket}. O aparelho deixa de operar.`),
        button('Revogar', revoke, 'primary'), button('Voltar', again)], { cancel: again });
    }
    show([el('h1', 'Aparelhos ativos'), !items.length && el('p', 'Nenhum aparelho ativo nas suas partidas.'),
      ...items, button('Voltar', back)], { cancel: back });
  };
  authorize('Gerenciar aparelhos', list, back);
}

function menu() {
  sale = null;
  const unlink = () => authorize('Desvincular aparelho', async (credentials) => {
    await api('/api/terminal', { action: 'unlink', ...credentials });
    await boot();
  }, menu);
  show([
    !terminal.active && el('p', 'Partida não está ativa: somente consulta.', 'error'),
    terminal.active && button('Nova venda', () => amount(0), 'primary'),
    button('Histórico e comprovantes', () => history(1)),
    button('Desvincular aparelho', unlink, 'link'),
    button('Gerenciar aparelhos', () => manage(menu), 'link')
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
    if (current !== screenId) return;
    const unknown = !err.status || err.status >= 500;
    fail(unknown ? new Error('Não foi possível confirmar a operação. Tentar de novo não duplica.') : err,
      () => send(payload)); // mesmo requestId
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
      t.reason || `Autorização: ${t.auth_code}`, t.pin_used && 'Com senha de teste', t.operator_name !== 'sem identificacao' && `Operador: ${t.operator_name}`]
      .filter(Boolean).map((line) => el('div', line)));
  show([paper, button('Imprimir', () => window.print(), 'primary'), button('Voltar', back)], { cancel: back });
}

async function history(page) {
  show([el('p', 'Carregando...'), button('Voltar', menu, 'link')], { cancel: menu });
  const current = screenId;
  try {
    const data = await api(`/api/transactions?page=${page}`);
    if (current !== screenId) return; // o operador ja saiu do historico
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
    if (current === screenId) fail(err, () => history(page));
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
