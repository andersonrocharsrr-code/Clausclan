// Painel do dono: /painel. Pede a senha (a mesma do painel do Caixa), guarda só nesta aba
// (sessionStorage) e mostra quantas pessoas tocaram no WhatsApp pelo site.
export const PAINEL = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Toques no WhatsApp · Companhia do Frio</title>
<style>
  :root { --fundo:#0b0d10; --cartao:#161b21; --linha:#252c35; --texto:#eef2f6; --texto2:#a3adb9; --azul:#4a9cec; color-scheme: dark; }
  @media (prefers-color-scheme: light) { :root { --fundo:#eef3f7; --cartao:#f8fafc; --linha:#cfdae5; --texto:#0d151d; --texto2:#4a5866; --azul:#1f6fc4; color-scheme: light; } }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { margin:0; background:var(--fundo); color:var(--texto); font:16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 48px; }
  h1 { font-size: 1.4rem; margin: 0 0 4px; }
  .sub { color: var(--texto2); margin: 0 0 20px; font-size: .95rem; }
  .entrar { display: flex; gap: 8px; }
  input { flex: 1; min-height: 48px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--linha); background: var(--cartao); color: var(--texto); font-size: 1rem; }
  button { min-height: 48px; padding: 0 18px; border-radius: 999px; border: 0; background: var(--azul); color: #fff; font-weight: 600; font-size: 1rem; cursor: pointer; }
  .erro { color: #e5735f; margin: 10px 0 0; min-height: 1.2em; }
  .numeros { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 8px 0 22px; }
  .num { background: var(--cartao); border: 1px solid var(--linha); border-radius: 16px; padding: 14px; }
  .num b { display: block; font-size: 2rem; line-height: 1.1; }
  .num span { color: var(--texto2); font-size: .85rem; }
  h2 { font-size: 1.05rem; margin: 22px 0 10px; }
  .barras { display: grid; gap: 8px; }
  .barra { display: grid; grid-template-columns: 150px 1fr 40px; gap: 10px; align-items: center; font-size: .92rem; }
  .barra i { display: block; height: 12px; border-radius: 6px; background: var(--azul); min-width: 2px; }
  .barra em { font-style: normal; text-align: right; color: var(--texto2); }
  .dias { display: flex; align-items: flex-end; gap: 3px; height: 120px; padding: 8px; background: var(--cartao); border: 1px solid var(--linha); border-radius: 16px; }
  .dias div { flex: 1; background: var(--azul); border-radius: 3px 3px 0 0; min-height: 2px; opacity: .85; }
  .eixo { display: flex; justify-content: space-between; color: var(--texto2); font-size: .8rem; margin-top: 4px; }
  .nota { color: var(--texto2); font-size: .85rem; margin-top: 24px; }
  [hidden] { display: none !important; }
  @media (max-width: 520px) { .barra { grid-template-columns: 110px 1fr 34px; } .num b { font-size: 1.6rem; } }
</style>
</head>
<body>
<main>
  <h1>Toques no WhatsApp</h1>
  <p class="sub">Site da Companhia do Frio · quantas vezes alguém tocou num botão de WhatsApp</p>

  <form id="login" class="entrar">
    <input id="senha" type="password" autocomplete="current-password" placeholder="Senha do painel" aria-label="Senha do painel">
    <button>Entrar</button>
  </form>
  <p class="erro" id="erro"></p>

  <section id="dados" hidden>
    <div class="numeros">
      <div class="num"><b id="n-hoje">0</b><span>hoje</span></div>
      <div class="num"><b id="n-7">0</b><span>7 dias</span></div>
      <div class="num"><b id="n-30">0</b><span>30 dias</span></div>
    </div>

    <h2>Últimos 30 dias</h2>
    <div class="dias" id="grafico" aria-label="Toques por dia"></div>
    <div class="eixo"><span id="e-ini"></span><span>hoje</span></div>

    <h2>Por serviço (30 dias)</h2>
    <div class="barras" id="por-servico"></div>

    <h2>Por botão (30 dias)</h2>
    <div class="barras" id="por-origem"></div>

    <p class="nota" id="janelas"></p>
    <p class="nota">Conta toques, não pessoas: se a mesma pessoa tocar duas vezes, conta duas. Nada de nome, telefone ou IP é guardado.</p>
  </section>
</main>
<script>
  const NOMES_S = { geladeira: 'Geladeira e freezer', horizontal: 'Freezer horizontal', cervejeira: 'Cervejeira', chopeira: 'Chopeira',
    instalacao: 'Instalação de ar', limpeza: 'Limpeza de ar', 'conserto-ar': 'Conserto de ar', camara: 'Câmara fria e balcão' };
  const NOMES_O = { topo: 'Botão do topo', abertura: 'Início da página', barra: 'Barra fixa (celular)', final: 'Chamada final',
    rodape: 'Rodapé', janela: 'Janela "Qual é o problema?"', direto: '"Falar direto com o técnico"', cartao: 'Cartão (sem janela)', chamada: 'Card de chamadas', outro: 'Outro' };
  const $ = (id) => document.getElementById(id);
  const soma = (dias, f) => dias.reduce((a, d) => a + f(d), 0);
  const junta = (dias, campo) => { const r = {}; for (const d of dias) for (const [k, v] of Object.entries(d[campo] || {})) r[k] = (r[k] || 0) + v; return r; };
  const barras = (el, obj, nomes) => {
    const itens = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...itens.map((i) => i[1]));
    el.replaceChildren(...(itens.length ? itens.map(([k, v]) => {
      const l = document.createElement('div'); l.className = 'barra';
      l.innerHTML = '<span></span><i></i><em></em>';
      l.children[0].textContent = nomes[k] || k; l.children[1].style.width = (v / max * 100) + '%'; l.children[2].textContent = v;
      return l;
    }) : [Object.assign(document.createElement('p'), { className: 'nota', textContent: 'Ainda sem toques.' })]));
  };
  async function carregar(senha) {
    $('erro').textContent = '';
    const r = await fetch('/admin/resumo?dias=30', { headers: { Authorization: 'Bearer ' + senha } });
    if (r.status === 429) { sessionStorage.removeItem('frio.senha'); $('erro').textContent = 'Muitas senhas erradas. Espere 15 minutos e tente de novo.'; return; }
    if (r.status === 401) {
      sessionStorage.removeItem('frio.senha');
      const d = await r.json().catch(() => ({}));
      $('erro').textContent = 'Senha errada.' + (typeof d.restam === 'number' ? (d.restam ? ' Restam ' + d.restam + ' tentativas.' : ' A próxima errada bloqueia por 15 minutos.') : '');
      return;
    }
    if (!r.ok) { $('erro').textContent = 'Não deu para carregar agora. Tente de novo.'; return; }
    sessionStorage.setItem('frio.senha', senha);
    const { dias } = await r.json();           // dias[0] = hoje
    $('n-hoje').textContent = dias[0].whats;
    $('n-7').textContent = soma(dias.slice(0, 7), (d) => d.whats);
    $('n-30').textContent = soma(dias, (d) => d.whats);
    const ordem = [...dias].reverse(), max = Math.max(1, ...ordem.map((d) => d.whats));
    $('grafico').replaceChildren(...ordem.map((d) => {
      const b = document.createElement('div'); b.style.height = (d.whats / max * 100) + '%';
      b.title = d.dia.split('-').reverse().join('/') + ': ' + d.whats; return b;
    }));
    $('e-ini').textContent = ordem[0].dia.split('-').reverse().slice(0, 2).join('/');
    barras($('por-servico'), junta(dias, 'servicos'), NOMES_S);
    barras($('por-origem'), junta(dias, 'origens'), NOMES_O);
    const jan = soma(dias, (d) => d.janelas || 0);
    const env = junta(dias, 'origens').janela || 0;
    $('janelas').textContent = 'Janela "Qual é o problema?": aberta ' + jan + ' vezes em 30 dias, com ' + env + ' envios para o WhatsApp.';
    $('login').hidden = true; $('dados').hidden = false;
  }
  $('login').addEventListener('submit', (e) => { e.preventDefault(); const s = $('senha').value.trim(); if (s) carregar(s); });
  const guardada = sessionStorage.getItem('frio.senha'); if (guardada) carregar(guardada);
</script>
</body>
</html>`;
