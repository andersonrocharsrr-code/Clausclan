/* Ofertas: busca nas lojas ao mesmo tempo, mostra do menor para o maior preço e guarda os salvos no aparelho. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const L = window.Lojas;
  const Cap = window.Capacitor;
  const NATIVO = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = (n) => (Cap && Cap.Plugins && Cap.Plugins[n]) || null;
  const UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

  const ler = (k, p) => { try { return JSON.parse(localStorage.getItem('ofertas.' + k)) ?? p; } catch { return p; } };
  const gravar = (k, v) => localStorage.setItem('ofertas.' + k, JSON.stringify(v));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reais = (n) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const lojaDe = (id) => [...L.LOJAS, ...L.ATALHOS].find((l) => l.id === id) || { nome: id };

  const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${window.ICONES[n] || ''}</svg>`;
  document.querySelectorAll('[data-ic]').forEach((e) => { e.innerHTML = ic(e.dataset.ic); });

  const id = (p) => p.chave || p.url;

  let busca = '', vez = 0, produtos = [], estado = {}, mostrados = [];
  // Guarda as desligadas: loja nova entra ligada sozinha.
  let ligadas = L.LOJAS.map((l) => l.id).filter((id) => !ler('desligadas', []).includes(id));
  if (!ligadas.length) ligadas = L.LOJAS.map((l) => l.id);
  let salvos = ler('salvos', []);

  let tAviso;
  function aviso(t) { const a = $('#aviso'); a.textContent = t; a.hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, 3500); }

  // A página da loja vem direto pelo celular (CapacitorHttp). No navegador comum as lojas não deixam (CORS).
  async function pegar(url) {
    if (window.OFERTAS_PEGAR) return window.OFERTAS_PEGAR(url); // testes
    if (!NATIVO) throw new Error('so-no-app');
    const r = await plugin('CapacitorHttp').get({ url, headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html,application/json' }, responseType: 'text', connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status > 299) throw new Error('http ' + r.status);
    return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
  }

  // Desconto do Pix lido no site da loja, guardado por um dia. Se não der para ler, usa o último que valeu.
  const lendoPix = {};
  async function taxaPix(lojaId, achados) {
    const g = ler('pix', {})[lojaId], hoje = new Date().toLocaleDateString('en-CA');
    if (g && g.dia === hoje) return g.taxa;
    try {
      const taxa = await (lendoPix[lojaId] = lendoPix[lojaId] || L.PIX[lojaId](pegar, achados));
      if (taxa !== null) { gravar('pix', { ...ler('pix', {}), [lojaId]: { taxa, dia: hoje } }); return taxa; }
    } catch (e) { /* fica com o último */ } finally { delete lendoPix[lojaId]; }
    return g ? g.taxa : 0;
  }

  async function buscarNa(loja, minhaVez) {
    if (!loja.busca(busca)) { estado[loja.id] = { fase: 'fora' }; desenhar(); return; }
    estado[loja.id] = { fase: 'buscando' };
    try {
      const pagina = await pegar(loja.busca(busca));
      let achados = L.lerLoja(loja, pagina);
      if (L.PIX[loja.id] && achados.length) achados = L.comPix(achados, await taxaPix(loja.id, achados));
      if (minhaVez !== vez) return;
      produtos = produtos.filter((p) => p.loja !== loja.id).concat(achados);
      // Página veio, mas sem nenhum produto: pode ser bloqueio. Não dizer "não tem".
      estado[loja.id] = achados.length || L.naoTem(loja, pagina) ? { fase: 'ok' } : { fase: 'falha' };
      atualizarSalvos(achados);
      if (loja.id === 'buscape') detalharBuscape(achados, minhaVez);
    } catch (e) {
      if (minhaVez !== vez) return;
      estado[loja.id] = { fase: 'falha', erro: e.message };
    }
    desenhar();
  }

  // Nos produtos do Buscapé vendidos em mais de uma loja, busca o preço de cada uma (até 8 por busca).
  async function detalharBuscape(achados, minhaVez) {
    const alvo = L.comparar(achados, busca).lista.filter((p) => p.qtLojas > 1).slice(0, 8);
    await Promise.all(alvo.map(async (p) => {
      try {
        const ofertas = L.lerOfertasBuscape(await pegar(p.url), p);
        if (minhaVez !== vez || !ofertas.length) return;
        produtos = produtos.filter((x) => id(x) !== id(p)).concat(ofertas);
        atualizarSalvos(ofertas);
        desenhar();
      } catch { /* fica o preço que já estava */ }
    }));
  }

  // Site da loja numa janela dentro do app (Chrome embutido); no navegador, uma aba.
  function abrirDentro(url) {
    const B = NATIVO && plugin('Browser');
    if (B) B.open({ url, toolbarColor: '#0f5c43' }).catch(() => window.open(url, '_blank'));
    else window.open(url, '_blank');
  }

  // "de": a busca que mostrou as opções, para elas continuarem em cima depois de escolher uma.
  let origem = '';
  function buscar(q, de) {
    q = q.trim();
    if (!q) return;
    origem = de || q; esconderSugestoes();
    busca = q; vez++; produtos = []; estado = {};
    $('#q').value = q; $('#q').blur();
    $('#min').value = $('#max').value = $('#vend').value = '';
    fechar();
    gravar('recentes', [q, ...ler('recentes', []).filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, 8));
    aba('buscar');
    L.LOJAS.filter((l) => ligadas.includes(l.id)).forEach((l) => buscarNa(l, vez));
    desenhar();
  }

  // "i" é a posição na lista de onde o produto veio. deitado: cartão largo, usado nos salvos.
  function cartao(p, i, { melhor, deitado } = {}) {
    const salvo = salvos.some((s) => id(s) === id(p));
    const quem = p.vendedor && p.vendedor.toLowerCase() !== lojaDe(p.loja).nome.toLowerCase() ? `${p.loja === 'buscape' ? L.vendedorDe(p) : p.vendedor}, pelo ` : '';
    return `<article class="item ${melhor ? 'melhor' : ''} ${deitado ? 'lado' : ''}">
      ${melhor ? '<span class="selo">Melhor oferta</span>' : ''}
      <button class="cor" data-salvar="${i}" aria-pressed="${salvo}" aria-label="${salvo ? 'Remover dos salvos' : 'Salvar'}">${ic('heart')}</button>
      <button class="foto" data-ir="${i}" tabindex="-1" aria-hidden="true">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy">` : ''}</button>
      <div class="tx"><p class="nome">${esc(p.titulo)}</p><p class="preco">${reais(p.preco)}</p>
      ${p.pix ? `<p class="pgto">no Pix${p.normal > p.preco ? `, ou ${reais(p.normal)}` : ' ou à vista'}</p>` : ''}
      <p class="loja">${esc(quem + lojaDe(p.loja).nome)}${deitado ? `, visto em ${new Date(p.visto).toLocaleDateString('pt-BR')}` : ''}</p>
      ${p.usado ? '<p class="nota">Produto usado</p>' : ''}
      ${p.suspeito ? '<p class="nota">Preço muito abaixo dos outros. Confira o vendedor antes de pagar.</p>' : ''}
      ${p.precoSalvo && p.preco < p.precoSalvo ? `<p class="baixou">Baixou ${reais(p.precoSalvo - p.preco)} desde que você salvou</p>` : ''}
      ${deitado ? `<div class="acoes"><button class="ir" data-ir="${i}">Ver na loja</button><button class="denovo" data-recente="${esc(p.busca)}">Buscar de novo</button></div>` : `<button class="ir" data-ir="${i}">Ver na loja</button>`}</div></article>`;
  }

  function desenharInicio() {
    const rec = ler('recentes', []);
    $('#inicio').innerHTML = `<div class="titulo"><h2>Seções</h2><button data-painel="">Ver todas</button></div>
      <div class="secoes">${window.SECOES.slice(0, 8).map((s, i) => `<button data-painel="${i}"><i>${ic(s[0])}</i><span>${esc(s[1]).replace("Eletrodo", "Eletro&shy;do")}</span></button>`).join('')}</div>
      ${rec.length ? `<div class="titulo"><h2>Buscas recentes</h2></div><div class="fichas">${rec.map((r) => `<button class="ficha" data-recente="${esc(r)}">${esc(r)}</button>`).join('')}</div>` : ''}
      ${salvos.length ? `<div class="titulo"><h2>Seus salvos</h2><button data-aba="salvos">Ver todos</button></div>${salvos.slice(0, 2).map((p, i) => cartao(p, i, { deitado: true })).join('')}` : ''}`;
  }

  function desenhar() {
    const inicio = !busca;
    $('#inicio').hidden = !inicio; $('#barra').hidden = inicio; $('#versao').hidden = !inicio && !nova;
    // O número é o de ofertas que combinam com a busca, não tudo o que a loja mandou.
    const valem = busca ? L.comparar(produtos, busca, { tudo: $('#tudo').checked, usados: $('#usados').checked }).lista : [];
    $('#lojas').innerHTML = L.LOJAS.map((l) => {
      const e = estado[l.id], n = valem.filter((p) => p.loja === l.id).length;
      const t = !e ? '' : e.fase === 'buscando' ? '…' : e.fase === 'falha' ? '!' : e.fase === 'fora' ? '–' : n;
      return `<button class="ficha ${e && e.fase === 'falha' ? 'falha' : ''}" data-loja="${l.id}" aria-pressed="${ligadas.includes(l.id)}">${esc(l.nome)}<b>${t}</b></button>`;
    }).join('');
    $('#opcoes').hidden = true;
    if (inicio) { $('#andamento').hidden = true; $('#resumo').textContent = ''; $('#lista').innerHTML = ''; $('#verOfertas').textContent = 'Pronto'; desenharInicio(); return; }

    const vend = $('#vend').value;
    const nomes = [...new Set([...L.comparar(produtos, busca, { lojas: ligadas, tudo: $('#tudo').checked, usados: $('#usados').checked }).lista.map(L.vendedorDe), ...(vend ? [vend] : [])])].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    $('#vend').innerHTML = `<option value="">Todas as lojas</option>${nomes.map((n) => `<option ${n === vend ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
    const r = L.comparar(produtos, busca, { lojas: ligadas, min: L.lerPreco($('#min').value), max: L.lerPreco($('#max').value), ordem: $('#ordem').value, vendedor: vend, tudo: $('#tudo').checked, usados: $('#usados').checked });
    const vivas = L.LOJAS.filter((l) => ligadas.includes(l.id));
    const faltam = vivas.filter((l) => estado[l.id] && estado[l.id].fase === 'buscando').length, buscando = faltam > 0;
    // Parecidos só depois que todas responderam: a oferta certa ainda pode chegar.
    if (r.parecidos && buscando) r.lista = [];
    const enviado = L.paraLoja(busca), n = r.lista.length, quantas = `${n} ${n === 1 ? 'oferta' : 'ofertas'}`;
    const falhas = vivas.filter((l) => estado[l.id] && estado[l.id].fase === 'falha');
    $('#total').textContent = n ? quantas : buscando ? 'Buscando…' : 'Nenhuma oferta';
    $('#verOfertas').textContent = n ? `Ver ${quantas}` : 'Fechar';
    $('#andamento').hidden = !buscando; $('#andamento').max = vivas.length; $('#andamento').value = vivas.length - faltam;
    const usadosF = [$('#ordem').value !== 'menor', vend, $('#min').value, $('#max').value, $('#tudo').checked, $('#usados').checked, ligadas.length < L.LOJAS.length].filter(Boolean).length;
    $('#qtFiltros').hidden = !usadosF; $('#qtFiltros').textContent = usadosF;
    $('#resumo').textContent = [buscando ? `${vivas.length - faltam} de ${vivas.length} lojas responderam.` : n ? 'O frete não está incluído.' : '',
      enviado.toLowerCase() !== busca.trim().toLowerCase() ? `Procurei nas lojas por “${enviado}”.` : ''].filter(Boolean).join(' ');
    const op = L.opcoesDe(origem);
    $('#opcoes').hidden = !op.length;
    if (op.length) $('#opcoes').innerHTML = `<h2>Qual você procura?</h2><div class="fichas">${L.unicas([origem, ...op]).map((o, i) => `<button class="ficha" data-opcao="${esc(o)}" aria-pressed="${o === busca}">${i ? esc(o) : 'Tudo de ' + esc(o)}</button>`).join('')}</div>`;
    const rel = buscando ? [] : r.relacionados.slice(0, 20);
    mostrados = [...r.lista, ...rel];
    const ordem = r.melhor ? [r.melhor, ...r.lista.filter((p) => p !== r.melhor)] : r.lista;
    let h = ordem.map((p) => cartao(p, r.lista.indexOf(p), { melhor: p === r.melhor })).join('');
    if (h) h = `<div class="grade">${h}</div>`;
    else if (buscando) h = `<div class="grade">${'<div class="vulto"></div>'.repeat(4)}</div>`;
    if (r.parecidos && n) h = `<p class="vazio">Não achei exatamente “${esc(busca)}”. Estes são parecidos:</p>` + h;
    if (!h && falhas.length < vivas.length) h = '<p class="vazio">Nada com esse nome e esses filtros. Tente menos palavras ou, em Filtrar, marque "Mostrar parecidos".</p>';
    if (rel.length) h += `<h2>Relacionados</h2><div class="grade">${rel.map((p, i) => cartao(p, r.lista.length + i)).join('')}</div>`;
    if (falhas.length && !buscando) {
      h += falhas.every((l) => estado[l.id].erro === 'so-no-app')
        ? '<p class="vazio">A busca funciona no app instalado no celular. No navegador, as lojas não deixam consultar.</p>'
        : `<p class="vazio">Não consegui ler: ${falhas.map((l) => esc(l.nome)).join(', ')}. Abra a busca direto na loja:</p>`;
      h += `<div class="fichas">${falhas.map((l) => `<button class="ficha" data-abrir="${l.id}">Abrir ${esc(l.nome)}</button>`).join('')}</div>`;
    }
    if (!buscando) h += `<h2>Compare também em</h2><p class="resumo">Estas não deixam o app ler os preços. O site delas abre aqui dentro, com a busca pronta.</p><div class="fichas">${[...vivas.filter((l) => estado[l.id] && estado[l.id].fase === 'fora'), ...L.ATALHOS].map((l) => `<button class="ficha" data-abrir="${l.id}">Abrir ${esc(l.nome)}</button>`).join('')}</div>`;
    $('#lista').innerHTML = h;
  }

  // Um salvo que aparece de novo numa busca ganha o preço de agora.
  function atualizarSalvos(achados) {
    let mudou = false;
    for (const s of salvos) {
      const a = achados.find((p) => id(p) === id(s));
      if (a) { s.preco = a.preco; s.url = a.url; s.visto = Date.now(); mudou = true; }
    }
    if (mudou) { gravar('salvos', salvos); desenharSalvos(); }
  }
  function desenharSalvos() {
    $('#qtSalvos').textContent = salvos.length || '';
    $('#salvos').innerHTML = '<h2>Salvos</h2>' + (salvos.length
      ? '<p class="resumo">O preço é o da última vez que o produto apareceu numa busca.</p>' + salvos.map((p, i) => cartao(p, i, { deitado: true })).join('')
      : '<p class="vazio">Toque no coração de uma oferta para guardar aqui e ver se o preço baixou.</p>');
    if (!busca) desenharInicio();
  }

  function marcarAba() { document.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === ($('#salvos').hidden ? 'buscar' : 'salvos'))); }
  function aba(n) {
    fechar();
    $('#buscar').hidden = n !== 'buscar'; $('#salvos').hidden = n !== 'salvos'; marcarAba();
    if (n === 'salvos') desenharSalvos();
    scrollTo(0, 0);
  }
  function irInicio() { busca = ''; vez++; $('#q').value = ''; desenhar(); aba('buscar'); }

  // Painel das seções (3 pontos) e folha do Filtrar.
  let voltarPara = null;
  function abrirJanela(j) { voltarPara = document.activeElement; j.hidden = false; document.body.classList.add('preso'); j.querySelector('button').focus({ preventScroll: true }); }
  function fechar() {
    const aberta = !$('#folha').hidden || !$('#painel').hidden;
    $('#folha').hidden = $('#painel').hidden = true; document.body.classList.remove('preso');
    if (aberta && voltarPara && voltarPara.isConnected) voltarPara.focus({ preventScroll: true });
    return aberta;
  }
  function abrirPainel(i) {
    $('#secoes').innerHTML = window.SECOES.map((s, n) => `<details name="secao" ${String(n) === i ? 'open' : ''}><summary><i>${ic(s[0])}</i>${esc(s[1])}<i>${ic('chevron-down')}</i></summary><div class="fichas">${s[2].map((b) => `<button class="ficha" data-secao="${esc(b)}">${esc(b)}</button>`).join('')}</div></details>`).join('')
      + `<button class="escolher" data-folha="1">${ic('store')}Escolher as lojas da busca</button>`;
    abrirJanela($('#painel'));
    const a = $('#secoes [open]'); if (a) a.scrollIntoView({ block: 'start' });
  }

  // Foto que não carrega: fica só o espaço em branco.
  document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.style.visibility = 'hidden'; }, true);
  // Sugestões ao digitar: as do app na hora e as da Bemol logo depois.
  let vezSug = 0, espera;
  function esconderSugestoes() { vezSug++; clearTimeout(espera); $('#sugestoes').hidden = true; }
  function mostrarSugestoes(l) {
    $('#sugestoes').hidden = !l.length;
    $('#sugestoes').innerHTML = l.map((s) => `<button type="button" data-sugestao="${esc(s)}">${esc(s)}</button>`).join('');
  }
  $('#q').addEventListener('input', () => {
    esconderSugestoes();
    const t = $('#q').value, v = vezSug, minhas = L.sugerir(t, ler('recentes', []));
    mostrarSugestoes(minhas);
    if (t.trim().length < 3) return;
    espera = setTimeout(async () => {
      try {
        const j = JSON.parse(await pegar('https://www.bemol.com.br/api/io/_v/api/intelligent-search/autocomplete_suggestions?query=' + encodeURIComponent(t.trim())));
        if (v === vezSug) mostrarSugestoes(L.unicas([...minhas, ...(j.searches || []).map((s) => s.term)]).slice(0, 10));
      } catch (e) { /* sem internet ou no navegador: ficam as do app */ }
    }, 300);
  });
  $('#form').addEventListener('submit', (e) => { e.preventDefault(); buscar($('#q').value); });
  ['min', 'max', 'ordem', 'vend', 'tudo', 'usados'].forEach((id) => $('#' + id).addEventListener('input', desenhar));
  $('#limpar').onclick = () => {
    $('#min').value = $('#max').value = $('#vend').value = ''; $('#ordem').value = 'menor'; $('#tudo').checked = $('#usados').checked = false;
    ligadas = L.LOJAS.map((l) => l.id); gravar('desligadas', []);
    if (busca) L.LOJAS.filter((l) => !estado[l.id]).forEach((l) => buscarNa(l, vez));
    desenhar();
  };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!e.target.closest('#form,#sugestoes')) esconderSugestoes();
    if (e.target.classList.contains('tampa')) return fechar();
    if (!b) return;
    const d = b.dataset, fonte = b.closest('#salvos,#inicio') ? salvos : mostrados;
    if (d.aba === 'buscar' && $('#salvos').hidden) irInicio(); // já estava na busca: volta ao começo
    else if (d.aba) aba(d.aba);
    else if ('painel' in d) abrirPainel(d.painel);
    else if (d.folha) { fechar(); abrirJanela($('#folha')); }
    else if (d.fechar) fechar();
    else if (d.secao) buscar(d.secao);
    else if (d.recente) buscar(d.recente);
    else if (d.sugestao) buscar(d.sugestao);
    else if (d.atualizar) atualizar();
    else if (d.procurar) verificarAtualizacao(true);
    else if (d.opcao) buscar(d.opcao, origem);
    else if (d.ir) window.open(fonte[d.ir].url, '_blank');
    else if (d.abrir) abrirDentro(lojaDe(d.abrir).pagina(busca));
    else if (d.salvar) {
      const p = fonte[d.salvar], tem = salvos.some((s) => id(s) === id(p));
      salvos = tem ? salvos.filter((s) => id(s) !== id(p)) : [{ ...p, precoSalvo: p.preco, busca, visto: Date.now() }, ...salvos];
      gravar('salvos', salvos); desenharSalvos(); desenhar();
      aviso(tem ? 'Removido dos salvos' : 'Oferta salva');
    } else if (d.loja) {
      const tem = ligadas.includes(d.loja);
      if (tem && ligadas.length === 1) return aviso('Deixe pelo menos uma loja');
      ligadas = tem ? ligadas.filter((x) => x !== d.loja) : [...ligadas, d.loja];
      gravar('desligadas', L.LOJAS.map((l) => l.id).filter((id) => !ligadas.includes(id)));
      if (!tem && busca && !estado[d.loja]) buscarNa(lojaDe(d.loja), vez);
      desenhar();
    }
  });

  // ---------- Atualização por dentro do app, sem instalar de novo ----------
  // Confere ao abrir e ao voltar para o app. A janela aparece uma vez por dia para cada versão;
  // depois do "Agora não", a faixa "Versão nova" continua na tela até atualizar.
  const URL_VERSAO = 'https://github.com/andersonrocharsrr-code/Clausclan/releases/download/ofertas/versao.json';
  const versaoAtual = Number(window.OFERTAS_VERSAO) || 0;
  let nova = null, conferiu = 0, baixando = false;
  function desenharVersao() {
    $('#versao').innerHTML = !versaoAtual ? '' : nova
      ? `<button class="ir" data-atualizar="1" ${baixando ? 'disabled' : ''}>${baixando ? 'Atualizando…' : 'Versão nova: tocar para atualizar'}</button>`
      : `<button class="ficha" data-procurar="1">Versão ${versaoAtual}. Procurar atualização</button>`;
    $('#versao').classList.toggle('nova', !!nova); $('#versao').hidden = !!busca && !nova;
  }
  async function verificarAtualizacao(pediu) {
    if (!NATIVO || !versaoAtual || baixando) return;
    if (!pediu && Date.now() - conferiu < 10 * 60000) return;
    conferiu = Date.now();
    let v;
    try {
      const r = await plugin('CapacitorHttp').get({ url: URL_VERSAO + '?t=' + Date.now(), connectTimeout: 15000, readTimeout: 15000 });
      v = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    } catch { conferiu = 0; if (pediu) aviso('Não consegui procurar agora. Confira a internet.'); return; }
    if (!(Number(v.versao) > versaoAtual)) { nova = null; desenharVersao(); if (pediu) aviso('Você já está com a versão mais nova'); return; }
    let apk = 0;
    try { apk = Number((await plugin('App').getInfo()).build) || 0; } catch { /* segue pelo APK */ }
    nova = { ...v, telas: !!plugin('CapacitorUpdater') && apk >= Number(v.apkMin || Infinity) };
    desenharVersao();
    const marca = new Date().toDateString() + ' v' + v.versao;
    if (!pediu && ler('perguntou', '') === marca) return;
    gravar('perguntou', marca);
    const f = $('#fundo');
    f.innerHTML = `<div class="caixa"><h2>Versão nova</h2><p>${nova.telas ? 'Atualiza em segundos, sem instalar de novo.' : 'Esta precisa baixar e instalar o app novo. Seus salvos continuam.'}</p><div class="acoes"><button class="ir" data-atualizar="1">Atualizar</button><button id="atuNao">Agora não</button></div></div>`;
    f.hidden = false;
    $('#atuNao').onclick = () => { f.hidden = true; };
  }
  async function atualizar() {
    $('#fundo').hidden = true;
    if (!nova || baixando) return;
    if (!nova.telas) return window.open(nova.apk, '_blank');
    const UPD = plugin('CapacitorUpdater');
    baixando = true; desenharVersao(); aviso('Baixando a versão nova…');
    try { await UPD.set(await UPD.download({ url: nova.zip, version: String(nova.versao), checksum: nova.checksum })); }
    catch { aviso('Não deu para atualizar agora. Toque de novo em "Versão nova".'); }
    baixando = false; desenharVersao();
  }
  if (NATIVO && plugin('CapacitorUpdater')) plugin('CapacitorUpdater').notifyAppReady().catch(() => {});
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarAtualizacao(); });

  if (NATIVO && plugin('App')) plugin('App').addListener('backButton', () => {
    if (!$('#fundo').hidden) $('#fundo').hidden = true;
    else if (fechar()) return;
    else if (!$('#sugestoes').hidden) esconderSugestoes();
    else if (!$('#salvos').hidden) aba('buscar');
    else if (busca) irInicio();
    else plugin('App').exitApp();
  });

  desenhar(); desenharSalvos(); desenharVersao(); verificarAtualizacao();
})();
