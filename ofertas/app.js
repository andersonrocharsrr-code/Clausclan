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
  // "latin": página antiga, em ISO-8859-1; vem em bytes para os acentos não quebrarem.
  async function pegar(url, latin) {
    if (window.OFERTAS_PEGAR) return window.OFERTAS_PEGAR(url, latin); // testes
    if (!NATIVO) throw new Error('so-no-app');
    const r = await plugin('CapacitorHttp').get({ url, headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html,application/json' }, responseType: latin ? 'arraybuffer' : 'text', connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status > 299) throw new Error('http ' + r.status);
    if (latin) return new TextDecoder('windows-1252').decode(Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)));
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

  async function buscarNa(loja, minhaVez) {
    if (!loja.busca(busca)) { estado[loja.id] = { fase: 'fora' }; desenhar(); return; }
    estado[loja.id] = { fase: 'buscando' };
    try {
      // Escrita consertada: procura também como a pessoa escreveu. TV de 80 polegadas quase não existe: procura junto as de 75 e 85.
      const [certa, ...perto] = await Promise.all([lerBusca(loja, loja.busca(busca)), ...[...L.buscasPerto(busca), ...(L.escrito(busca) ? [L.escrito(busca)] : [])].map((q) => (loja.busca(q, true) ? lerBusca(loja, loja.busca(q, true)) : Promise.reject()).catch(() => ({ achados: [] })))]);
      const vistos = new Set(), achados = [certa, ...perto].flatMap((x) => x.achados).filter((p) => !vistos.has(id(p)) && vistos.add(id(p)));
      const leu = certa.leu || !!achados.length;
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
      <p class="loja">${esc(quem + lojaDe(p.loja).nome)}${deitado ? `, preço de ${quando(p.visto)}` : ''}</p>
      ${p.usado ? '<p class="nota">Produto usado</p>' : ''}
      ${p.suspeito ? '<p class="nota">Preço muito abaixo dos outros. Confira o vendedor antes de pagar.</p>' : ''}
      ${deitado ? situacao(p) : ''}
      ${deitado ? `<div class="acoes"><button class="ir" data-ir="${i}">Ver na loja</button><button class="denovo" data-acompanhar="${esc(id(p))}">${p.alvo ? 'Meu preço' : 'Acompanhar'}</button></div>` : `<button class="ir" data-ir="${i}">Ver na loja</button>`}</div></article>`;
  }

  function desenharInicio() {
    const rec = ler('recentes', []);
    const bom = salvos.filter((s) => s.novo || chegou(s));
    $('#inicio').innerHTML = `${bom.length ? `<button class="boa" data-aba="salvos">${ic('trending-down')}<span><b>${bom.length === 1 ? 'Um salvo baixou de preço' : `${bom.length} salvos baixaram de preço`}</b>${esc(bom[0].titulo)}: ${reais(bom[0].preco)}</span></button>` : ''}
      <div class="titulo"><h2>Seções</h2><button data-painel="">Ver todas</button></div>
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
    if ($('#folhaSalvo').hidden) abrirJanela($('#folhaSalvo'));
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

  function marcarAba() { document.querySelectorAll('[data-aba]').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === ($('#salvos').hidden ? 'buscar' : 'salvos'))); }
  function aba(n) {
    fechar();
    $('#buscar').hidden = n !== 'buscar'; $('#salvos').hidden = n !== 'salvos'; marcarAba();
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
  function abrirJanela(j) { voltarPara = document.activeElement; j.hidden = false; document.body.classList.add('preso'); j.querySelector('button').focus({ preventScroll: true }); }
  function fechar() {
    const janelas = [...document.querySelectorAll('.tampa')], aberta = janelas.some((j) => !j.hidden);
    janelas.forEach((j) => { j.hidden = true; }); document.body.classList.remove('preso');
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
    const d = b.dataset, fonte = b.closest('#salvos,#inicio') ? salvos : mostrados;
    if (d.aba === 'buscar' && $('#salvos').hidden) irInicio(); // já estava na busca: volta ao começo
    else if (d.aba) aba(d.aba);
    else if ('painel' in d) abrirPainel(d.painel);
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
      salvos = tem ? salvos.filter((s) => id(s) !== id(p)) : [{ ...p, precoSalvo: p.preco, hist: [{ d: dia(), p: p.preco }], busca, visto: Date.now() }, ...salvos];
      gravar('salvos', salvos); desenharSalvos(); desenhar();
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
    else if (!$('#salvos').hidden) aba('buscar');
    else if (busca) irInicio();
    else plugin('App').exitApp();
  });

  desenhar(); desenharSalvos(); desenharVersao(); verificarAtualizacao(); conferirSalvos();
})();
