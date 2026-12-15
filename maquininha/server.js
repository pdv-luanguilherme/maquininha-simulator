'use strict';

// Servidor local da maquininha (porta propria). Na Vercel nao e usado.
// Uso, dentro de maquininha/:  npm run dev  ->  http://127.0.0.1:3100

const http = require('http');
const fs = require('fs');
const path = require('path');

for (const name of ['../.env.local', '../.env']) {
  const file = path.join(__dirname, name);
  if (!fs.existsSync(file)) continue;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match && !(match[1] in process.env)) process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
}

const PORT = Number(process.env.MAQUININHA_PORT) || 3100;
const ROUTES = ['login', 'logout', 'terminal', 'transactions'];
const FILES = {
  '/': ['index.html', 'text/html'],
  '/maquininha.css': ['maquininha.css', 'text/css'],
  '/maquininha.js': ['maquininha.js', 'text/javascript']
};

http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://local');
  const name = pathname.replace('/api/', '');
  if (pathname.startsWith('/api/') && ROUTES.includes(name)) {
    return require(`./api/${name}`)(req, res);
  }
  const file = FILES[pathname];
  if (!file) {
    res.statusCode = 404;
    return res.end('Nao encontrado');
  }
  res.setHeader('Content-Type', `${file[1]}; charset=utf-8`);
  return res.end(fs.readFileSync(path.join(__dirname, 'public', file[0])));
}).listen(PORT, '127.0.0.1', () => console.log(`Maquininha: http://127.0.0.1:${PORT}`));
