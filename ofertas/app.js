/* Ofertas: busca nas lojas ao mesmo tempo, mostra do menor para o maior preço e guarda os salvos no aparelho. */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const L = window.Lojas, K = window.Cupons;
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
  let desfazer = null; // o que o botão "Desfazer" do aviso faz
  function aviso(t, volta) {
    const a = $('#aviso'); a.textContent = t; a.hidden = false; desfazer = volta || null;
    if (volta) a.insertAdjacentHTML('beforeend', '<button data-desfazer="1">Desfazer</button>');
    clearTimeout(tAviso); tAviso = setTimeout(() => { a.hidden = true; }, volta ? 6000 : 3500);
  }

  // A página da loja vem direto pelo celular (CapacitorHttp). No navegador comum as lojas não deixam (CORS).
  // "latin": página antiga, em ISO-8859-1; vem em bytes para os acentos não quebrarem.
  async function pegar(url, latin) {
    if (window.OFERTAS_PEGAR) return window.OFERTAS_PEGAR(url, latin); // testes
    if (!NATIVO) throw new Error('so-no-app');
    const r = await plugin('CapacitorHttp').get({ url, headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html,application/json' }, responseType: latin ? 'arraybuffer' : 'text', connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status > 299) throw new Error('http ' + r.status);
    if (latin) return new TextDecoder('windows-1252').decode(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)));
    return typeof r.data === 'string' ? r.data : JSON.stringify(r.data);
  }

  async function postar(url, dados) {
    if (window.OFERTAS_POSTAR) return window.OFERTAS_POSTAR(url, dados); // testes
    if (!NATIVO) throw new Error('so-no-app');
    const r = await plugin('CapacitorHttp').post({ url, headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' }, data: dados, connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status > 299) throw new Error('http ' + r.status);
    return r.data;
  }

  // ---- Cupons (as contas ficam em cupons.js) ----
  const lendoCod = {}, testados = new Map(), hostDe = (loja) => new URL(loja.pagina('a')).host;
  // Códigos publicados hoje no site da loja: lê a página inicial dela uma vez por dia.
  function codigosDe(loja) {
    const g = ler('codigos', {})[loja.id];
    if (g && g.dia === dia()) return Promise.resolve(g.l);
    return (lendoCod[loja.id] = lendoCod[loja.id] || pegar(`https://${hostDe(loja)}/`).then((h) => { const l = K.codigos(h); guardarCod(loja.id, l); return l; }).finally(() => { delete lendoCod[loja.id]; }));
  }
  function guardarCod(n, l) { gravar('codigos', { ...ler('codigos', {}), [n]: { dia: dia(), l } }); }
  // Pergunta à loja quanto fica o produto com cada código. Os vencidos saem da lista do dia.
  async function testarCupons(loja, p, novo) {
    const k = id(p), t = testados.get(k);
    if (!novo && t && Date.now() - t.visto < 30 * 60000) return t.l;
    const cods = await codigosDe(loja);
    if (!cods.length || !p.sku) return [];
    const url = K.endereco(hostDe(loja), loja.id), conta = async (c) => K.lerConta(await postar(url, K.pedido(p, c)));
    const sem = await conta(''), contas = [], mortos = [];
    for (let i = 0; i < cods.length; i += 4) {
      (await Promise.all(cods.slice(i, i + 4).map((c) => conta(c.cod).then((x) => ({ cupom: c, conta: x }), () => null)))).filter(Boolean)
        .forEach((x) => (x.conta.morto ? mortos.push(x.cupom.cod) : contas.push(x)));
    }
    if (mortos.length) guardarCod(loja.id, (await codigosDe(loja)).filter((c) => !mortos.includes(c.cod)));
    const l = K.melhor(p, sem, contas); testados.set(k, { l, visto: Date.now() });
    return l;
  }
  // Nas 3 ofertas mais baratas de cada loja que tem cupom.
  async function cupomNasOfertas(loja, minhaVez) {
    if (!K.LOJAS[loja.id]) return;
    const alvo = L.comparar(produtos, busca, { lojas: [loja.id] }).lista.filter((p) => !p.usado).slice(0, 3);
    for (const a of alvo) {
      let l = [];
      try { l = await testarCupons(loja, a); } catch (e) { return; } // sem cupom, a oferta continua igual
      if (minhaVez !== vez) return;
      const p = l.length && produtos.find((x) => id(x) === id(a));
      if (p) { p.cupom = l[0]; desenhar(); }
    }
  }
  // Cupom que vale para todos entra no preço; o de primeira compra só aparece embaixo.
  const paga = (p) => (p.cupom && !p.cupom.primeira ? p.cupom.preco : p.preco);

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

  // Produtos de uma busca, já com o preço do Pix. "leu" falso: a página veio sem nenhum produto e pode ser bloqueio; não dizer "não tem".
  async function lerBusca(loja, url) {
    let pagina = '', achados = [], erro = null;
    try { pagina = await pegar(url, loja.latin); achados = L.lerLoja(loja, pagina); } catch (e) { if (!loja.outra || !/^http 404/.test(e.message)) throw e; erro = e; }
    if (!achados.length && loja.outra && (!loja.soSeDesviar || /"redirect":"/.test(pagina))) {
      try { pagina = await pegar(loja.outra(url)); achados = L.lerLoja(loja, pagina); } catch (e) { throw erro || e; }
    }
    if (L.PIX[loja.id] && achados.length) achados = L.comPix(achados, await taxaPix(loja.id, achados));
    return { achados, leu: !!achados.length || L.naoTem(loja, pagina) };
  }

  // Escrita consertada: procura também como a pessoa escreveu. TV de 80 polegadas quase não existe: procura junto as de 75 e 85.
  async function lerTudo(loja, q0) {
    const [certa, ...perto] = await Promise.all([lerBusca(loja, loja.busca(q0)), ...[...L.buscasPerto(q0), ...(L.escrito(q0) ? [L.escrito(q0)] : [])].map((q) => (loja.busca(q, true) ? lerBusca(loja, loja.busca(q, true)) : Promise.reject()).catch(() => ({ achados: [] })))]);
    const vistos = new Set(), achados = [certa, ...perto].flatMap((x) => x.achados).filter((p) => !vistos.has(id(p)) && vistos.add(id(p)));
    return { achados, leu: certa.leu || !!achados.length };
  }

  async function buscarNa(loja, minhaVez) {
    if (!loja.busca(busca)) { estado[loja.id] = { fase: 'fora' }; desenhar(); return; }
    estado[loja.id] = { fase: 'buscando' };
    try {
      const { achados, leu } = await lerTudo(loja, busca);
      if (minhaVez !== vez) return;
      produtos = produtos.filter((p) => p.loja !== loja.id).concat(achados);
      estado[loja.id] = { fase: leu ? 'ok' : 'falha' };
      atualizarSalvos(achados);
      if (loja.id === 'buscape') detalharBuscape(achados, minhaVez);
    } catch (e) {
      if (minhaVez !== vez) return;
      estado[loja.id] = { fase: 'falha', erro: e.message };
    }
    desenhar();
    cupomNasOfertas(loja, minhaVez);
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
  function cartao(p, i, { melhor, deitado, promo } = {}) {
    const salvo = salvos.some((s) => id(s) === id(p));
    const quem = p.vendedor && p.vendedor.toLowerCase() !== lojaDe(p.loja).nome.toLowerCase() ? `${p.loja === 'buscape' ? L.vendedorDe(p) : p.vendedor}, pelo ` : '';
    const c = p.cupom, geral = c && !c.primeira;
    return `<article class="item ${melhor ? 'melhor' : ''} ${deitado ? 'lado' : ''}">
      ${promo ? `<span class="selo baixa">−${p.taxa}%${p.nova ? ' · nova' : ''}</span>` : c ? `<span class="selo tique">${ic('ticket-percent')}Cupom ${c.diz || c.taxa + '%'}</span>` : melhor ? '<span class="selo">Melhor oferta</span>' : ''}
      <button class="cor" data-salvar="${i}" aria-pressed="${salvo}" aria-label="${salvo ? 'Remover dos salvos' : 'Salvar'}">${ic('heart')}</button>
      <button class="foto" data-ir="${i}" tabindex="-1" aria-hidden="true">${p.imagem ? `<img src="${esc(p.imagem)}" alt="" loading="lazy">` : ''}</button>
      <div class="tx"><p class="nome">${esc(p.titulo)}</p>${promo ? `<p class="pgto antes">De <s>${reais(p.de)}</s></p>` : ''}<p class="preco">${reais(geral ? c.preco : p.preco)}</p>
      ${geral ? `<p class="pgto"><b>com o cupom${c.pix ? ', no Pix' : ''}</b>. Sem ele, ${reais(p.preco)}</p>` : ''}${!geral && p.pix ? `<p class="pgto">no Pix${p.normal > p.preco ? `, ou ${reais(p.normal)}` : ' ou à vista'}</p>` : ''}
      ${c && c.primeira ? `<p class="pgto"><b>${reais(c.preco)} com cupom</b> na primeira compra</p>` : ''}
      <p class="loja">${esc(quem + lojaDe(p.loja).nome)}${deitado ? `, preço de ${quando(p.visto)}` : ''}</p>
      ${promo && p.menor ? `<p class="baixou">Menor preço entre ${p.menor} lojas</p>` : ''}
      ${p.usado ? '<p class="nota">Produto usado</p>' : ''}
      ${p.suspeito ? '<p class="nota">Preço muito abaixo dos outros. Confira o vendedor antes de pagar.</p>' : ''}
      ${deitado ? situacao(p) : ''}
      ${deitado ? `<div class="acoes"><button class="ir" data-ir="${i}">Ver na loja</button><button class="denovo" data-acompanhar="${esc(id(p))}">${p.alvo ? 'Meu preço' : 'Acompanhar'}</button></div>` : c ? `<button class="ir" data-cupom="${i}">Usar cupom</button>` : `<button class="ir" data-ir="${i}">Ver na loja</button>`}</div></article>`;
  }

  function desenharInicio() {
    const rec = ler('recentes', []);
    const bom = salvos.filter((s) => s.novo || chegou(s));
    $('#inicio').innerHTML = `${bom.length ? `<button class="boa" data-aba="salvos">${ic('trending-down')}<span><b>${bom.length === 1 ? 'Um salvo baixou de preço' : `${bom.length} salvos baixaram de preço`}</b>${esc(bom[0].titulo)}: ${reais(bom[0].preco)}</span></button>` : ''}
      <div class="destaques"><button data-aba="promos"><i>${ic('badge-percent')}</i><b>Promoções</b>Por tipo de produto</button><button data-aba="cupons"><i>${ic('ticket-percent')}</i><b>Cupons</b>Testados nas lojas</button></div>
      <div class="titulo"><h2>Seções</h2><button data-aba="secoes">Ver todas</button></div>
      <div class="secoes">${window.SECOES.slice(0, 8).map((s, i) => `<button data-versecao="${i}"><i>${ic(s[0])}</i><span>${esc(s[1]).replace("Eletrodo", "Eletro&shy;do")}</span></button>`).join('')}</div>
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
    if (r.lista.some((p) => p.cupom)) {
      const sinal = $('#ordem').value === 'maior' ? -1 : 1;
      r.lista.sort((a, b) => a.suspeito - b.suspeito || sinal * (paga(a) - paga(b)));
      if (r.melhor) r.melhor = r.lista.filter((p) => !p.suspeito && !p.usado).reduce((m, p) => (paga(p) < paga(m) ? p : m), r.melhor);
    }
    // As que não vendem esse tipo de produto não contam.
    const vivas = L.LOJAS.filter((l) => ligadas.includes(l.id) && !(estado[l.id] && estado[l.id].fase === 'fora'));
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
      enviado.toLowerCase() !== busca.trim().toLowerCase() ? `Procurei nas lojas por “${enviado}”.` : '', !buscando && n && Lojas.escolher(busca) ? `Confira ${Lojas.escolher(busca)} na loja antes de comprar.` : ''].filter(Boolean).join(' ');
    // Consertou letra errada? Diz e deixa procurar do jeito que a pessoa escreveu.
    const mudou = L.consertou(busca);
    $('#comoEscrevi').hidden = !mudou; $('#comoEscrevi').textContent = 'Procurar do jeito que escrevi';
    const op = L.opcoesDe(origem);
    $('#opcoes').hidden = !op.length;
    if (op.length) $('#opcoes').innerHTML = `<h2>Qual você procura?</h2><div class="fichas">${L.unicas([origem, ...op]).map((o, i) => `<button class="ficha" data-opcao="${esc(o)}" aria-pressed="${o === busca}">${i ? esc(o) : 'Tudo de ' + esc(L.entender(o))}</button>`).join('')}</div>`;
    // Com bastante oferta certa, não enche a tela com o que é só parecido.
    const rel = buscando || n >= 10 ? [] : r.relacionados.slice(0, 20);
    mostrados = [...r.lista, ...rel];
    const ordem = r.melhor ? [r.melhor, ...r.lista.filter((p) => p !== r.melhor)] : r.lista;
    let h = ordem.map((p) => cartao(p, r.lista.indexOf(p), { melhor: p === r.melhor })).join('');
    if (h) h = `<div class="grade">${h}</div>`;
    else if (buscando) h = `<div class="grade">${'<div class="vulto"></div>'.repeat(4)}</div>`;
    const tm = r.tamanhos, lista = tm && tm.achados.map((x) => String(x).replace('.', ',')).join('; ').replace(/; (?=\d+(;|$))/g, ', ').replace(/, (\d+)$/, ' e $1');
    if (r.parecidos && n) h = `<p class="vazio">${tm ? tm.nome ? `Não achei de ${String(tm.pedido).replace('.', ',')} ${tm.nome} nas lojas. Estes são os de medida mais próxima${tm.achados.length > 6 ? '' : `: ${lista} ${tm.nome}`}.` : `Não achei TV de ${tm.pedido} polegadas nas lojas. Estas são as de tamanho mais próximo: ${lista} polegadas.` : `Não achei exatamente “${esc(busca)}”. Estes são parecidos:`}</p>` + h;
    if (!h && r.usadosFora && !buscando) h = '<p class="vazio">Novo eu não achei. Só tem usado ou seminovo:</p>';
    if (!h && falhas.length < vivas.length) h = '<p class="vazio">Nada com esse nome e esses filtros. Tente menos palavras ou, em Filtrar, marque "Mostrar parecidos".</p>';
    if (r.usadosFora && !buscando) h += `<div class="fichas mais"><button class="ficha" data-usados="1">Ver também ${r.usadosFora} ${r.usadosFora === 1 ? 'usado ou seminovo' : 'usados e seminovos'}</button></div>`;
    if (rel.length) h += `<h2>Relacionados</h2><div class="grade">${rel.map((p, i) => cartao(p, r.lista.length + i)).join('')}</div>`;
    if (falhas.length && !buscando) {
      h += falhas.every((l) => estado[l.id].erro === 'so-no-app')
        ? '<p class="vazio">A busca funciona no app instalado no celular. No navegador, as lojas não deixam consultar.</p>'
        : `<p class="vazio">Não consegui ler: ${falhas.map((l) => esc(l.nome)).join(', ')}. Abra a busca direto na loja:</p>`;
      h += `<div class="fichas">${falhas.map((l) => `<button class="ficha" data-abrir="${l.id}">Abrir ${esc(l.nome)}</button>`).join('')}</div>`;
    }
    if (!buscando) h += `<h2>Compare também em</h2><p class="resumo">Estas não deixam o app ler os preços. O site delas abre aqui dentro, com a busca pronta.</p><div class="fichas">${L.atalhosDe(busca).map((l) => `<button class="ficha" data-abrir="${l.id}">Abrir ${esc(l.nome)}</button>`).join('')}</div>`;
    $('#lista').innerHTML = h;
  }

  // ---- Salvos: acompanhar o preço ----
  const dia = (t) => new Date(t || Date.now()).toLocaleDateString('en-CA');
  const curta = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
  const quando = (t) => (dia(t) === dia() ? 'hoje' : new Date(t).toLocaleDateString('pt-BR'));
  const chegou = (s) => !!s.alvo && s.preco <= s.alvo;
  // O link direto do Buscapé pode mudar: aí vale o mesmo nome na mesma loja.
  const mesmo = (s, p) => id(s) === id(p) || (s.loja === 'buscape' && p.loja === 'buscape' && s.titulo === p.titulo && (!s.vendedor || s.vendedor === p.vendedor));

  function situacao(s) {
    const dif = s.precoSalvo ? s.preco - s.precoSalvo : 0, h = s.hist || [];
    const l = [];
    if (chegou(s)) l.push(`<p class="chegou">Chegou no seu preço de ${reais(s.alvo)}</p>`);
    else if (s.alvo) l.push(`<p class="pgto">Esperando chegar a ${reais(s.alvo)}</p>`);
    if (dif <= -0.01) l.push(`<p class="baixou">Baixou ${reais(-dif)} desde que você salvou</p>`);
    else if (dif >= 0.01) l.push(`<p class="pgto">Subiu ${reais(dif)} desde que você salvou</p>`);
    // Queda enorme de um dia para o outro costuma ser outro vendedor ou erro da loja.
    if (h.length > 1 && s.preco < h[h.length - 2].p * 0.5) l.push('<p class="nota">Queda muito grande. Confira na loja antes de pagar.</p>');
    if (s.falta === 'sumiu') l.push('<p class="nota">Não apareceu mais na busca da loja. Pode ter acabado.</p>');
    else if (s.falta) l.push('<p class="nota">Não consegui conferir agora.</p>');
    return l.join('');
  }

  // Guarda o preço de agora: um ponto por dia no histórico.
  function anotar(s, a) {
    const antes = s.preco;
    if (!s.hist) s.hist = [{ d: dia(s.visto), p: antes }];
    Object.assign(s, { preco: a.preco, normal: a.normal, pix: a.pix, url: a.url, chave: a.chave, imagem: a.imagem || s.imagem, visto: Date.now(), falta: '' });
    const u = s.hist[s.hist.length - 1];
    if (u.d === dia()) u.p = a.preco; else s.hist.push({ d: dia(), p: a.preco });
    s.hist = s.hist.slice(-400);
    if (a.preco < antes - 0.009) s.novo = { de: s.novo ? s.novo.de : antes };
    else if (s.novo && a.preco >= s.novo.de) delete s.novo;
  }
  function atualizarSalvos(achados) {
    let mudou = false;
    for (const s of salvos) {
      const a = achados.find((p) => id(p) === id(s)) || achados.find((p) => mesmo(s, p));
      if (a) { anotar(s, a); mudou = true; }
    }
    if (mudou) { gravar('salvos', salvos); desenharSalvos(); }
  }

  // Confere o preço de cada salvo na loja dele, três por vez. Ao abrir o app, no máximo a cada 3 horas.
  let conferindo = null;
  async function conferirSalvos(pediu) {
    if (conferindo || !salvos.length || (!NATIVO && !window.OFERTAS_PEGAR)) return;
    if (!pediu && Date.now() - ler('conferido', 0) < 3 * 3600000) return;
    const fila = salvos.slice().sort((a, b) => a.visto - b.visto).slice(0, 40), feitas = {};
    const comecou = Date.now(); let deu = 0;
    conferindo = { feitos: 0, total: fila.length }; desenharSalvos();
    const umaBusca = (loja, url) => (feitas[url] = feitas[url] || lerBusca(loja, url));
    const conferir = async (s) => {
      const loja = L.LOJAS.find((l) => l.id === s.loja);
      if (!loja || s.visto >= comecou) return;
      const achou = () => s.visto >= comecou;
      let leu = false;
      const tentar = async (f) => { if (achou()) return; try { const r = await f(); leu = leu || r.leu; atualizarSalvos(r.achados); } catch (e) { /* tenta o próximo jeito */ } };
      const pagina = s.loja === 'buscape' && String(s.chave).split('|')[0];
      if (pagina && !/\/lead\b/.test(pagina)) await tentar(async () => { const achados = L.lerOfertasBuscape(await pegar(pagina), { titulo: s.titulo, url: pagina, imagem: s.imagem }); return { achados, leu: !!achados.length }; });
      const asin = s.loja === 'amazon' && (s.url.match(/\/dp\/([A-Z0-9]{10})/) || [])[1];
      if (asin) await tentar(() => umaBusca(loja, loja.base + '/s?k=' + asin));
      // Busca antiga, código do modelo (ex.: CRM44MB), nome inteiro e começo do nome: tem loja que não acha nome comprido.
      const modelo = (s.titulo.match(/\b(?=[\w-]*\d)(?=[\w-]*[a-z][\w-]*[a-z])[\w-]{5,}\b/gi) || []).filter((m) => !/^\d+(litros|btus|polegadas|watts|volts|\w{1,3})$/i.test(m)).pop();
      for (const q of [s.busca, modelo, s.titulo, s.titulo.split(/\s+/).slice(1, 6).join(' ')]) { const url = q && loja.busca(q, q !== s.busca); if (url) await tentar(() => umaBusca(loja, url)); }
      if (leu) deu++;
      if (!achou()) s.falta = leu ? 'sumiu' : 'falha';
    };
    await Promise.all([0, 1, 2].map(async () => { while (fila.length) { await conferir(fila.shift()); conferindo.feitos++; desenharSalvos(); } }));
    conferindo = null;
    if (deu) gravar('conferido', Date.now()); // sem internet não conta: tenta de novo quando voltar
    gravar('salvos', salvos); desenharSalvos();
    const n = salvos.filter((s) => s.novo).length;
    if (pediu) aviso(!deu ? 'Não consegui conferir. Veja a internet.' : n ? `${n} ${n === 1 ? 'baixou' : 'baixaram'} de preço` : 'Conferido: nenhum baixou de preço');
  }

  function desenharSalvos() {
    $('#qtSalvos').textContent = salvos.length || '';
    const c = conferindo, ordem = salvos.map((p, i) => [p, i]).sort((a, b) => chegou(b[0]) - chegou(a[0]) || !!b[0].novo - !!a[0].novo);
    $('#salvos').innerHTML = '<h2>Salvos</h2>' + (salvos.length
      ? `<div class="conferir"><p class="resumo">${c ? `Conferindo os preços: ${c.feitos} de ${c.total}` : 'O app confere os preços sozinho quando você abre.'}</p><button data-conferir="1" ${c ? 'disabled' : ''}>Conferir agora</button></div>` + ordem.map(([p, i]) => cartao(p, i, { deitado: true })).join('')
      : '<p class="vazio">Toque no coração de uma oferta para guardar aqui. O app confere o preço e mostra quando baixar.</p>');
    if (!busca) desenharInicio();
  }

  // Folha de um salvo: histórico do preço e "quanto quero pagar".
  let vendo = '';
  function abrirAcompanhar(chave) {
    const s = salvos.find((x) => id(x) === chave);
    if (!s) return;
    vendo = chave;
    const h = s.hist || [{ d: dia(s.visto), p: s.preco }], ps = h.map((x) => x.p), menor = Math.min(...ps), maior = Math.max(...ps);
    const frase = h.length < 2 ? 'O histórico começa agora. Cada dia em que você abrir o app vira um ponto no gráfico.'
      : menor === maior ? 'O preço não mudou desde que o app acompanha.'
        : s.preco <= menor ? 'Este é o menor preço que o app já viu.' : `Está ${reais(s.preco - menor)} acima do menor preço que o app já viu.`;
    const mudancas = h.filter((x, i) => !i || x.p !== h[i - 1].p).reverse();
    $('#acompanha').innerHTML = `<p class="nome">${esc(s.titulo)}</p><p class="preco">${reais(s.preco)}</p><p class="loja">${esc(lojaDe(s.loja).nome)}, preço de ${quando(s.visto)}</p>
      <h3>Histórico do preço</h3><p class="resumo">${frase}</p>
      ${h.length > 1 ? grafico(h, s.alvo) : ''}
      ${mudancas.length > 1 ? `<details class="tabela"><summary>Ver as mudanças de preço</summary><table>${mudancas.map((x) => `<tr><td>${x.d.split('-').reverse().join('/')}</td><td>${reais(x.p)}</td></tr>`).join('')}</table></details>` : ''}
      <label class="campo">Quanto quero pagar (R$)<input id="alvo" inputmode="decimal" placeholder="Ex.: ${Math.floor(s.preco * 0.9)}" value="${s.alvo ? s.alvo.toLocaleString('pt-BR') : ''}"></label>
      <p class="resumo dica">Quando chegar nesse valor, o app avisa na tela inicial ao abrir.</p>
      <button class="ficha" data-recente="${esc(s.busca)}">Buscar de novo: ${esc(s.busca)}</button>`;
    $('#tirarAlvo').hidden = !s.alvo;
    if (!aberta($('#folhaSalvo'))) abrirJanela($('#folhaSalvo'));
    ligarGrafico(h);
  }
  function guardarAlvo(v) {
    const s = salvos.find((x) => id(x) === vendo);
    if (!s) return;
    if (v === null) return aviso('Escreva o valor que você quer pagar');
    if (v) s.alvo = v; else delete s.alvo;
    gravar('salvos', salvos); fechar(); desenharSalvos();
    aviso(!v ? 'Valor retirado' : chegou(s) ? 'Já está nesse preço ou menos' : `Combinado: aviso quando chegar a ${reais(v)}`);
  }

  // Linha em degraus: o preço vale até o dia em que o app viu outro.
  const G = { l: 340, a: 170, e: 8, d: 8, c: 22, b: 24 };
  const curto = (n) => 'R$ ' + n.toLocaleString('pt-BR', { maximumFractionDigits: n < 100 ? 2 : 0 });
  function pontos(h, alvo) {
    const t = h.map((x) => Date.parse(x.d)), ps = h.map((x) => x.p).concat(alvo || []), lo = Math.min(...ps), hi = Math.max(...ps), f = (hi - lo) || hi * 0.1 || 1;
    const x = (v) => G.e + (v - t[0]) / ((t[t.length - 1] - t[0]) || 1) * (G.l - G.e - G.d), y = (p) => G.a - G.b - 8 - (p - lo) / f * (G.a - G.b - G.c - 8);
    return { p: h.map((o, i) => [x(t[i]), y(o.p)]), y };
  }
  function grafico(h, alvo) {
    const { p, y } = pontos(h, alvo), ps = h.map((x) => x.p), hi = Math.max(...ps), lo = Math.min(...ps), fim = G.l - G.d;
    const linha = p.map(([a, b], i) => (i ? `H${a.toFixed(1)}V${b.toFixed(1)}` : `M${a.toFixed(1)} ${b.toFixed(1)}`)).join('');
    const guia = (v) => `<line class="guia" x1="${G.e}" x2="${fim}" y1="${y(v)}" y2="${y(v)}"/>`;
    return `<p id="leitura" class="leitura" aria-live="polite"></p><svg id="grafico" class="grafico" viewBox="0 0 ${G.l} ${G.a}" role="img" aria-label="Preço de ${curta(h[0].d)} a ${curta(h[h.length - 1].d)}: menor ${reais(lo)}, maior ${reais(hi)}">
      ${guia(hi)}${lo === hi ? '' : guia(lo)}${alvo ? `<line class="meta" x1="${G.e}" x2="${fim}" y1="${y(alvo)}" y2="${y(alvo)}"/>` : ''}
      <path d="${linha}"/><line id="mira" class="mira" y1="${G.c - 8}" y2="${G.a - G.b}"/><circle id="bola" r="5"/>
      <text x="${G.e}" y="${G.a - 6}">${curta(h[0].d)}</text><text x="${fim}" y="${G.a - 6}" text-anchor="end">${curta(h[h.length - 1].d)}</text></svg>
      <p class="legenda"><span>Menor: <b>${curto(lo)}</b></span><span>Maior: <b>${curto(hi)}</b></span>${alvo ? `<span class="tracejo">Meu preço: <b>${curto(alvo)}</b></span>` : ''}</p>`;
  }
  function ligarGrafico(h) {
    const g = $('#grafico');
    if (!g) return;
    const s = salvos.find((x) => id(x) === vendo), { p } = pontos(h, s && s.alvo);
    const marcar = (i) => {
      $('#mira').setAttribute('x1', p[i][0]); $('#mira').setAttribute('x2', p[i][0]);
      $('#bola').setAttribute('cx', p[i][0]); $('#bola').setAttribute('cy', p[i][1]);
      $('#leitura').textContent = `${curta(h[i].d)}: ${reais(h[i].p)}`;
    };
    const mover = (e) => {
      const r = g.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * G.l;
      marcar(p.reduce((m, o, i) => (Math.abs(o[0] - x) < Math.abs(p[m][0] - x) ? i : m), 0));
    };
    g.addEventListener('pointerdown', mover); g.addEventListener('pointermove', mover);
    marcar(h.length - 1);
  }

  // ---- Lista de compras: vários produtos, o total e onde compensa comprar (contas em lista.js) ----
  const C = window.Lista;
  const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  let listas = ler('listas', []), listaAtual = ler('listaAtual', ''), onde = false, vistas = [], folha = null;
  const minha = () => listas.find((l) => l.id === listaAtual) || listas[0];
  const acharItem = (n) => listas.flatMap((l) => l.itens).find((i) => i.id === n);
  const inteiro = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  function marcarQtLista() { const l = minha(); $('#qtLista').textContent = (l && l.itens.length) || ''; }
  function guardarListas() { gravar('listas', listas); gravar('listaAtual', (minha() || {}).id || ''); marcarQtLista(); }
  const ver = (o) => vistas.push(o) - 1; // o número vai no botão "Ver na loja"
  const foto = (o) => `<i class="mini">${o && o.imagem ? `<img src="${esc(o.imagem)}" alt="" loading="lazy">` : ic('list-checks')}</i>`;
  const pixDe = (o) => (o.pix ? '<span class="pgto">no Pix</span>' : '');

  // Procura um item em todas as lojas ligadas. Dois itens por vez, para não pesar na internet.
  const buscandoItem = new Set(), fazendo = new Set(); // na fila; sendo procurados agora
  let trabalhando = 0;
  async function procurarItem(n) {
    const q = acharItem(n).q, lojas = L.LOJAS.filter((l) => ligadas.includes(l.id) && l.busca(q));
    let leu = 0, erro = '';
    const achados = (await Promise.all(lojas.map(async (loja) => {
      try {
        const r = await lerTudo(loja, q); if (r.leu) leu++;
        if (loja.id !== 'buscape') return r.achados;
        const varias = L.comparar(r.achados, q).lista.filter((p) => p.qtLojas > 1).slice(0, 5);
        const abertas = await Promise.all(varias.map((p) => pegar(p.url).then((h) => L.lerOfertasBuscape(h, p)).catch(() => [])));
        return r.achados.concat(...abertas).filter((p) => !varias.some((v, i) => abertas[i].length && id(p) === id(v)));
      } catch (e) { erro = e.message; return []; }
    }))).flat();
    const i = acharItem(n);
    if (!i || i.q !== q) return; // apagou ou mudou enquanto procurava
    i.falha = !leu ? erro || 'rede' : '';
    if (leu) {
      const r = L.comparar(achados, q);
      // Veio vazio com várias lojas sem responder: melhor ficar com o preço que já tinha.
      if (!r.lista.length && lojas.length - leu > 2 && i.ofertas.length) i.falha = 'rede';
      else { i.ofertas = C.guardar(r.lista.map((p) => ({ ...p, quem: L.vendedorDe(p) }))); i.parecidos = r.parecidos; i.visto = Date.now(); }
      if (i.modelo) {
        const m = i.ofertas.find((o) => o.url === i.modelo.url) || i.ofertas.find((o) => C.mesmoProduto(i.modelo, o));
        i.sumiu = !m; if (m && m.quem === i.modelo.quem) i.modelo = { ...m };
      }
      atualizarSalvos(achados);
    }
    guardarListas();
  }
  // Só o que ainda não tem preço de hoje; "tudo" procura de novo.
  async function procurarItens(tudo) {
    const l = minha();
    if (!l) return;
    for (const i of l.itens) if (tudo || !i.visto || dia(i.visto) !== dia()) if (!buscandoItem.has(i.id)) buscandoItem.add(i.id);
    desenharCompras(); andarFila();
  }
  function andarFila() {
    while (trabalhando < 2) {
      const n = [...buscandoItem].find((x) => !fazendo.has(x));
      if (!n) break;
      fazendo.add(n); trabalhando++;
      (acharItem(n) ? procurarItem(n) : Promise.resolve()).catch(() => { const i = acharItem(n); if (i) i.falha = 'rede'; }).then(() => {
        trabalhando--; fazendo.delete(n); buscandoItem.delete(n); desenharCompras(); andarFila();
      });
    }
  }

  function linhaItem(i) {
    const o = C.melhor(i), n = C.porLoja(i).size, busca = buscandoItem.has(i.id);
    const texto = busca && !o ? 'Procurando nas lojas…'
      : !o && i.parecidos && i.ofertas.length ? '<span class="nota">Não achei igual. Toque para escolher um parecido.</span>'
        : !o && i.falha ? `<span class="nota">${i.falha === 'so-no-app' ? 'A busca só funciona no app do celular.' : 'Não consegui ler as lojas. Veja a internet.'}</span>`
          : !o ? '<span class="nota">Não achei. Toque para mudar o nome.</span>'
            : `${esc(o.quem)}${i.modelo ? ', modelo escolhido' : n > 1 ? `, menor de ${n} lojas` : ''}${busca ? '. Atualizando…' : i.sumiu ? '<span class="nota">Não apareceu hoje. O preço pode ter mudado.</span>' : dia(i.visto) !== dia() ? `. Preço de ${quando(i.visto)}` : ''}`;
    return `<div class="arrasta ${solta === i.id ? 'solta' : ''}"><button class="lixo" data-lixo="${i.id}" ${solta === i.id ? '' : 'tabindex="-1" aria-hidden="true"'} aria-label="Excluir ${esc(i.q)}"><span>Solte para excluir</span>${LIXEIRA}</button><button class="compra" data-item="${i.id}">${foto(o)}<span><b>${esc(inteiro(i.q))}</b>${texto}</span>${o ? `<strong>${reais(o.preco)}${pixDe(o)}</strong>` : ''}</button></div>`;
  }
  const nProdutos = (n) => `${n} ${n === 1 ? 'produto' : 'produtos'}`;
  // Arrastar o produto para a esquerda mostra a lixeira; arrastar até depois da metade já exclui.
  let solta = '', gesto = null, redesenhar = false, pulaToque = false;
  const LIXO = 92;
  // Ícone da Lucide com a tampa separada, para ela abrir na hora de excluir.
  const LIXEIRA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7M10 11.500v6M14 11.500v6"/><path class="tampinha" d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
  function soltarLinha(n) {
    solta = n;
    document.querySelectorAll('.arrasta').forEach((e) => {
      const b = e.firstElementChild, sim = b.dataset.lixo === n;
      e.classList.toggle('solta', sim); e.classList.remove('vai');
      if (sim) { b.removeAttribute('tabindex'); b.removeAttribute('aria-hidden'); } else { b.tabIndex = -1; b.setAttribute('aria-hidden', 'true'); }
    });
  }
  function tirarItem(n) {
    const l = listas.find((x) => x.itens.some((i) => i.id === n));
    if (!l) return;
    const pos = l.itens.findIndex((i) => i.id === n), [i] = l.itens.splice(pos, 1);
    document.querySelectorAll('.some').forEach((e) => e.classList.remove('some'));
    buscandoItem.delete(n); solta = ''; guardarListas(); desenharCompras();
    aviso(`${inteiro(i.q)} saiu da lista`, () => { if (listas.includes(l)) { l.itens.splice(pos, 0, i); guardarListas(); desenharCompras(); procurarItens(); } });
  }
  function excluirLinha(e, n) {
    e.style.height = e.offsetHeight + 'px'; void e.offsetWidth; e.classList.add('some'); e.style.height = '0';
    setTimeout(() => tirarItem(n), 240);
  }
  document.addEventListener('pointerdown', () => { pulaToque = false; }, true);
  $('#compras').addEventListener('pointerdown', (ev) => {
    const c = ev.target.closest('.compra');
    if (!c || !ev.isPrimary || ev.button || c.parentNode.classList.contains('some')) return;
    gesto = { c, e: c.parentNode, n: c.dataset.item, x: ev.clientX, y: ev.clientY, de: solta === c.dataset.item ? -LIXO : 0, dx: 0, vale: false };
  });
  $('#compras').addEventListener('pointermove', (ev) => {
    const g = gesto;
    if (!g || !ev.isPrimary) return;
    const dx = ev.clientX - g.x, dy = ev.clientY - g.y;
    if (!g.vale) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { gesto = null; return; } // está rolando a tela
      if (Math.abs(dx) < 8) return;
      g.vale = true; g.x = ev.clientX; if (solta && solta !== g.n) soltarLinha('');
      g.e.classList.add('mexendo'); try { g.c.setPointerCapture(ev.pointerId); } catch (e) { /* segue sem prender o dedo */ }
      return;
    }
    g.dx = Math.min(0, g.de + dx);
    g.c.style.transform = `translateX(${g.dx}px)`; g.e.style.setProperty('--puxa', -g.dx + 'px'); g.e.style.setProperty('--quanto', Math.min(1, -g.dx / LIXO)); g.e.classList.toggle('vai', -g.dx > g.e.offsetWidth * 0.55);
  });
  const largar = (ev) => {
    const g = gesto; gesto = null;
    if (g && g.vale) {
      pulaToque = ev.type === 'pointerup';
      g.e.classList.remove('mexendo'); void g.c.offsetWidth; g.c.style.transform = ''; g.e.style.removeProperty('--puxa'); g.e.style.removeProperty('--quanto');
      if (ev.type === 'pointerup' && g.e.classList.contains('vai')) { redesenhar = false; return excluirLinha(g.e, g.n); }
      soltarLinha(ev.type === 'pointerup' && g.dx < -LIXO / 2 ? g.n : '');
    }
    if (redesenhar) { redesenhar = false; desenharCompras(); }
  };
  $('#compras').addEventListener('pointerup', largar); $('#compras').addEventListener('pointercancel', largar);
  // Soltar o dedo depois de arrastar não conta como toque; tocar fora fecha a lixeira.
  document.addEventListener('click', (ev) => {
    if (pulaToque) { pulaToque = false; ev.stopPropagation(); ev.preventDefault(); return; }
    if (solta && !ev.target.closest('.lixo')) { const naLinha = ev.target.closest('.compra'); soltarLinha(''); if (naLinha) { ev.stopPropagation(); ev.preventDefault(); } }
  }, true);

  function desenharCompras() {
    if ($('#compras').hidden) return;
    if ((gesto && gesto.vale) || $('#compras .some')) { redesenhar = true; if (!gesto) setTimeout(() => { if (redesenhar) { redesenhar = false; desenharCompras(); } }, 260); return; } // espera o dedo soltar
    $('#titulo').textContent = onde ? 'Onde comprar' : 'Lista de compras'; $('#voltarLista').hidden = !onde;
    const l = minha();
    if (!l) {
      $('#compras').innerHTML = `<h2>Vai comprar mais de uma coisa?</h2><p class="resumo">Coloque os produtos aqui. O app procura todos nas lojas, soma o menor preço de cada um e mostra se compensa comprar tudo numa loja só.</p><button class="botar" data-botar="1">${ic('plus')}Colocar produto</button>`;
      return;
    }
    if (onde) return desenharOnde(l);
    const r = C.contas(l.itens), falta = l.itens.filter((i) => buscandoItem.has(i.id)).length, n = r.cada.itens.length;
    $('#compras').innerHTML = `${listas.length > 1 ? `<div class="fichas">${listas.map((x) => `<button class="ficha" data-lista="${x.id}" aria-pressed="${x === l}">${esc(x.nome)}</button>`).join('')}</div>` : ''}
      <div class="conferir"><div><h2>${esc(l.nome)}</h2><p class="resumo">${falta ? `Procurando: ${falta === 1 ? 'falta 1 produto' : `faltam ${falta} produtos`}` : l.itens.length ? nProdutos(l.itens.length) : 'Lista vazia'}</p></div>${l.itens.length ? `<button data-refazer="1" ${falta ? 'disabled' : ''}>Atualizar preços</button>` : ''}</div>
      ${l.itens.length ? `<div class="bloco">${l.itens.map(linhaItem).join('')}</div>` : ''}
      <button class="botar" data-botar="1">${ic('plus')}Colocar produto</button>
      ${n ? `<div class="conta"><p class="resumo">${r.semPreco ? `Total de ${n} dos ${l.itens.length} produtos` : 'Total pelo menor preço'}</p><p class="grande">${reais(r.cada.total)}</p><p class="resumo">Sem o frete.</p>${n > 1 ? `<button class="ir forte" data-onde="sim" ${falta ? 'disabled' : ''}>${falta ? 'Procurando…' : 'Ver onde comprar'}</button>` : ''}</div>` : ''}
      <div class="links"><button data-nome="nova">Nova lista</button><button data-nome="mudar">Mudar nome</button><button data-apagar="1">Apagar lista</button></div>`;
  }

  let opcoes = [];
  function desenharOnde(l) {
    const r = C.contas(l.itens);
    if (r.cada.itens.length < 2) { onde = false; return desenharCompras(); }
    const uma = r.cada.lojas === 1 || (r.completas.length && r.economia <= 0); // a mais barata já é uma loja só
    opcoes = uma ? [] : [{ ...r.cada, nome: 'Cada um na melhor loja', cada: true }];
    opcoes.push(...r.completas.slice(0, 3), ...(r.completas.length ? [] : r.parciais.slice(0, 3)));
    const cartaoOp = (o, i) => `<div class="conta ${i ? '' : 'boaConta'}">${i ? '' : `<span class="selo">${r.completas.length && !uma && r.economia > 0 ? `Mais barato: economiza ${reais(r.economia)}` : 'Mais barato'}</span>`}
      <h2>${o.cada ? o.nome : `${o.falta.length ? `${o.itens.length} dos ${r.cada.itens.length}` : 'Tudo'} na loja ${esc(o.nome)}`}</h2><p class="grande">${reais(o.total)}</p>
      <p class="resumo">${o.cada ? `${o.lojas} lojas, uma compra em cada` : o.falta.length ? `Não achei lá: ${o.falta.map((x) => esc(x.q)).join(', ')}` : 'Uma compra só'}</p>
      ${o.cada ? `<dl>${o.itens.map((x) => `<div><dt>${esc(inteiro(x.item.q))}</dt><dd>${esc(x.oferta.quem)}</dd></div>`).join('')}</dl>` : ''}
      <button class="ir ${i ? '' : 'forte'}" data-op="${i}">${o.cada ? 'Abrir as ofertas' : o.itens.length === 2 ? 'Ver os 2 produtos' : `Ver os ${o.itens.length} produtos`}</button></div>`;
    $('#compras').innerHTML = `<h2>${esc(l.nome)}</h2>${r.semPreco ? `<p class="nota">${r.semPreco === 1 ? '1 produto ficou' : `${r.semPreco} produtos ficaram`} de fora da conta, sem preço.</p>` : ''}${opcoes.map(cartaoOp).join('')}
      ${r.completas.length ? '' : '<p class="resumo">Nenhuma loja tem a lista inteira.</p>'}
      <p class="resumo">O frete não está na conta: comprando em várias lojas, você pode pagar um frete em cada. ${l.itens.some((i) => !i.modelo) ? 'O modelo pode mudar de uma loja para outra. Para comparar o mesmo produto, toque nele na lista e escolha o modelo.' : ''}</p>`;
  }
  function mostrarOnde(sim) { onde = sim; desenharCompras(); scrollTo(0, 0); }

  // Folha usada para colocar produto, escolher o modelo, dar nome à lista e abrir as ofertas.
  function abrirFolha(f, titulo, corpo, pe) {
    folha = f; $('#flTitulo').textContent = titulo; $('#flCorpo').innerHTML = corpo; $('#flPe').innerHTML = pe; $('#flPe').hidden = !pe;
    $('#flPe').classList.toggle('um', $('#flPe').children.length === 1);
    if (!aberta($('#folhaLista'))) abrirJanela($('#folhaLista'));
    const c = $('#flTexto'); if (c && f.foco) c.focus();
  }
  function folhaTexto(f, titulo, rotulo, exemplo, valor, botao) {
    abrirFolha({ ...f, foco: true }, titulo, `<label class="campo">${rotulo}<input id="flTexto" enterkeyhint="done" autocomplete="off" maxlength="80" placeholder="${esc(exemplo)}" value="${esc(valor)}"></label><div id="flSug" class="fichas"></div>`, `<button class="botao forte" data-pronto="1">${botao}</button>`);
  }
  $('#flCorpo').addEventListener('input', () => {
    if (!folha || !['botar', 'renomear'].includes(folha.tipo)) return;
    $('#flSug').innerHTML = L.sugerir($('#flTexto').value, []).slice(0, 6).map((s) => `<button class="ficha" data-sug="${esc(s)}">${esc(s)}</button>`).join('');
  });
  $('#flCorpo').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'flTexto') { e.preventDefault(); pronto(e.target.value); } });
  function criarLista(nome) { const l = { id: novoId(), nome, itens: [] }; listas.push(l); listaAtual = l.id; return l; }
  function pronto(v) {
    v = v.trim().replace(/\s+/g, ' ');
    if (!v) return aviso(folha.tipo === 'botar' || folha.tipo === 'renomear' ? 'Escreva o produto' : 'Escreva o nome da lista');
    if (folha.tipo === 'botar') {
      const l = minha() || criarLista('Minha lista');
      if (l.itens.some((i) => i.q.toLowerCase() === v.toLowerCase())) return aviso('Esse já está na lista');
      if (l.itens.length >= 30) return aviso('Cabem 30 produtos em cada lista');
      l.itens.push({ id: novoId(), q: v, ofertas: [] });
    } else if (folha.tipo === 'renomear') {
      const i = acharItem(folha.item);
      if (i && i.q !== v) { buscandoItem.delete(i.id); Object.assign(i, { id: novoId(), q: v, ofertas: [], modelo: null, visto: 0, falha: '', parecidos: false, sumiu: false }); }
    } else if (folha.tipo === 'nova') criarLista(v);
    else minha().nome = v;
    guardarListas(); fechar(); desenharCompras(); procurarItens();
  }
  function abrirItem(n) {
    const i = acharItem(n);
    if (!i) return;
    vistas = [];
    const o = C.melhor(i), barato = C.melhor({ ...i, modelo: null });
    // Os iguais (mesmo nome, mesma loja) aparecem uma vez só.
    const ja = new Set(), l = (i.ofertas || []).filter((x) => { const k = x.quem + x.titulo; return !ja.has(k) && ja.add(k); }).slice(0, 40);
    abrirFolha({ tipo: 'item', item: n, l }, inteiro(i.q), `
      ${l.length ? `${barato ? `<h3>O que conta no total</h3><button class="escolha" data-modelo="-1" aria-pressed="${!i.modelo}"><span><b>O mais barato, qualquer modelo</b>Muda sozinho quando o preço mudar</span><strong>${reais(barato.preco)}</strong></button>` : ''}
      <h3>${barato ? 'Ou escolha um modelo' : 'Não achei igual. Escolha um parecido'}</h3>${l.map((x, k) => `<button class="escolha" data-modelo="${k}" aria-pressed="${!!i.modelo && i.modelo.url === x.url}">${foto(x)}<span><b>${esc(x.titulo)}</b>${esc(x.quem)}${x.suspeito ? '. <span class="nota">Preço muito baixo, confira o vendedor</span>' : ''}</span><strong>${reais(x.preco)}</strong></button>`).join('')}`
      : `<p class="vazio">${buscandoItem.has(n) ? 'Ainda procurando nas lojas…' : 'Não achei ofertas. Tente um nome mais simples, como "geladeira 400 litros".'}</p>`}
      <div class="links"><button data-trocar="1">Mudar o nome</button><button data-tirar="1">Tirar da lista</button></div>`,
    o ? `<button class="botao forte" data-ver="${ver(o)}">Ver na loja: ${esc(o.quem)}</button>` : '');
  }
  function abrirOpcao(k) {
    const o = opcoes[k];
    vistas = [];
    abrirFolha({ tipo: 'opcao' }, o.cada ? 'As ofertas' : o.nome, o.itens.map((x) => `<button class="escolha" data-ver="${ver(x.oferta)}">${foto(x.oferta)}<span><b>${esc(x.oferta.titulo)}</b>${esc(x.oferta.quem)}${x.oferta.pix ? ', no Pix' : ''}</span><strong>${reais(x.oferta.preco)}</strong>${ic('chevron-right')}</button>`).join('') + '<p class="resumo">Toque em cada um para abrir na loja.</p>', '');
  }
  // Toques da lista de compras. Devolve true quando o toque era daqui.
  function cliqueCompras(d, b) {
    const l = minha(), i = folha && folha.item && acharItem(folha.item);
    if (d.desfazer) { $('#aviso').hidden = true; if (desfazer) desfazer(); desfazer = null; }
    else if (d.lixo) excluirLinha(b.parentNode, d.lixo);
    else if (d.botar) folhaTexto({ tipo: 'botar' }, 'Colocar produto', 'O que você quer comprar?', 'Ex.: geladeira frost free', '', 'Colocar na lista');
    else if (d.item) abrirItem(d.item);
    else if (d.lista) { listaAtual = d.lista; guardarListas(); desenharCompras(); procurarItens(); }
    else if (d.refazer) procurarItens(true);
    else if (d.onde) mostrarOnde(d.onde === 'sim');
    else if (d.op) abrirOpcao(+d.op);
    else if (d.ver) window.open(vistas[d.ver].url, '_blank');
    else if (d.pronto) pronto($('#flTexto').value);
    else if (d.sug) pronto(d.sug);
    else if (d.nome === 'nova') folhaTexto({ tipo: 'nova' }, 'Nova lista', 'Nome da lista', 'Ex.: Casa nova', '', 'Criar lista');
    else if (d.nome) folhaTexto({ tipo: 'nome' }, 'Mudar nome', 'Nome da lista', '', l.nome, 'Guardar');
    else if (d.trocar) folhaTexto({ tipo: 'renomear', item: folha.item }, 'Mudar o nome', 'O que você quer comprar?', '', i.q, 'Procurar');
    else if (d.modelo) { i.modelo = d.modelo === '-1' ? null : { ...folha.l[d.modelo] }; i.sumiu = false; guardarListas(); fechar(); desenharCompras(); aviso(i.modelo ? 'Modelo escolhido' : 'Vale o mais barato'); }
    else if (d.tirar) { fechar(); tirarItem(folha.item); }
    else if (d.apagar) {
      const f = $('#fundo');
      f.innerHTML = `<div class="caixa"><h2>Apagar a lista “${esc(l.nome)}”?</h2><p>${l.itens.length ? `${nProdutos(l.itens.length)} ${l.itens.length === 1 ? 'sai' : 'saem'} junto. Não dá para desfazer.` : 'Ela está vazia.'}</p><div class="acoes"><button class="ir" data-apagarsim="1">Apagar</button><button data-apagarnao="1">Não apagar</button></div></div>`;
      f.hidden = false;
    } else if (d.apagarnao) $('#fundo').hidden = true;
    else if (d.apagarsim) { $('#fundo').hidden = true; l.itens.forEach((x) => buscandoItem.delete(x.id)); listas = listas.filter((x) => x !== l); listaAtual = (listas[0] || {}).id || ''; guardarListas(); desenharCompras(); procurarItens(); }
    else return false;
    return true;
  }

  // ---- Tela Promoções: escolhe a seção e vê o que as lojas dizem que baixou ----
  const LEVA = 3; // tipos de produto procurados por vez em "Tudo"; descendo a tela vêm os próximos
  let promo = { cat: null, item: '', n: LEVA, ordem: 'taxa' }, promoVista = [], promoFila = [], promoAndando = 0, promoTempo = 0;
  const achadas = new Map(Object.entries(ler('promos', {}))); // item → { visto, l, faltam }
  const itensPromo = () => (promo.item ? [promo.item] : window.SECOES[promo.cat][2].slice(0, promo.n));
  // Virou o dia, procura de novo: a promoção de ontem pode ter acabado.
  const promoValida = (a) => a && a.leu && !a.faltam && Date.now() - a.visto < 3 * 3600e3 && new Date(a.visto).toDateString() === new Date().toDateString();
  function guardarPromos() {
    const l = [...achadas].filter(([, a]) => promoValida(a)).sort((a, b) => b[1].visto - a[1].visto).slice(0, 40);
    try { gravar('promos', Object.fromEntries(l)); } catch (e) { /* sem espaço: procura de novo na próxima vez */ }
  }
  function procurarPromos(tudo) {
    // Trocou de seção: o que ainda não começou da anterior sai da fila.
    promoFila = promoFila.filter((t) => itensPromo().includes(t.q));
    [...achadas].forEach(([q, a]) => { if (a.faltam && !a.andando && !itensPromo().includes(q)) achadas.delete(q); });
    for (const q of itensPromo()) {
      const a = achadas.get(q);
      if (a && (a.faltam || (!tudo && promoValida(a)))) continue;
      const lojas = L.LOJAS.filter((l) => ligadas.includes(l.id) && l.busca(q)), novo = { visto: Date.now(), l: [], tudo: [], faltam: lojas.length, andando: 0, leu: 0, falhas: [] };
      // Atualizando: a lista de agora continua na tela até as lojas responderem, e aí é trocada de uma vez.
      if (tudo && a && a.leu) { novo.l = a.l; novo.velha = a; }
      achadas.set(q, novo);
      lojas.forEach((loja) => promoFila.push({ q, loja, a: novo }));
    }
    andarPromos();
  }
  function andarPromos() {
    while (promoAndando < 8 && promoFila.length) {
      const { q, loja, a } = promoFila.shift(); promoAndando++; a.andando++;
      lerBusca(loja, loja.busca(q)).then((r) => { a.tudo.push(...r.achados.map((p) => ({ ...p, loja: loja.id }))); if (r.leu) a.leu++; else a.falhas.push(loja.id); }, () => { a.falhas.push(loja.id); }).then(() => {
        promoAndando--; a.andando--; a.faltam--;
        if (!a.velha || !a.faltam) juntarPromo(a, q);
        if (!a.faltam) { delete a.tudo; if (a.leu) guardarPromos(); }
        andarPromos(); clearTimeout(promoTempo); promoTempo = setTimeout(desenharPromos, 150);
      });
    }
  }
  function juntarPromo(a, q) {
    const v = a.velha, r = L.comparar(a.tudo, q);
    if (v && !a.leu) { a.leu = v.leu; a.visto = v.visto; a.caiu = true; delete a.velha; return; } // sem internet: fica a lista que já estava
    // Só o que é mesmo do tipo pedido; "parecidos" ficam de fora.
    a.l = r.parecidos ? [] : window.Lista.promocoes(r.lista.map((p) => ({ ...p, quem: L.vendedorDe(p) })), paga).slice(0, 40).map((p) => ({ ...p, q }));
    if (!v) return;
    // Loja que não respondeu agora: a promoção dela não "sumiu", continua a de antes.
    const antes = new Set(v.l.map(id));
    a.l = a.l.map((p) => ({ ...p, nova: !antes.has(id(p)) })).concat(v.l.filter((p) => a.falhas.includes(p.loja)).map((p) => ({ ...p, nova: false })));
    const agora = new Set(a.l.map(id));
    a.novas = a.l.filter((p) => p.nova).length; a.sairam = v.l.filter((p) => !agora.has(id(p))).length;
    delete a.velha;
  }
  function desenharPromos() {
    if ($('#promos').hidden) return;
    const s = promo.cat === null ? null : window.SECOES[promo.cat];
    $('#titulo').textContent = s ? s[1] : 'Promoções';
    if (!s) {
      $('#promos').innerHTML = `<h2>O que você procura?</h2><div class="secoes tres">${window.SECOES.map((x, i) => `<button data-promo="${i}"><i>${ic(x[0])}</i><span>${esc(x[1]).replace('Eletrodo', 'Eletro&shy;do')}</span></button>`).join('')}</div>`;
      return;
    }
    const itens = itensPromo(), as = itens.map((q) => achadas.get(q)).filter(Boolean), faltam = as.reduce((n, a) => n + a.faltam, 0), vistos = new Set();
    const resto = promo.item ? 0 : s[2].length - itens.length, falhou = !faltam && as.every((a) => !a.leu && !a.l.length);
    // Cada grupo de tipos fica no seu lugar: o que chega depois entra embaixo e não empurra o que a pessoa está vendo.
    promoVista = [];
    const grupos = [];
    for (let k = 0; k < itens.length; k += LEVA) {
      const qs = itens.slice(k, k + LEVA), l = qs.flatMap((q) => (achadas.get(q) || { l: [] }).l).filter((p) => !vistos.has(id(p)) && vistos.add(id(p)))
        .sort((a, b) => (promo.ordem === 'taxa' ? b.taxa - a.taxa || paga(a) - paga(b) : paga(a) - paga(b)));
      const espera = qs.some((q) => (achadas.get(q) || {}).faltam), base = promoVista.length;
      promoVista.push(...l);
      grupos.push(`${promo.item ? '' : `<h3>${esc(inteiro(new Intl.ListFormat('pt-BR').format(qs)))}</h3>`}${l.length ? `<div class="grade">${l.map((p, n) => cartao(p, base + n, { promo: true })).join('')}</div>`
        : espera ? `<div class="grade">${'<div class="vulto"></div>'.repeat(2)}</div>` : falhou ? '' : '<p class="resumo">Nenhuma loja baixou o preço destes agora.</p>'}`);
    }
    const n = promoVista.length, fichas = $('#promos .correr'), rolou = fichas ? fichas.scrollLeft : 0;
    if (!$('#promoLista')) $('#promos').innerHTML = '<div id="promoTopo"></div><div id="promoLista"></div><div id="promoFim"></div>';
    $('#promoTopo').innerHTML = `<div class="correr"><button class="ficha" data-tipo="" aria-pressed="${!promo.item}">Tudo</button>${s[2].map((q) => `<button class="ficha" data-tipo="${esc(q)}" aria-pressed="${q === promo.item}">${esc(inteiro(q))}</button>`).join('')}</div>
      <div class="titulo"><h2 role="status">${n ? `${n} ${n === 1 ? 'promoção' : 'promoções'}${resto ? ' até aqui' : ''}` : faltam ? 'Procurando…' : 'Nenhuma promoção'}</h2><button data-ordenar="1">${promo.ordem === 'taxa' ? 'Maior desconto' : 'Menor preço'}${ic('chevron-down')}</button></div>
      <p class="resumo">O preço de antes é o que cada loja informa. O frete não está incluído.</p>`;
    $('#promos .correr').scrollLeft = rolou;
    const caixa = $('#promoLista');
    while (caixa.children.length > grupos.length) caixa.lastChild.remove();
    grupos.forEach((h, k) => {
      const d = caixa.children[k] || caixa.appendChild(document.createElement('div'));
      if (d.feito !== h) { d.innerHTML = h; d.feito = h; }
    });
    $('#promoFim').innerHTML = faltam ? `<p class="resumo">Procurando nas lojas… faltam ${faltam} respostas.</p>`
      : falhou ? `<p class="vazio">${NATIVO || window.OFERTAS_PEGAR ? 'Não consegui falar com as lojas. Confira a internet.' : 'As promoções só funcionam no app instalado no celular.'}</p><div class="fichas mais"><button class="ficha" data-denovopromo="1">Procurar de novo</button></div>`
        : resto ? '' : `<div class="fichas mais"><button class="ficha" data-denovopromo="1">Procurar de novo</button></div>`;
    if (!faltam && !falhou && resto) seguirPromos();
  }
  // Chegou perto do fim da lista: procura os próximos tipos da seção, até passar por todos.
  function seguirPromos() {
    if ($('#promos').hidden || promo.cat === null || promo.item || promo.n >= window.SECOES[promo.cat][2].length) return;
    if (itensPromo().some((q) => (achadas.get(q) || {}).faltam)) return;
    if (innerHeight + scrollY > document.documentElement.scrollHeight - 1400) escolherPromo({ n: promo.n + LEVA });
  }
  addEventListener('scroll', seguirPromos, { passive: true });
  // Deixou o app aberto na tela de promoções e voltou mais tarde ou no outro dia.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || $('#promos').hidden || promo.cat === null) return;
    if (itensPromo().every((q) => { const a = achadas.get(q); return !a || a.faltam || promoValida(a); })) return;
    escolherPromo({ n: LEVA }); scrollTo(0, 0);
  });
  function escolherPromo(m) { if (atualizando && ('cat' in m || 'item' in m)) { atualizando = 0; soltarPuxar(); } promo = { ...promo, ...m }; if (promo.cat !== null) procurarPromos(); else promoFila.length = 0; desenharPromos(); }
  function voltarPromos() { if (promo.cat === null) return aba('buscar'); escolherPromo({ cat: null, item: '', n: LEVA }); [...achadas].forEach(([q, a]) => { if (a.faltam) achadas.delete(q); }); scrollTo(0, 0); }

  // ---- Tela Cupons e a folha de um cupom ----
  let vendoCupom = null;
  const hora = (t) => new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const bilhete = (titulo, linhas, cod) => `<div class="cupom"><div class="cima"><h3>${titulo}</h3>${linhas.filter(Boolean).map((x) => `<p>${x}</p>`).join('')}</div><div class="baixo"><span class="cod">${esc(cod)}</span><button class="copia" data-copiar="${esc(cod)}">${ic('copy')}Copiar</button></div></div>`;
  async function copiar(t) {
    try { await navigator.clipboard.writeText(t); } catch (e) {
      const a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('.tampa.aberta .rola') || document.body).append(a); a.select();
      const ok = document.execCommand('copy'); a.remove();
      if (!ok) { aviso(`Não deu para copiar. O código é ${t}`); return; }
    }
    aviso(`Código ${t} copiado`);
  }
  async function abrirCupom(p) {
    const loja = lojaDe(p.loja), t = testados.get(id(p));
    const conta = (c) => `<div class="soma"><p><span>Preço${p.pix ? ' no Pix' : ''}</span><span>${reais(p.preco)}</span></p><p><span>Desconto do cupom</span><span>− ${reais(p.preco - c.preco)}</span></p><p><span>Você paga${c.pix ? ' no Pix' : ''}</span><span>${reais(c.preco)}</span></p></div>`;
    if (!p.cupom.cod) { // Amazon: sem código
      vendoCupom = { ...p.cupom, url: p.url };
      return abrirFolha({}, `Cupom ${loja.nome}`, `<div class="cupom"><div class="cima"><h3>${esc(p.cupom.diz)} de desconto</h3><p>Este não tem código. Na página do produto, marque <b>Aplicar cupom</b>, perto do preço, antes de pôr no carrinho.</p></div></div><div class="soma"><p><span>Preço sem o cupom</span><span>${reais(p.preco)}</span></p><p><span>Você paga</span><span>${reais(p.cupom.preco)}</span></p></div><p class="resumo">É preciso entrar na sua conta da ${loja.nome}. O desconto aparece no fim da compra. O frete não está incluído.</p>`, `<button class="botao forte" data-usarcupom="1">Abrir na ${loja.nome}</button>`);
    }
    if (!t || Date.now() - t.visto > 30 * 60000) { // a tela ficou aberta: confere de novo antes de prometer o desconto
      aviso('Conferindo o cupom na loja…');
      let l; try { l = await testarCupons(loja, p, true); } catch (e) { return aviso('Não consegui conferir agora. Tente de novo.'); }
      const o = produtos.find((x) => id(x) === id(p)); if (o) { if (l.length) o.cupom = l[0]; else delete o.cupom; }
      desenhar();
      if (!l.length) return aviso('Este cupom não vale mais');
      p = { ...p, cupom: l[0] }; $('#aviso').hidden = true;
    }
    const c = vendoCupom = p.cupom; c.url = p.url;
    abrirFolha({}, `Cupom ${loja.nome}`, bilhete(`${c.taxa}% de desconto`, [c.primeira ? 'Só na primeira compra na loja' : '', `A loja confirmou neste produto às ${hora(testados.get(id(p)).visto)}`], c.cod)
      + `${conta(c)}
      <p class="resumo">Cole o código no carrinho da loja e confira o desconto antes de pagar. O frete não está incluído.</p>`, '<button class="botao forte" data-usarcupom="1">Copiar e abrir a loja</button>');
  }

  let juntando = null, faltaCupom = 0;
  function desenharCupons() {
    if ($('#cupons').hidden) return;
    const g = ler('cuponsHoje', {}), lojas = L.LOJAS.filter((l) => K.LOJAS[l.id]);
    const l = lojas.flatMap((x) => ((g[x.id] || {}).dia === dia() ? g[x.id].l.map((c) => ({ ...c, loja: x, visto: g[x.id].visto })) : []));
    $('#cupons').innerHTML = `<div class="titulo"><p class="resumo">${juntando ? `Testando nas lojas… faltam ${faltaCupom}` : l.length ? 'O app testou cada um na loja hoje.' : ''}</p>${juntando ? '' : '<button data-retestar="1">Testar de novo</button>'}</div>`
      + l.map((c) => bilhete(c.de === c.ate ? `${c.ate}% de desconto` : `De ${c.de}% a ${c.ate}% de desconto`, [`<b>${esc(c.loja.nome)}</b>${c.todos ? '' : ', em produtos selecionados'}`, c.primeira ? 'Só na primeira compra na loja' : '', `Funcionou às ${hora(c.visto)}`], c.cod).replace('</button></div></div>', `</button><button class="copia" data-abrir="${c.loja.id}">Abrir loja</button></div></div>`)).join('')
      + (!l.length && !juntando ? `<p class="vazio">${NATIVO || window.OFERTAS_POSTAR ? 'Nenhum cupom funcionou agora. Confira a internet ou tente mais tarde.' : 'Os cupons só funcionam no app instalado no celular.'}</p>` : '')
      + (l.length ? '<p class="resumo">Algumas lojas aceitam o código só para alguns produtos. Confira o desconto no carrinho antes de pagar.</p>' : '')
      + '<p class="resumo">Na Amazon o cupom é de cada produto. Ele aparece na busca, com o selo amarelo.</p>';
  }
  function juntarCupons(tudo) {
    if (juntando) return;
    const g = ler('cuponsHoje', {}), fila = L.LOJAS.filter((l) => K.LOJAS[l.id] && (tudo || (g[l.id] || {}).dia !== dia()));
    if (!fila.length) return;
    if (tudo) { testados.clear(); gravar('codigos', {}); }
    faltaCupom = fila.length;
    const uma = async () => {
      for (let loja = fila.shift(); loja; loja = fila.shift()) {
        try { await cuponsDaLoja(loja); } catch (e) { /* sem resposta: tenta de novo na próxima vez */ }
        faltaCupom--; desenharCupons();
      }
    };
    juntando = Promise.all([uma(), uma(), uma()]).then(() => { juntando = null; desenharCupons(); });
    desenharCupons();
  }
  async function cuponsDaLoja(loja) {
    const soma = new Map(); let n = 0;
    if ((await codigosDe(loja)).length) {
      const provas = (await Promise.all(K.LOJAS[loja.id].provas.map((q) => lerBusca(loja, loja.busca(q, true)).then((r) => r.achados.filter((p) => p.sku).slice(0, 3))))).flat();
      for (const p of provas) {
        const l = await testarCupons(loja, p, true); n++;
        l.forEach((c) => { const s = soma.get(c.cod) || { cod: c.cod, primeira: c.primeira, de: c.taxa, ate: c.taxa, vezes: 0 }; s.de = Math.min(s.de, c.taxa); s.ate = Math.max(s.ate, c.taxa); s.vezes++; soma.set(c.cod, s); });
      }
      if (!n) return;
    }
    gravar('cuponsHoje', { ...ler('cuponsHoje', {}), [loja.id]: { dia: dia(), visto: Date.now(), l: [...soma.values()].map(({ vezes, ...c }) => ({ ...c, todos: vezes === n })) } });
  }

  function marcarAba() { document.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === (!$('#salvos').hidden ? 'salvos' : !$('#compras').hidden ? 'compras' : !$('#secoes').hidden ? 'secoes' : 'buscar'))); }
  // ---- Puxar a tela para baixo: atualiza o que está aberto ----
  const PUXA = 64;
  let puxando = null, puxado = 0, atualizando = 0;
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  function mostrarPuxar(px, texto) {
    puxado = px;
    $('#puxar').hidden = false; $('#puxar span').textContent = texto;
    $('#puxar').style.top = $('.topo').offsetTop + $('.topo').offsetHeight + 'px';
    // Só o anel, sem fundo nem texto (pedido do Anderson): ele se fecha conforme puxa e depois gira. O texto é para o leitor de tela.
    const parte = Math.min(1, px / PUXA);
    $('#puxar').style.opacity = Math.min(1, px / 30);
    $('#puxar i').style.transform = `scale(${0.55 + 0.45 * parte})`;
    $('#puxar .arco').style.strokeDashoffset = 100 - 88 * parte;
    $('#puxar svg').style.transform = `rotate(${px * 3 - 90}deg)`;
    $('main').style.transform = `translateY(${px}px)`;
  }
  function soltarPuxar() {
    puxado = 0; $('main').classList.add('volta'); $('main').style.transform = ''; $('#puxar').style.opacity = 0; $('#puxar i').style.transform = 'scale(.4)';
    setTimeout(() => { if (!puxado) { $('main').classList.remove('volta'); $('#puxar').classList.remove('girando'); $('#puxar').hidden = true; } }, 260);
  }
  // Começa a atualização da tela aberta e devolve quando acabou (função que diz se já terminou) e o recado do fim.
  function atualizarTela() {
    if (!$('#promos').hidden && promo.cat !== null) {
      procurarPromos(true); desenharPromos();
      const as = itensPromo().map((q) => achadas.get(q)), soma = (k) => as.reduce((n, a) => n + (a[k] || 0), 0);
      return { pronto: () => as.every((a) => !a.faltam), fim: () => {
        desenharPromos();
        const n = soma('novas'), s = soma('sairam');
        if (as.every((a) => a.caiu || !a.leu)) return 'Não consegui atualizar. Veja a internet.';
        return n || s ? 'Atualizado: ' + [n && `${n} ${n === 1 ? 'nova' : 'novas'}`, s && `${s} ${s === 1 ? 'saiu' : 'saíram'}`].filter(Boolean).join(', ') : 'Atualizado: as promoções são as mesmas';
      } };
    }
    if (!$('#cupons').hidden) { juntarCupons(true); return { pronto: () => !juntando }; }
    if (!$('#compras').hidden) { procurarItens(true); return { pronto: () => !buscandoItem.size }; }
    if (!$('#buscar').hidden && busca) {
      vez++; const v = vez, ls = L.LOJAS.filter((l) => ligadas.includes(l.id));
      ls.forEach((l) => buscarNa(l, v)); desenhar();
      return { pronto: () => v !== vez || ls.every((l) => (estado[l.id] || {}).fase !== 'buscando') };
    }
    let foi = false;
    verificarAtualizacao(); Promise.resolve(conferirSalvos(true)).then(() => { foi = true; }, () => { foi = true; });
    return { pronto: () => foi };
  }
  async function puxouTudo() {
    const v = atualizando = Date.now();
    $('main').classList.add('volta'); $('#puxar').classList.add('girando'); mostrarPuxar(56, 'Atualizando…');
    const t = atualizarTela();
    await pausa(700);
    while (v === atualizando && !t.pronto()) await pausa(150);
    if (v !== atualizando) return; // trocou de tela no meio
    atualizando = 0; soltarPuxar();
    const recado = t.fim && t.fim(); if (recado) aviso(recado);
  }
  addEventListener('touchstart', (e) => {
    const livre = !atualizando && e.touches.length === 1 && scrollY <= 0 && !document.querySelector('.tampa:not([hidden])') && $('#fundo').hidden && $('#sugestoes').hidden && $('#secoes').hidden && !e.target.closest('.rodape');
    puxando = livre ? { x: e.touches[0].clientX, y: e.touches[0].clientY, vale: false } : null;
  }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!puxando) return;
    const dx = e.touches[0].clientX - puxando.x, dy = e.touches[0].clientY - puxando.y;
    if (!puxando.vale) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (dy <= Math.abs(dx) || scrollY > 0) { puxando = null; return; } // de lado é das fichas e da lixeira da lista
      puxando.vale = true; $('main').classList.remove('volta');
    }
    const px = Math.min(96, Math.max(0, dy * 0.5));
    mostrarPuxar(px, px >= PUXA ? 'Solte para atualizar' : 'Puxe para atualizar');
  }, { passive: true });
  const largou = (vale) => {
    const p = puxando; puxando = null;
    if (!p || !p.vale) return;
    if (vale && puxado >= PUXA) puxouTudo(); else soltarPuxar();
  };
  addEventListener('touchend', () => largou(true));
  addEventListener('touchcancel', () => largou(false));

  function aba(n) {
    if (atualizando) { atualizando = 0; soltarPuxar(); }
    fechar();
    $('#buscar').hidden = n !== 'buscar'; $('#salvos').hidden = n !== 'salvos'; $('#compras').hidden = n !== 'compras'; $('#cupons').hidden = n !== 'cupons'; $('#promos').hidden = n !== 'promos'; $('#secoes').hidden = n !== 'secoes'; marcarAba();
    document.body.classList.toggle('naLista', n === 'compras' || n === 'cupons' || n === 'promos' || n === 'secoes'); onde = false; $('#voltarLista').hidden = n !== 'cupons' && n !== 'promos';
    if (n === 'compras') { desenharCompras(); procurarItens(); } else $('#titulo').textContent = n === 'cupons' ? 'Cupons' : 'Ofertas';
    if (n === 'secoes') { secao = null; desenharSecoes(); }
    if (n === 'promos') { escolherPromo({ cat: null, item: '', n: LEVA }); }
    if (n === 'cupons') { desenharCupons(); juntarCupons(); }
    if (n === 'salvos') {
      desenharSalvos();
      // Já viu a novidade: o aviso da tela inicial some (o cartão continua dizendo quanto baixou).
      if (salvos.some((s) => s.novo || chegou(s))) { salvos.forEach((s) => { delete s.novo; }); gravar('salvos', salvos); desenharInicio(); }
    }
    scrollTo(0, 0);
  }
  function irInicio() { busca = ''; vez++; $('#q').value = ''; desenhar(); aba('buscar'); }

  // Painel das seções (3 pontos) e folha do Filtrar.
  let voltarPara = null;
  const aberta = (j) => !j.hidden && j.classList.contains('aberta');
  // Entra e sai deslizando (style.css). Ao fechar, só some da tela depois do movimento; se abrir de novo no meio, volta de onde está.
  function abrirJanela(j) {
    voltarPara = document.activeElement; clearTimeout(j.sumir); j.hidden = false; void j.offsetWidth;
    j.classList.add('aberta'); document.body.classList.add('preso'); j.querySelector('button').focus({ preventScroll: true });
  }
  function fechar() {
    const abertas = [...document.querySelectorAll('.tampa')].filter(aberta);
    abertas.forEach((j) => { j.classList.remove('aberta'); j.sumir = setTimeout(() => { j.hidden = true; }, 320); }); document.body.classList.remove('preso');
    if (abertas.length && voltarPara && voltarPara.isConnected) voltarPara.focus({ preventScroll: true });
    return abertas.length > 0;
  }
  // ---- Tela Seções: destaques grandes em cima e todas embaixo; tocou numa, mostra os tipos de produto dela ----
  let secao = null, secaoDe = 'secoes', secoesY = 0;
  function desenharSecoes() {
    const s = secao === null ? null : window.SECOES[secao];
    $('#titulo').textContent = s ? s[1] : 'Seções'; $('#voltarLista').hidden = !s;
    const seta = ic('chevron-right');
    $('#secoes').innerHTML = s ? `<button class="promoDaSecao" data-verpromo="${secao}"><i>${ic('badge-percent')}</i><span><b>Promoções</b>O que está com desconto nesta seção</span>${seta}</button>
        <h2>O que você procura?</h2><div class="linhas">${s[2].map((b) => `<button data-secao="${esc(b)}"><span>${esc(inteiro(b))}</span>${seta}</button>`).join('')}</div>`
      : `<h2>Destaques</h2><div class="grandes">${window.DESTAQUES.map(([nome, cor, vista, forma, exemplos, desenho]) => {
        const n = window.SECOES.findIndex((x) => x[1] === nome);
        return `<button data-versecao="${n}" class="${forma}" style="--c:${cor}"><b>${esc(nome)}</b>${exemplos ? `<small>${esc(exemplos)}</small>` : ''}<svg viewBox="${vista}" aria-hidden="true">${desenho}</svg></button>`;
      }).join('')}</div>
        <h2>Todas as seções</h2><div class="linhas">${window.SECOES.map((x, i) => `<button data-versecao="${i}"><i>${ic(x[0])}</i><span>${esc(x[1])}</span>${seta}</button>`).join('')}</div>
        <button class="escolher" data-folha="1">${ic('store')}Escolher as lojas da busca</button>`;
  }
  function verSecao(i) {
    secaoDe = $('#secoes').hidden ? 'buscar' : 'secoes'; if (secaoDe === 'secoes') secoesY = scrollY;
    if (secaoDe === 'buscar') aba('secoes');
    secao = i; desenharSecoes(); scrollTo(0, 0);
  }
  function voltarSecao() {
    if (secao === null || secaoDe === 'buscar') return aba('buscar');
    secao = null; desenharSecoes(); scrollTo(0, secoesY); // volta para onde a pessoa estava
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
  $('#guardarAlvo').onclick = () => guardarAlvo(L.lerPreco($('#alvo').value));
  $('#tirarAlvo').onclick = () => guardarAlvo(0);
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
    const d = b.dataset, fonte = b.closest('#salvos,#inicio') ? salvos : b.closest('#promos') ? promoVista : mostrados;
    if (b.id === 'voltarLista' && !$('#secoes').hidden) return voltarSecao();
    if (d.versecao) return verSecao(+d.versecao);
    if (d.verpromo) { aba('promos'); escolherPromo({ cat: +d.verpromo, item: '', n: LEVA }); return; }
    if (b.id === 'voltarLista' && !$('#cupons').hidden) return aba('buscar');
    if (b.id === 'voltarLista' && !$('#promos').hidden) return voltarPromos();
    if (d.promo) { escolherPromo({ cat: +d.promo, item: '', n: LEVA }); return scrollTo(0, 0); }
    if ('tipo' in d) { escolherPromo({ item: d.tipo }); return scrollTo(0, 0); }
    if (d.ordenar) return escolherPromo({ ordem: promo.ordem === 'taxa' ? 'preco' : 'taxa' });
    if (d.denovopromo) { procurarPromos(true); return desenharPromos(); }
    if (d.copiar) return copiar(d.copiar);
    if (d.cupom) return abrirCupom(fonte[d.cupom]);
    if (d.usarcupom) { if (vendoCupom.cod) copiar(vendoCupom.cod); fechar(); return window.open(vendoCupom.url, '_blank'); }
    if (d.retestar) return juntarCupons(true);
    if (d.abrir && !$('#cupons').hidden) return abrirDentro(`https://${hostDe(lojaDe(d.abrir))}/`);
    if (cliqueCompras(d, b)) return;
    if (d.aba === 'buscar' && !$('#buscar').hidden) irInicio(); // já estava na busca: volta ao começo
    else if (d.aba) aba(d.aba);
    else if (d.folha) { fechar(); abrirJanela($('#folha')); }
    else if (d.fechar) fechar();
    else if (d.conferir) conferirSalvos(true);
    else if (d.usados) { $('#usados').checked = true; desenhar(); }
    else if (d.acompanhar) abrirAcompanhar(d.acompanhar);
    else if (d.secao) buscar(d.secao);
    else if (d.recente) buscar(d.recente);
    else if (d.sugestao) buscar(d.sugestao);
    else if (d.atualizar) atualizar();
    else if (d.procurar) verificarAtualizacao(true);
    else if (d.opcao) buscar(d.opcao, origem);
    else if (b.id === 'comoEscrevi') { L.entender.semConserto(busca); buscar(busca); }
    else if (d.ir) window.open(fonte[d.ir].url, '_blank');
    else if (d.abrir) abrirDentro(lojaDe(d.abrir).pagina(busca));
    else if (d.salvar) {
      const p = fonte[d.salvar], tem = salvos.some((s) => id(s) === id(p));
      salvos = tem ? salvos.filter((s) => id(s) !== id(p)) : [{ ...p, cupom: undefined, taxa: undefined, menor: undefined, nova: undefined, precoSalvo: p.preco, hist: [{ d: dia(), p: p.preco }], busca: p.q || busca, visto: Date.now() }, ...salvos];
      gravar('salvos', salvos); desenharSalvos(); desenhar(); desenharPromos();
      aviso(tem ? 'Removido dos salvos' : 'Salvo. O app vai acompanhar o preço');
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
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { verificarAtualizacao(); conferirSalvos(); } });

  if (NATIVO && plugin('App')) plugin('App').addListener('backButton', () => {
    if (!$('#fundo').hidden) $('#fundo').hidden = true;
    else if (fechar()) return;
    else if (!$('#sugestoes').hidden) esconderSugestoes();
    else if (onde) mostrarOnde(false);
    else if (!$('#promos').hidden) voltarPromos();
    else if (!$('#secoes').hidden) voltarSecao();
    else if (!$('#salvos').hidden || !$('#compras').hidden || !$('#cupons').hidden) aba('buscar');
    else if (busca) irInicio();
    else plugin('App').exitApp();
  });

  desenhar(); desenharSalvos(); marcarQtLista(); desenharVersao(); verificarAtualizacao(); conferirSalvos();
})();
