/* Ofertas: monta o endereço da busca em cada loja, lê os produtos da página e compara os preços.
   Funciona no app (window.Lojas) e no Node (testes). Se uma loja parar de trazer resultados,
   ela mudou a página: ajuste o "ler" dela aqui. */
(function (raiz) {
  'use strict';

  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // "R$ 1.299,90" → 1299.9 | "1299.90" → 1299.9 | 1299 → 1299. Devolve null se não for preço.
  function lerPreco(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
    const m = String(v || '').replace(/\u00a0/g, ' ').match(/\d[\d.,]*/);
    if (!m) return null;
    let s = m[0].replace(/[.,]+$/, '');
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
    const n = Number(s);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  function endereco(u, base) {
    if (!u) return '';
    try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch (e) { return ''; }
  }

  function decodificar(s) {
    return String(s || '').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/gi, "'").replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
  }
  const soTexto = (h) => decodificar(String(h || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

  // Buscapé: cada cartão traz o menor preço e a loja que vende ("Via Magazine Luiza").
  function lerBuscape(html, base) {
    return html.split(/(?=<article\b[^>]*data-testid="product-card")/).slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      return {
        titulo: soTexto(pega(/data-testid="product-card::name"[^>]*>([\s\S]*?)<\/h2>/)),
        preco: lerPreco(soTexto(pega(/data-testid="product-card::price"[^>]*>([\s\S]*?)<\/div>/))),
        // "/lead?…" leva direto para a loja e precisa do endereço inteiro; nos outros o "?…" é só rastreio.
        url: endereco(decodificar(pega(/<a\b[^>]*href="([^"]+)"[^>]*data-testid="product-card::card"/)).replace(/\?.*$/, (q, i, u) => (/\/lead$/.test(u.slice(0, i)) ? q : '')), base),
        imagem: endereco(decodificar(pega(/<img\b[^>]*\ssrc="(https:[^"]+)"/)), base),
        vendedor: soTexto(pega(/aria-label="Menor preço"[^>]*>([\s\S]*?)<\/div>/)).replace(/^via\s+/i, ''),
        qtLojas: +pega(/data-area="store-count"[^>]*>\s*<span>[^<\d]*(\d+)/) || 1
      };
    }).map((p) => ({ ...p, chave: p.url + '|' + p.vendedor }));
  }

  // Página de um produto no Buscapé: o preço em cada loja (é por aqui que entram Magalu, Fast Shop...).
  // Devolve a oferta mais barata de cada loja.
  function lerOfertasBuscape(html, produto) {
    const j = jsonDaPagina(html, '__NEXT_DATA__');
    const st = j && j.props && j.props.initialReduxState;
    const porLoja = new Map();
    for (const o of (st && st.offers && st.offers.offerList) || []) {
      const preco = lerPreco(o.price);
      const link = (html.match(new RegExp('href="([^"]*/lead\\?oid=' + String(o.id).replace(/\D/g, '') + '[^"]*)"')) || [])[1];
      if (!preco || !link || !o.sellerName) continue;
      if (porLoja.has(o.sellerName) && porLoja.get(o.sellerName).preco <= preco) continue;
      porLoja.set(o.sellerName, {
        titulo: produto.titulo + (ehUsado(o.name) && !ehUsado(produto.titulo) ? ' (usado)' : ''), preco, vendedor: o.sellerName, loja: 'buscape',
        url: endereco(decodificar(link), 'https://www.buscape.com.br'), imagem: produto.imagem, chave: produto.url + '|' + o.sellerName
      });
    }
    return [...porLoja.values()];
  }

  // Amazon: o preço de venda é o "a-price" sem outra classe (o riscado e a parcela têm "a-text-price").
  function lerAmazon(html, base) {
    return html.split(/(?=<div\b[^>]*data-component-type="s-search-result")/).slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      const asin = pega(/data-asin="([A-Z0-9]{10})"/);
      return {
        // Em roupa e calçado vêm dois <h2>: a marca e depois o nome (os que vêm depois do preço são de outros quadros).
        titulo: [...c.split('<span class="a-price"')[0].matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].filter((m) => !/header/.test(m[1])).map((m) => soTexto(m[2])).slice(0, 2).join(' '),
        preco: lerPreco(pega(/<span class="a-price"[^>]*>\s*<span class="a-offscreen">([^<]+)</)),
        url: asin ? endereco('/dp/' + asin, base) : '',
        imagem: endereco(decodificar(pega(/<img\b[^>]*class="s-image"[^>]*\ssrc="([^"]+)"/)), base)
      };
    });
  }

  // JSON guardado num <script> da página que tem o texto "marca".
  function jsonDaPagina(html, marca) {
    for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (!m[1].includes(marca)) continue;
      try { return JSON.parse(m[2]); } catch (e) { /* tenta o próximo */ }
    }
    return null;
  }

  // KaBuM!: "priceWithDiscount" é o preço no Pix; "price", o normal.
  function lerKabum(html, base) {
    const j = jsonDaPagina(html, '__NEXT_DATA__');
    let d = j && j.props && j.props.pageProps && j.props.pageProps.data;
    if (typeof d === 'string') d = JSON.parse(d);
    const l = (d && d.catalogServer && d.catalogServer.data) || [];
    return l.filter((p) => p.available !== false).map((p) => {
      const pix = lerPreco(p.priceWithDiscount), normal = lerPreco(p.price);
      return {
        titulo: p.name + (p.flags && p.flags.isOpenbox ? ' (open box)' : ''), preco: pix || normal, pix: !!pix && pix < normal,
        url: endereco(`/produto/${p.code}/${p.friendlyName || ''}`, base), imagem: endereco(p.image, base),
        vendedor: p.flags && p.flags.isMarketplace ? p.sellerName : ''
      };
    });
  }

  // Colombo: lista de produtos em schema.org.
  function lerColombo(html, base) {
    const j = jsonDaPagina(html, 'ld+json');
    return ((j && j['@graph']) || []).filter((p) => p['@type'] === 'Product').map((p) => {
      const ofertas = [].concat(p.offers || []).filter((o) => !/OutOfStock/.test(o.availability || '') && lerPreco(o.price));
      const o = ofertas.sort((a, b) => a.price - b.price)[0] || {};
      return { titulo: p.name, preco: lerPreco(o.price), pix: /pix/i.test(o.name || ''), url: endereco(p.url, base), imagem: endereco([].concat(p.image || [])[0], base) };
    });
  }

  function lerHavan(html, base) {
    return html.split('class="product-item-info"').slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      return {
        titulo: soTexto(pega(/class="product-item-link"[^>]*>([\s\S]*?)<\/a>/)),
        preco: lerPreco(pega(/data-price-amount="([\d.]+)"[^>]*data-price-type="finalPrice"/)),
        url: endereco(decodificar(pega(/<a\b[^>]*href="([^"]+)"[^>]*class="product-item-link"/)), base),
        imagem: endereco(decodificar(pega(/<img\b[^>]*class="img-default"[^>]*\ssrc="([^"]+)"/)), base)
      };
    });
  }

  // Lojas feitas na plataforma VTEX (Bemol, Americanas): devolvem a lista de produtos pronta, em JSON.
  function lerVtex(txt, base) {
    const j = JSON.parse(txt);
    return (Array.isArray(j) ? j : j.products || []).map((p) => {
      let melhor = null;
      for (const it of p.items || []) for (const s of it.sellers || []) {
        const o = s.commertialOffer || {}, normal = lerPreco(o.Price), avista = lerPreco(o.spotPrice);
        if (!normal || !o.AvailableQuantity) continue;
        const preco = avista && avista < normal ? avista : normal;
        if (!melhor || preco < melhor.preco) melhor = { preco, pix: preco < normal, vendedor: s.sellerName, imagem: ((it.images || [])[0] || {}).imageUrl };
      }
      return melhor && { ...melhor, titulo: p.productName, url: endereco(`/${p.linkText}/p`, base), imagem: endereco(melhor.imagem, base) };
    }).filter(Boolean);
  }

  // Dafiti: a lista vem num "window.__PRELOADED_STATE__" dentro da página.
  function lerDafiti(html, base) {
    const m = html.match(/window\.__PRELOADED_STATE__\s*=\s*([\s\S]*?)<\/script>/);
    if (!m) return [];
    const j = JSON.parse(m[1].trim().replace(/;$/, ''));
    return ((j.catalog && j.catalog.products) || []).map((p) => ({
      titulo: p.brand && !semAcento(p.name).includes(semAcento(p.brand)) ? `${p.name} ${p.brand}` : p.name,
      preco: lerPreco(p.price), url: endereco('/' + String(p.url || '').replace(/^\//, ''), base),
      imagem: endereco([].concat(p.images || [])[0], base)
    }));
  }

  // Studio Z (stz.com.br; studioz.com.br é outra empresa): a busca deles só aparece na tela, mas as páginas por tipo
  // de calçado trazem a lista inteira. O app abre a do tipo buscado e depois filtra pelo nome.
  const TIPOS_STZ = [
    [/\bsapatenis\b/, '/calcados-masculinos/sapatenis'], [/\btenis\b/, (b) => (/\bfeminin/.test(b) ? '/tenis/tenis-casual-feminino' : /\bmasculin/.test(b) ? '/tenis/tenis-casual-masculino' : '/tenis')],
    [/\bmenin[oa]s?\b|\binfantil\b/, (b) => (/\bmeninos?\b/.test(b) ? '/menino' : '/menina')],
    [/\b(bolsa|mochila|carteira|cinto|meia)s?\b/, '/acessorios'],
    [/^(?=.*\bmasculin[oa]s?\b).*\b(bota|chinelo|sandalia|sapato|calcado|papete|mocassim|slide)s?\b/, '/calcados-masculinos'],
    [/\bsandalias?\b/, '/calcados-femininos/sandalias'], [/\brasteir/, '/calcados-femininos/rasteiras'],
    [/\b(botas?|botinhas?|coturnos?)\b/, '/calcados-femininos/botas'], [/\b(chinelo|slide)s?\b/, '/calcados-femininos/chinelos-e-slides'],
    [/\bsapatilhas?\b/, '/calcados-femininos/sapatilhas'], [/\bscarpins?\b/, '/calcados-femininos/scarpin'],
    [/\bpapetes?\b/, '/calcados-femininos/papetes'], [/\btamancos?\b/, '/calcados-femininos/tamancos'],
    [/\bmules?\b/, '/calcados-femininos/mules'], [/\b(sapato|calcado)s?\b/, '/calcados-femininos']
  ];
  // Marcas com página própria lá (https://www.stz.com.br/marcas).
  const MARCAS_STZ = 'actvitta adidas all-star azaleia bebece beira-rio bottero bow-river cartago charmosinha-chic coca-cola comfortflex dakota democrata dray ferracini fila gabriela gabrielinha grendene-kids havaianas ipanema kenner kidy kolosh liberte luelua mac-jac mississipi mizuno modare modare-ultraconforto moleca molekinha molekinho mooncity mormaii ollie-originals olympikus ortope oxn pegada penelope piccadilly pimpolho polo-energy puma ramarim rider umbro usaflex vertus via-marte via-scarpa vizzano woche zaxy'.split(' ');
  function paginaStz(q) {
    const b = semAcento(q), traco = `-${palavras(q).join('-')}-`;
    const marca = MARCAS_STZ.find((m) => traco.includes(`-${m}-`));
    if (marca) return 'https://www.stz.com.br/marcas/' + marca;
    const t = TIPOS_STZ.find(([re]) => re.test(b));
    return t ? 'https://www.stz.com.br' + (typeof t[1] === 'function' ? t[1](b) : t[1]) : '';
  }
  function lerStz(html, base) {
    const j = jsonDaPagina(html, 'linx-hotsite-raw-data');
    return ((j && j.products) || []).filter((p) => p.IsInventoryAvailable !== false).map((p) => ({
      titulo: p.Name || (p.BrowsingImage && p.BrowsingImage.Title), preco: lerPreco(p.PromotionPrice) || lerPreco(p.RetailPrice),
      url: endereco(p.Url, base), imagem: endereco(p.BrowsingImage && p.BrowsingImage.MediaPath, base)
    }));
  }

  const loja = (id, nome, host, caminho, ler, pagina) => ({
    id, nome, base: 'https://' + host, ler, busca: (q) => 'https://' + host + caminho(encodeURIComponent(q)),
    // Endereço para a pessoa abrir (diferente quando a busca do app usa JSON).
    pagina: (q) => 'https://' + host + (pagina || caminho)(encodeURIComponent(q))
  });
  const LOJAS = [
    loja('buscape', 'Buscapé', 'www.buscape.com.br', (q) => '/busca/' + q.replace(/%20/g, '+'), lerBuscape),
    loja('amazon', 'Amazon', 'www.amazon.com.br', (q) => '/s?k=' + q, lerAmazon),
    loja('kabum', 'KaBuM!', 'www.kabum.com.br', (q) => '/busca/' + q.replace(/%20/g, '-'), lerKabum),
    loja('havan', 'Havan', 'www.havan.com.br', (q) => '/catalogsearch/result/?q=' + q, lerHavan),
    loja('bemol', 'Bemol', 'www.bemol.com.br', (q) => `/api/io/_v/api/intelligent-search/product_search/?query=${q}&count=40&page=1`, lerVtex, (q) => `/${q}?_q=${q}&map=ft`),
    loja('americanas', 'Americanas', 'www.americanas.com.br', (q) => `/api/catalog_system/pub/products/search?ft=${q}&_from=0&_to=49`, lerVtex, (q) => '/s?q=' + q),
    loja('colombo', 'Colombo', 'www.colombo.com.br', (q) => '/busca?q=' + q, lerColombo),
    loja('cea', 'C&A', 'www.cea.com.br', (q) => `/api/io/_v/api/intelligent-search/product_search/?query=${q}&count=40&page=1`, lerVtex, (q) => `/${q}?_q=${q}&map=ft`),
    loja('dafiti', 'Dafiti', 'www.dafiti.com.br', (q) => '/catalog/?q=' + q, lerDafiti),
    // "busca" vazia = a loja não vende esse tipo de produto; o app nem consulta.
    { ...loja('studioz', 'Studio Z', 'www.stz.com.br', (q) => '/busca?q=' + q, lerStz), busca: paginaStz }
  ];
  // Estas não deixam aplicativos lerem os preços (recusam o acesso ou só montam a lista na tela):
  // o app abre a busca pronta nelas. Muitas aparecem também dentro do Buscapé.
  const ATALHOS = [
    ['ml', 'Mercado Livre', 'lista.mercadolivre.com.br', (q) => '/' + q.replace(/%20/g, '-')],
    ['magalu', 'Magalu', 'www.magazineluiza.com.br', (q) => `/busca/${q}/`],
    ['gazin', 'Gazin', 'www.gazin.com.br', (q) => '/busca/' + q],
    ['casasbahia', 'Casas Bahia', 'www.casasbahia.com.br', (q) => `/${q}/b`],
    ['ponto', 'Ponto', 'www.pontofrio.com.br', (q) => `/${q}/b`],
    ['carrefour', 'Carrefour', 'www.carrefour.com.br', (q) => '/busca/' + q],
    ['novomundo', 'Novo Mundo', 'www.novomundo.com.br', (q) => `/${q}?_q=${q}&map=ft`],
    ['madeira', 'MadeiraMadeira', 'www.madeiramadeira.com.br', (q) => '/busca?q=' + q],
    ['leroy', 'Leroy Merlin', 'www.leroymerlin.com.br', (q) => '/search?term=' + q],
    ['pichau', 'Pichau', 'www.pichau.com.br', (q) => '/search?q=' + q],
    ['terabyte', 'Terabyte', 'www.terabyteshop.com.br', (q) => '/busca?str=' + q],
    ['netshoes', 'Netshoes', 'www.netshoes.com.br', (q) => '/busca?nsCat=Natural&q=' + q],
    ['centauro', 'Centauro', 'www.centauro.com.br', (q) => '/busca/' + q],
    ['shopee', 'Shopee', 'shopee.com.br', (q) => '/search?keyword=' + q],
    ['renner', 'Renner', 'www.lojasrenner.com.br', (q) => '/b?Ntt=' + q],
    ['riachuelo', 'Riachuelo', 'www.riachuelo.com.br', (q) => '/busca?q=' + q],
    ['marisa', 'Marisa', 'www.marisa.com.br', (q) => `/${q}?_q=${q}&map=ft`],
    ['pernambucanas', 'Pernambucanas', 'www.pernambucanas.com.br', (q) => '/s?q=' + q]
  ].map((a) => loja(...a));

  function lerLoja(loja, html) {
    const vistos = new Set();
    return loja.ler(html, loja.base).filter((p) => {
      if (!p.titulo || !p.preco || !p.url || vistos.has(p.url)) return false;
      vistos.add(p.url);
      p.loja = loja.id;
      return true;
    });
  }

  // Veio zero produto: a loja respondeu que não tem, ou a página é outra (bloqueio, mudança)?
  function naoTem(loja, html) {
    return loja.ler === lerVtex || (loja.id === 'studioz' && html.includes('linx-hotsite-raw-data'))
      || (loja.id === 'dafiti' && html.includes('__PRELOADED_STATE__')) || /n[ãa]o encontramos|sem resultado|nenhum resultado|produto indispon[ií]vel/i.test(html)
      || (loja.id === 'kabum' && /"searchTermWithoutHyphen"|"catalogServer"/.test(html.replace(/\\"/g, '"')));
  }

  const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'e', 'o', 'a', 'em', 'por', 'um', 'uma']);
  const palavras = (s) => semAcento(s).split(/[^a-z0-9]+/).filter((p) => p && !VAZIAS.has(p));
  const ACESSORIO = /^(capa|capinha|case|pelicula|suporte|cabo|carregador|adesivo|kit capa|forma|formas|tapete|controle|pulseira|refil|peca|cesto|bolsa|protetor|manual|armario|emblema|borracha|kit reparo|mochila|mesa|escrivaninha|prateleira|limpa|limpar|limpador|brinquedo|maleta)\b/;

  // O título tem todas as palavras da busca? ("128gb" também vale para "128 GB")
  function combina(titulo, busca) {
    const junto = palavras(titulo).join('');
    const lista = palavras(titulo);
    return palavras(busca).every((p) => {
      // "feminino" vale para "feminina", "preto" para "preta"...
      const raiz = /^(feminin|masculin|pret|branc|vermelh|amarel|rox)[oa]s?$/.test(p) ? p.replace(/[oa]s?$/, '') : p.length > 3 ? p.replace(/s$/, '') : p;
      return /^\d+$/.test(p) ? lista.some((t) => t === p || new RegExp('^' + p + '[a-z]+$').test(t)) : lista.some((t) => t.startsWith(raiz)) || (p.length > 3 && junto.includes(raiz));
    });
  }
  // "Capinha para iPhone 13" não é o iPhone: some, a não ser que a pessoa tenha buscado a capinha.
  function ehAcessorio(titulo, busca) {
    const m = semAcento(titulo).trim().match(ACESSORIO);
    if (m) return !semAcento(busca).includes(m[1]);
    // "Pressurizador de água para geladeira": antes do "para" não tem nada do que foi buscado.
    const antes = semAcento(titulo).split(/\bpara\b|\bp\//);
    return antes.length > 1 && !palavras(busca).some((p) => palavras(antes[0]).some((t) => t.startsWith(p.replace(/s$/, ''))));
  }

  const ehUsado = (t) => /\b(usad[oa]|seminov[oa]|recondicionad[oa]|vitrine|open box|refurbished)\b/.test(semAcento(t));

  // Quem vende de verdade: a loja que o Buscapé indicou ou a própria loja pesquisada.
  function vendedorDe(p) {
    const v = p.loja === 'buscape' && p.vendedor ? p.vendedor : (LOJAS.find((l) => l.id === p.loja) || {}).nome || p.loja;
    return /^magazine luiza$/i.test(v) ? 'Magalu' : v;
  }

  function mediana(ns) {
    if (!ns.length) return 0;
    const s = ns.slice().sort((a, b) => a - b), i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  }

  // Filtra e ordena. Preço muito abaixo do normal (menos de 35% da mediana) ganha "suspeito" e não vira a melhor oferta.
  function comparar(produtos, busca, f = {}) {
    let l = produtos.filter((p) => (!f.lojas || !f.lojas.length || f.lojas.includes(p.loja)) && (!f.vendedor || vendedorDe(p) === f.vendedor));
    if (!f.tudo) l = l.filter((p) => combina(p.titulo, busca) && !ehAcessorio(p.titulo, busca));
    if (!f.usados && !ehUsado(busca)) l = l.filter((p) => !ehUsado(p.titulo));
    const med = mediana(l.map((p) => p.preco));
    l = l.map((p) => ({ ...p, usado: ehUsado(p.titulo), suspeito: l.length >= 5 && p.preco < med * 0.35 }));
    if (f.min) l = l.filter((p) => p.preco >= f.min);
    if (f.max) l = l.filter((p) => p.preco <= f.max);
    // Suspeitos vão para o fim, para não ficarem na frente das ofertas de verdade.
    l.sort((a, b) => a.suspeito - b.suspeito || (f.ordem === 'maior' ? b.preco - a.preco : a.preco - b.preco));
    const melhor = l.filter((p) => !p.suspeito && (!p.usado || ehUsado(busca))).reduce((m, p) => (!m || p.preco < m.preco ? p : m), null);
    return { lista: l, melhor, mediana: med };
  }

  const api = { LOJAS, ATALHOS, lerPreco, lerLoja, lerOfertasBuscape, vendedorDe, naoTem, comparar, combina, ehAcessorio, ehUsado, endereco };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Lojas = api;
})(typeof window !== 'undefined' ? window : globalThis);
