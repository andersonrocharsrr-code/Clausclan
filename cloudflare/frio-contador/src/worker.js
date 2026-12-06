// Contador de toques no WhatsApp do site da Companhia do Frio (frio/).
//
// O site manda um aviso (navigator.sendBeacon) para POST /t a cada toque num botão de WhatsApp
// e cada vez que a janela "Qual é o problema?" é aberta. Aqui só se guarda CONTAGEM por dia:
// nada de IP, nome, telefone ou cookie. Cada dia é uma chave no KV: "dia:AAAA-MM-DD" →
// { whats, janelas, origens: {topo: n, ...}, servicos: {geladeira: n, ...} }.
//
// O dono vê os números em /painel (senha = segredo ADMIN_SENHA, vindo de FRIO_PAINEL_SENHA no GitHub;
// sem ela, usa CAIXA_ADMIN_SENHA).
// Obs.: o KV não soma de forma atômica; dois toques no mesmo instante podem contar como um.
// Para o movimento de um site de bairro isso é desprezível.

import { PAINEL } from './painel.js';

const ORIGENS = new Set(['topo', 'abertura', 'barra', 'final', 'rodape', 'janela', 'direto', 'cartao', 'chamada']);
const SERVICOS = new Set(['geladeira', 'horizontal', 'cervejeira', 'chopeira', 'instalacao', 'limpeza', 'conserto-ar', 'camara']);
const SITES = ['https://andersonrocharsrr-code.github.io', 'https://companhiadofrio.pages.dev', 'https://companhiadofrio.com.br', 'https://www.companhiadofrio.com.br'];

const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});
const utf8 = (s) => new TextEncoder().encode(s);
const hoje = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

// Senha do painel: comparação em tempo constante.
function senhaOk(env, req) {
  const dada = utf8((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''));
  const certa = utf8(env.ADMIN_SENHA || '');
  if (!certa.length || dada.length !== certa.length) return false;
  let d = 0;
  for (let i = 0; i < certa.length; i++) d |= dada[i] ^ certa[i];
  return d === 0;
}

async function registrar(env, req) {
  // Só aceita avisos vindos do site (o sendBeacon manda o Origin).
  const origem = req.headers.get('Origin') || '';
  if (!SITES.includes(origem)) return new Response(null, { status: 204 });
  let ev;
  try { ev = JSON.parse((await req.text()).slice(0, 300)); } catch { return new Response(null, { status: 204 }); }
  const tipo = ev && ev.t === 'janela' ? 'janela' : 'whats';
  const de = ORIGENS.has(ev && ev.o) ? ev.o : 'outro';
  const serv = SERVICOS.has(ev && ev.s) ? ev.s : null;

  const chave = `dia:${hoje()}`;
  const reg = (await env.CONTAGEM.get(chave, 'json')) || { whats: 0, janelas: 0, origens: {}, servicos: {}, janelasServ: {} };
  reg.janelasServ ||= {};
  if (tipo === 'janela') {
    reg.janelas++;
    if (serv) reg.janelasServ[serv] = (reg.janelasServ[serv] || 0) + 1;
  } else {
    reg.whats++;
    reg.origens[de] = (reg.origens[de] || 0) + 1;
    if (serv) reg.servicos[serv] = (reg.servicos[serv] || 0) + 1;
  }
  // guarda por 400 dias
  await env.CONTAGEM.put(chave, JSON.stringify(reg), { expirationTtl: 400 * 86400 });
  return new Response(null, { status: 204 });
}

// Bloqueio de tentativas no painel: depois de 5 senhas erradas, o mesmo aparelho/rede
// fica 15 minutos sem poder tentar. Guarda só um resumo (hash) do IP, nunca o IP em si,
// e a marca some sozinha depois dos 15 minutos.
const MAX_ERROS = 5;
const BLOQUEIO_S = 15 * 60;
async function chaveErros(req) {
  const ip = req.headers.get('CF-Connecting-IP') || 'sem-ip';
  const h = await crypto.subtle.digest('SHA-256', utf8(`frio|${ip}`));
  return 'erros:' + [...new Uint8Array(h)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function painelProtegido(env, req, url) {
  const chave = await chaveErros(req);
  const erros = parseInt((await env.CONTAGEM.get(chave)) || '0', 10);
  if (erros >= MAX_ERROS) {
    return json({ erro: 'bloqueado', minutos: Math.round(BLOQUEIO_S / 60) }, 429);
  }
  if (!senhaOk(env, req)) {
    await env.CONTAGEM.put(chave, String(erros + 1), { expirationTtl: BLOQUEIO_S });
    return json({ erro: 'senha', restam: Math.max(0, MAX_ERROS - erros - 1) }, 401);
  }
  if (erros) await env.CONTAGEM.delete(chave);
  return resumo(env, url);
}

async function resumo(env, url) {
  const dias = Math.min(Math.max(parseInt(url.searchParams.get('dias') || '30', 10) || 30, 1), 365);
  const lista = [];
  const agora = Date.now();
  const datas = [...Array(dias)].map((_, i) => hoje(new Date(agora - i * 86400000)));
  const regs = await Promise.all(datas.map((d) => env.CONTAGEM.get(`dia:${d}`, 'json')));
  datas.forEach((d, i) => lista.push({ dia: d, ...(regs[i] || { whats: 0, janelas: 0, origens: {}, servicos: {}, janelasServ: {} }) }));
  return json({ hoje: hoje(), dias: lista });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (req.method === 'POST' && url.pathname === '/t') return await registrar(env, req);
      if (req.method === 'GET' && url.pathname === '/saude') return json({ ok: true, hoje: hoje() });
      if (req.method === 'GET' && (url.pathname === '/painel' || url.pathname === '/')) {
        return new Response(PAINEL, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (req.method === 'GET' && url.pathname === '/admin/resumo') return await painelProtegido(env, req, url);
      return json({ erro: 'não encontrado' }, 404);
    } catch (e) {
      return json({ erro: 'falha' }, 500);
    }
  },
};
