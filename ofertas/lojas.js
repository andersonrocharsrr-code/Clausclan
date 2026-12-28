/* Ofertas: monta o endereço da busca em cada loja, lê os produtos da página e compara os preços.
   Funciona no app (window.Lojas) e no Node (testes). Se uma loja parar de trazer resultados,
   ela mudou a página: ajuste o "ler" dela aqui. */
(function (raiz) {
  'use strict';
  // Conserta e limpa o que a pessoa escreveu (entender.js). Tudo aqui trabalha com a busca já entendida.
  const entender = typeof module !== 'undefined' && module.exports ? require('./entender.js') : raiz.entender;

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
        // Produto de uma loja só traz o nome dela em "merchant"; de várias, em "Menor preço".
        vendedor: soTexto(pega(/aria-label="Menor preço"[^>]*>([\s\S]*?)<\/div>/) || pega(/data-area="merchant"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/)).replace(/^via\s+/i, ''),
        qtLojas: +pega(/data-area="store-count"[^>]*>\s*<span>[^<\d]*(\d+)/) || 1
      };
    }).map((p) => ({ ...p, chave: p.url.replace(/(\/lead\?oid=\d+).*/, '$1') + '|' + p.vendedor })); // o resto do link muda a cada busca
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
      const asin = pega(/data-asin="([A-Z0-9]{10})"/), preco = lerPreco(pega(/<span class="a-price"[^>]*>\s*<span class="a-offscreen">([^<]+)</));
      // Cupom da Amazon não tem código: a pessoa marca "Aplicar cupom" na página do produto. O preço final vem pronto ("Você paga R$ 93,96 com o cupom").
      const q = (c.split('data-component-type="s-coupon-component"')[1] || '').slice(0, 2500), final = q.slice(0, 200).includes(asin) ? lerPreco((soTexto(q).match(/Voc[êe] paga (R\$\s*[\d.,]+\d)/) || [])[1] || '') : 0;
      const taxa = final && preco ? Math.round((1 - final / preco) * 100) : 0;
      const diz = (soTexto(q).match(/Cupom de (R\$\s*[\d.,]+\d|\d+ ?%)/) || [])[1]; // a Amazon conta sobre o preço cheio
      return {
        // Em roupa e calçado vêm dois <h2>: a marca e depois o nome (os que vêm depois do preço são de outros quadros).
        titulo: [...c.split('<span class="a-price"')[0].matchAll(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g)].filter((m) => !/header/.test(m[1])).map((m) => soTexto(m[2])).slice(0, 2).join(' '),
        preco, de: lerPreco((soTexto(c).match(/\bDe: (R\$\s*[\d.,]+\d)/) || [])[1] || ''), pix: /[àa] vista no Pix/.test(soTexto((c.split('<span class="a-price"')[1] || '').slice(0, 2500))), ...(taxa >= 1 && taxa <= 80 ? { cupom: { preco: final, taxa, diz: diz ? diz.replace(',00', '') : taxa + '%', primeira: false } } : {}),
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
      // Em promoção o preço que vale é o de "offer"; o de fora é o de antes.
      const o = p.offer, agora = Date.now() / 1000;
      const vale = o && lerPreco(o.price) && o.quantityAvailable !== 0 && !o.isPrimeExclusive && !(o.startsAt > agora) && !(o.endsAt < agora) ? o : p;
      const pix = lerPreco(vale.priceWithDiscount), normal = lerPreco(vale.price);
      return {
        titulo: p.name + (p.flags && p.flags.isOpenbox ? ' (open box)' : ''), preco: pix || normal, pix: !!pix && pix < normal, normal, de: vale === o ? Math.max(lerPreco(p.price), lerPreco(o.oldPrice) || lerPreco(p.oldPrice)) : lerPreco(p.oldPrice),
        url: endereco(`/produto/${p.code}/${p.friendlyName || ''}`, base), imagem: endereco(p.image, base),
        vendedor: p.flags && p.flags.isMarketplace ? p.sellerName : ''
      };
    });
  }

  // Colombo: lista de produtos em schema.org.
  function lerColombo(html, base) {
    const j = jsonDaPagina(html, 'ld+json');
    const de = new Map([...html.matchAll(/"url":"([^"]+)"(?:(?!"url":)[\s\S]){0,900}?"precoDe":([\d.]+)/g)].map((m) => [endereco(m[1], base), +m[2]]));
    return ((j && j['@graph']) || []).filter((p) => p['@type'] === 'Product').map((p) => {
      const ofertas = [].concat(p.offers || []).filter((o) => !/OutOfStock/.test(o.availability || '') && lerPreco(o.price));
      const o = ofertas.sort((a, b) => a.price - b.price)[0] || {};
      return { titulo: p.name, preco: lerPreco(o.price), pix: /pix/i.test(o.name || ''), de: de.get(endereco(p.url, base)) || 0, url: endereco(p.url, base), imagem: endereco([].concat(p.image || [])[0], base) };
    });
  }

  function lerHavan(html, base) {
    return html.split('class="product-item-info"').slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      return {
        de: lerPreco(pega(/data-price-amount="([\d.]+)"[^>]*data-price-type="oldPrice"/)),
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
        // Americanas: o preço do Pix vem na lista de formas de pagamento.
        const noPix = (o.Installments || []).filter((x) => /^pix/i.test(x.PaymentSystemName || '') && x.NumberOfInstallments === 1).map((x) => lerPreco(x.Value)).filter(Boolean);
        if (!normal || !o.AvailableQuantity) continue;
        const preco = Math.min(normal, avista || normal, ...noPix);
        if (!melhor || preco < melhor.preco) melhor = { preco, normal, pix: preco < normal, de: lerPreco(o.ListPrice), vendedor: s.sellerName, sku: it.itemId, seller: s.sellerId, imagem: ((it.images || [])[0] || {}).imageUrl };
      }
      if (/^(garantia|servico|instalacao)\b/.test(semAcento(p.productName))) return null; // não é o aparelho
      return melhor && { ...melhor, titulo: p.productName, url: endereco(`/${p.linkText}/p`, base), imagem: endereco(melhor.imagem, base) };
    }).filter(Boolean);
  }

  // Decathlon: a lista vem em ld+json; "a vista" no cartão do produto quer dizer preço do Pix.
  function lerDecathlon(html, base) {
    const j = jsonDaPagina(html, 'ld+json');
    return ((j && j.itemListElement) || []).map((x) => x.item || {}).filter((p) => p.offers && !/OutOfStock/.test(p.offers.availability || '')).map((p) => {
      const url = endereco(p.url, base), i = html.indexOf(`href="${url.replace(base, '')}"`), cartao = i < 0 ? '' : html.slice(i, i + 4000).split('</a>')[0];
      return { titulo: p.name, preco: lerPreco(p.offers.price), pix: /<span[^>]*>\s*[aà] vista/i.test(cartao), url, imagem: endereco([].concat(p.image || [])[0], base) };
    });
  }

  // Loja do Mecânico: "cash" é o preço no Pix ou boleto, o que aparece grande no site.
  function lerMecanico(html, base) {
    const m = html.match(/window\.__SERVER_STATE__\s*=\s*(\{[\s\S]*?\})\s*;?\s*(?:<\/script>|\n)/);
    if (!m) return [];
    return Object.values(JSON.parse(m[1]).initialResults || {}).flatMap((x) => ((x.results || [])[0] || {}).hits || []).filter((p) => p.available && !p.outOfLine && p.price).map((p) => {
      const vista = lerPreco(p.price.cash), cartao = lerPreco(p.price.term);
      const s = p.marketplace && p.marketplace.sellerName;
      return { titulo: p.title, preco: vista || cartao, normal: cartao, pix: !!vista && vista < cartao, de: lerPreco(p.price.full), vendedor: s === 'LojaDoMecanico' ? '' : s, url: endereco(p.url, base), imagem: (p.images || [])[0] ? 'https://img.lojadomecanico.com.br/256/' + p.images[0] : '' };
    });
  }

  function lerDutra(html, base) {
    return html.split('class="produto list"').slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      return {
        titulo: soTexto(pega(/<h3>\s*<a\b[^>]*\stitle="([^"]*)"/)), preco: lerPreco(soTexto(pega(/class="valor-total[^>]*>([\s\S]*?)<\/div>/)).replace(/\s+/g, '')),
        url: endereco(pega(/<h3>\s*<a\b[^>]*href="([^"]+)"/), base), imagem: endereco(pega(/data-original="([^"]+)"/), base)
      };
    });
  }

  function lerKalunga(html, base) {
    return html.split('<a class="blocoproduto__link"').slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      const url = pega(/href="([^"]+)"/), codigo = (url.match(/\/(\d+)$/) || [])[1];
      return {
        titulo: soTexto(pega(/\stitle="([^"]*)"/)), preco: lerPreco(pega(/blocoproduto__price">([^<]+)</)),
        url: endereco(url, base), imagem: codigo ? `https://img.kalunga.com.br/fotosdeprodutos/${codigo}.jpg` : ''
      };
    });
  }

  // Mobly: o preço "Por" vale no Pix ou em 1x no cartão.
  function lerMobly(html, base) {
    return html.split('class="new-product').slice(1).map((c) => {
      const pega = (re) => (c.match(re) || [])[1] || '';
      return {
        titulo: soTexto(pega(/<h4[^>]*>([\s\S]*?)<\/h4>/)), preco: lerPreco(soTexto(pega(/<p class="special[^>]*>([\s\S]*?)<\/p>/))), de: lerPreco(soTexto(pega(/<p class="original[^>]*>([\s\S]*?)<\/p>/))),
        url: endereco(decodificar(pega(/<a\b[^>]*href="([^"]+)"/)), base), imagem: endereco(decodificar(pega(/<img\b[^>]*\ssrc="([^"]+)"/)), base)
      };
    });
  }

  // Dafiti: a lista vem num "window.__PRELOADED_STATE__" dentro da página.
  function lerDafiti(html, base) {
    const m = html.match(/window\.__PRELOADED_STATE__\s*=\s*([\s\S]*?)<\/script>/);
    if (!m) return [];
    const j = JSON.parse(m[1].trim().replace(/;$/, ''));
    return ((j.catalog && j.catalog.products) || []).map((p) => ({
      titulo: p.brand && !semAcento(p.name).includes(semAcento(p.brand)) ? `${p.name} ${p.brand}` : p.name,
      preco: lerPreco(p.price), de: lerPreco(p.original_price), url: endereco('/' + String(p.url || '').replace(/^\//, ''), base),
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
      titulo: p.Name || (p.BrowsingImage && p.BrowsingImage.Title), preco: lerPreco(p.PromotionPrice) || lerPreco(p.RetailPrice), de: lerPreco(p.ListPrice),
      url: endereco(p.Url, base), imagem: endereco(p.BrowsingImage && p.BrowsingImage.MediaPath, base)
    }));
  }

  /* Bemol e Studio Z mandam só o preço normal; o site desconta uma porcentagem no Pix, igual para todos os produtos.
     O app lê essa porcentagem no próprio site (uma vez por dia). */
  const PIX = {
    async bemol(pegar) {
      const base = 'https://www.bemol.com.br';
      const h = (await pegar(base + '/')).replace(/\\u002F/g, '/');
      const m = h.match(/"pixDiscountPercent\\?":\s*(\d+(?:\.\d+)?)/);
      if (m) return +m[1];
      const js = h.match(/\/_v\/public\/assets\/v1\/published\/bemolqa\.store-components@[\d.]+\/public\/react\/BemolPixPriceProductCard\.min\.js/);
      const n = js && (await pegar(base + js[0] + '?workspace=master')).match(/=(\d+(?:\.\d+)?);function \w+\(\)\{[^{}]*getSettings/);
      return n ? +n[1] : null;
    },
    async studioz(pegar, produtos) {
      const m = produtos.length && (await pegar(produtos[0].url)).replace(/<[^>]+>/g, '').match(/no Pix\s*\(\s*(\d+(?:[.,]\d+)?)\s*%\s*OFF/i);
      return m ? lerPreco(m[1]) : null;
    }
  };
  const comPix = (produtos, taxa) => (!taxa ? produtos : produtos.map((p) => {
    const normal = p.normal || p.preco;
    return { ...p, normal, preco: +(normal * (1 - taxa / 100)).toFixed(2), pix: true };
  }));

  const loja = (id, nome, host, caminho, ler, pagina) => ({
    id, nome, base: 'https://' + host, ler, // "exata": procurar do jeito que está (título de um produto salvo).
    busca: (q, exata) => 'https://' + host + caminho(encodeURIComponent(paraLoja(exata ? q : entender(q)))),
    // Endereço para a pessoa abrir (diferente quando a busca do app usa JSON).
    pagina: (q) => 'https://' + host + (pagina || caminho)(encodeURIComponent(paraLoja(entender(q))))
  });
  // Loja especializada: só é consultada quando a busca é do tipo de produto dela (as outras respondem sempre).
  // "marcas": loja de uma marca só; se a pessoa pediu outra marca, nem adianta consultar.
  const CASA_GRANDE = /\b(geladeiras?|refrigerador(es)?|freezers?|frigobar|fogao|fogoes|cooktops?|fornos?|micro ?-?ondas|lavadoras?|maquinas? de lavar|lava (e )?seca|lava ?-?loucas?|lava ?-?roupas?|secadora|coifas?|depurador|adega|cervejeira|ar[- ]condicionado|purificador|climatizador)\b/;
  const CASA_PEQUENA = /\b(aspirador|liquidificador|air ?fryer|fritadeira|cafeteira|batedeira|ferro de passar|torradeira|sanduicheira|processador|mixer|chaleira|panela|ventilador|umidificador|aquecedor)\b/;
  const INFORMATICA = /\b(ssd|hd|memorias?|ram|placas?|processador|notebook|laptop|monitor|gabinete|fonte|cooler|teclado|mouse|headset|webcam|roteador|switch|impressora|nobreak|pen ?drive|ryzen|intel|core i\d|rtx|gtx|radeon|geforce|computador|pc|gamer|servidor|windows)\b/;
  const OUTRAS_MARCAS = 'brastemp|consul|electrolux|midea|samsung|lg|panasonic|philco|esmaltec|atlas|mondial|britania|arno|oster|philips|continental|dako|mueller|colormaq|wanke|newmaq|hisense|tcl|gree|elgin|springer|daikin|fujitsu|agratto|bosch|fischer|suggar|venax|itatiaia|iphone|apple|galaxy|xiaomi|redmi|poco|realme|infinix|asus|nokia|motorola|wap|black ?decker|cadence|gama|multilaser|jbl|karcher|vonder|tramontina|positivo|philishave|walita';
  const so = (l, tipos, marca) => {
    const outra = marca && new RegExp(`\\b(?!(?:${marca})\\b)(?:${OUTRAS_MARCAS})\\b`), propria = marca && new RegExp(`\\b(?:${marca})\\b`);
    const vende = (q) => { const b = semAcento(q); return !(outra && outra.test(b)) && (tipos.some((re) => re.test(b)) || !!(propria && propria.test(b))); };
    const busca = l.busca;
    return { ...l, so: true, tipos: tipos[0], vende: (q) => vende(entender(q)), busca: (q, exata) => (exata || vende(entender(q)) ? busca(q, exata) : '') };
  };
  // Palavra que tem página própria no site ("vestido" na Hering) volta sem produtos; a busca antiga da mesma loja traz.
  const vtex = (id, nome, host) => ({
    ...loja(id, nome, host, (q) => `/api/io/_v/api/intelligent-search/product_search/?query=${q}&count=40&page=1`, lerVtex, (q) => `/${q}?_q=${q}&map=ft`),
    outra: (url) => `https://${host}/api/catalog_system/pub/products/search?ft=${url.match(/query=([^&]*)/)[1]}&_from=0&_to=39`, soSeDesviar: true
  });
  const FERRAMENTA = /\b(furadeiras?|parafusadeiras?|serras?|esmerilhadeira|lixadeira|lixa|compressor|solda|soldar|inversora|martelete|rompedor|chaves?|alicate|martelo|marreta|trena|ferramentas?|gerador|motosserra|rocadeira|cortador de grama|aparador|soprador|podador|alta pressao|lavadora|motobomba|bomba|macaco|morsa|nivel|escada|pulverizador|betoneira|talha|guincho|paquimetro|multimetro|plaina|tupia|retifica|politriz|pistola|carrinho|broca|discos?|aspirador|cavalete|bancada|calibrador|torno|formao|serrote|arco de serra|talhadeira|estilete|epi|luvas?|botina|capacete|extensao|makita|bosch|dewalt|vonder|stihl|toyama|karcher|wap|tramontina|motor|picador|triturador|enxada|cortadora?)\b/;
  const ROUPA = /\b(camisetas?|camisas?|blusas?|calcas?|bermudas?|shorts?|vestidos?|saias?|moletom|moletons|jaquetas?|casacos?|cuecas?|calcinhas?|sutias?|pijamas?|meias?|polo|regatas?|body|legging|cardigan|sueter|cropped)\b|^roupas?\b/;
  const LOJAS = [
    // O Buscapé responde "não existe" para algumas buscas ("galaxy s23 ultra", "smartphone xiaomi"); com "preço" no fim, traz.
    { ...loja('buscape', 'Buscapé', 'www.buscape.com.br', (q) => '/busca/' + q.replace(/%20/g, '+'), lerBuscape), outra: (url) => url + '+pre%C3%A7o' },
    loja('amazon', 'Amazon', 'www.amazon.com.br', (q) => '/s?k=' + q, lerAmazon),
    loja('kabum', 'KaBuM!', 'www.kabum.com.br', (q) => '/busca/' + q.replace(/%20/g, '-'), lerKabum),
    loja('havan', 'Havan', 'www.havan.com.br', (q) => '/catalogsearch/result/?q=' + q, lerHavan),
    loja('bemol', 'Bemol', 'www.bemol.com.br', (q) => `/api/io/_v/api/intelligent-search/product_search/?query=${q}&count=40&page=1`, lerVtex, (q) => `/${q}?_q=${q}&map=ft`),
    loja('americanas', 'Americanas', 'www.americanas.com.br', (q) => `/api/catalog_system/pub/products/search?ft=${q}&_from=0&_to=49`, lerVtex, (q) => '/s?q=' + q),
    loja('colombo', 'Colombo', 'www.colombo.com.br', (q) => '/busca?q=' + q, lerColombo),
    loja('cea', 'C&A', 'www.cea.com.br', (q) => `/api/io/_v/api/intelligent-search/product_search/?query=${q}&count=40&page=1`, lerVtex, (q) => `/${q}?_q=${q}&map=ft`),
    loja('dafiti', 'Dafiti', 'www.dafiti.com.br', (q) => '/catalog/?q=' + q, lerDafiti),
    // "busca" vazia = a loja não vende esse tipo de produto; o app nem consulta.
    { ...loja('studioz', 'Studio Z', 'www.stz.com.br', (q) => '/busca?q=' + q, lerStz), busca: (q, exata) => paginaStz(exata ? q : entender(q)) },
    so(vtex('brastemp', 'Brastemp', 'www.brastemp.com.br'), [CASA_GRANDE], 'brastemp'),
    so(vtex('consul', 'Consul', 'www.consul.com.br'), [CASA_GRANDE], 'consul'),
    so(vtex('electrolux', 'Electrolux', 'loja.electrolux.com.br'), [CASA_GRANDE, CASA_PEQUENA], 'electrolux'),
    so(vtex('midea', 'Midea', 'www.midea.com.br'), [CASA_GRANDE, CASA_PEQUENA], 'midea|springer'),
    so(vtex('motorola', 'Motorola', 'www.motorola.com.br'), [/\b(celular|smartphone|moto [gex] ?\d*|motorola (edge|razr)|razr)\b/], 'motorola'),
    so(vtex('waz', 'Waz', 'www.waz.com.br'), [INFORMATICA]),
    so(loja('kalunga', 'Kalunga', 'www.kalunga.com.br', (q) => '/busca/1?q=' + q, lerKalunga), [INFORMATICA, /\b(cadernos?|papel|canetas?|canetinha|lapis|lapiseira|borracha|apontador|mochilas?|estojo|agenda|cartucho|toner|tinta|cadeiras?|mesas?|escrivaninha|tablet|calculadora|grampeador|fones?|cola|tesoura|arquivo|quadro|lousa|envelopes?|etiquetas?|pasta|fichario|estabilizador|cafeteira|ventilador|celular|smartphone|projetor|plastificadora|fragmentadora|livros?|brinquedo|jogo|marca ?-?texto|massinha|giz|guache|lancheira|garrafa|caixa de som|cabo|carregador)\b/]),
    so(loja('mobly', 'Mobly', 'www.mobly.com.br', (q) => '/catalog?q=' + q, lerMobly), [/\b(sofas?|poltronas?|puffs?|camas?|colchao|colchoes|guarda ?-?roupas?|roupeiro|comoda|mesas?|cadeiras?|racks?|painel|paineis|estante|escrivaninha|armarios?|cozinha|aparador|buffet|cristaleira|sapateira|criado ?-?mudo|cabeceira|beliche|berco|penteadeira|tapetes?|cortinas?|luminaria|abajur|espelhos?|banquetas?|bancos?|prateleiras?|quadros?|edredom|travesseiros?|cobre leito|lencol|gabinete|balcao|namoradeira|chaise|movel|moveis|varal)\b/]),
    so(vtex('telhanorte', 'Telhanorte', 'www.telhanorte.com.br'), [/\b(torneiras?|misturador|chuveiros?|duchas?|pisos?|porcelanato|revestimento|azulejo|pia|cuba|gabinete|vaso sanitario|assento|bacia|tintas?|verniz|argamassa|cimento|rejunte|portas?|janelas?|lampadas?|luminarias?|lustre|pendente|plafon|spot|fechaduras?|macaneta|telhas?|furadeira|parafusadeira|caixa d.? ?agua|bomba|tubo|cano|registro|fita led|refletor|tomadas?|interruptor|disjuntor|fios?|espelho|banheiro|ralo|sifao|mangueira|escada|churrasqueira|cooktop|coifa|ventilador de teto|rodape|papel de parede|trena|martelo|serra|varal|manta|impermeabilizante|aquecedor)\b/]),
    so(loja('mecanico', 'Loja do Mecânico', 'www.lojadomecanico.com.br', (q) => '/busca?q=' + q, lerMecanico), [FERRAMENTA]),
    // A página da Dutra vem em outra codificação de letras (ISO-8859-1).
    so({ ...loja('dutra', 'Dutra Máquinas', 'www.dutramaquinas.com.br', (q) => '/busca?q=' + q, lerDutra), latin: true }, [FERRAMENTA]),
    so(loja('decathlon', 'Decathlon', 'www.decathlon.com.br', (q) => '/pesquisa?q=' + q, lerDecathlon), [ROUPA, /\b(barracas?|camping|acampar|acampamento|bicicletas?|bikes?|tenis|chuteiras?|bolas?|halter(es)?|pesos?|anilhas?|caneleiras?|colchonete|colchao inflavel|saco de dormir|mochilas?|esteira|eliptico|pranchas?|natacao|oculos|maio|sunga|biquini|corrida|patins|skate|patinete|raquete|caiaque|remo|luvas?|capacete|garrafa|squeeze|academia|musculacao|yoga|pilates|colete|pesca|molinete|snorkel|nadadeira|lanterna|trilha|futebol|volei|basquete|boxe|muay thai|corda de pular|slackline|rede|cadeira de praia|guarda sol|gazebo|fitness)\b/]),
    so(vtex('hering', 'Hering', 'www.hering.com.br'), [ROUPA]),
    so(vtex('cobasi', 'Cobasi', 'www.cobasi.com.br'), [/\b(pet|pets|racao|racoes|cachorros?|cao|caes|gatos?|felino|canino|passaros?|aquarios?|peixes?|petiscos?|areia|antipulgas|coleira|casinha|arranhador|comedouro|bebedouro|hamster|coelhos?|jardim|jardinagem|terra|vasos?|plantas?|adubo|sementes?|regador|mangueira|piscina|cloro|tapete higienico|simparic|bravecto|nexgard|whiskas|pedigree|golden|premier)\b/]),
    so(loja('epoca', 'Época Cosméticos', 'www.epocacosmeticos.com.br', (q) => `/api/catalog_system/pub/products/search?ft=${q}&_from=0&_to=49`, lerVtex, (q) => '/pesquisa?q=' + q), [/\b(perfumes?|colonia|deo|desodorantes?|shampoos?|xampu|condicionador|cremes?|hidratantes?|protetor solar|maquiagem|batom|base|corretivo|blush|rimel|mascara|serum|sabonetes?|secador|chapinha|prancha|escova|babyliss|modelador|barbeador|depilador|esmalte|oleo|tonico|leave ?-?in|po compacto|paleta|sombra|delineador|body splash|eudora|boticario|natura|nivea|loreal|vult|ruby rose)\b/])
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
  ].map((a) => loja(...a)).concat([
    so(loja('petz', 'Petz', 'www.petz.com.br', (q) => '/busca?q=' + q), [LOJAS.find((l) => l.id === 'cobasi').tipos]),
    so(loja('petlove', 'Petlove', 'www.petlove.com.br', (q) => '/busca?q=' + q), [LOJAS.find((l) => l.id === 'cobasi').tipos]),
    so(loja('drogaraia', 'Droga Raia', 'www.drogaraia.com.br', (q) => '/search?w=' + q), [LOJAS.find((l) => l.id === 'epoca').tipos]),
    so(loja('philco', 'Philco', 'www.philco.com.br', (q) => `/${q}?_q=${q}&map=ft`), [CASA_GRANDE, CASA_PEQUENA, /\b(tv|televisao|caixa de som|secador)\b/], 'philco'),
    so(loja('britania', 'Britânia', 'www.britania.com.br', (q) => `/${q}?_q=${q}&map=ft`), [CASA_GRANDE, CASA_PEQUENA], 'britania')
  ]);
  // Lojas de informática vêm na frente quando a busca é disso.
  for (const l of ATALHOS) if (l.id === 'pichau' || l.id === 'terabyte') l.vende = (q) => INFORMATICA.test(semAcento(entender(q)));
  // Os atalhos que servem para esta busca: primeiro os do ramo, e os especializados só quando vendem o produto.
  const atalhosDe = (q) => { const v = ATALHOS.filter((l) => l.vende && l.vende(q)); return [...v, ...ATALHOS.filter((l) => !v.includes(l) && !l.so)]; };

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
    return loja.ler === lerVtex || loja.ler === lerKalunga || (loja.id === 'decathlon' && html.includes('src-pages-pesquisa')) || (loja.id === 'studioz' && html.includes('linx-hotsite-raw-data'))
      || (loja.id === 'dafiti' && html.includes('__PRELOADED_STATE__')) || /n[ãa]o encontramos|sem resultado|nenhum resultado|produto indispon[ií]vel/i.test(html)
      || (loja.id === 'kabum' && /"searchTermWithoutHyphen"|"catalogServer"/.test(html.replace(/\\"/g, '"')));
  }

  const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'e', 'o', 'a', 'em', 'por', 'um', 'uma', 'que', 'ate']);
  const palavras = (s) => semAcento(s).split(/[^a-z0-9]+/).filter((p) => p && !VAZIAS.has(p));
  const ACESSORIO = /^(pressurizador|capa|capinha|case|pelicula|suporte|cabo|carregador|adesivo|kit (com )?(\d+ )?(capa|capinha|pelicula|lente|cabo|carregador|bateria|display)s?|forma|formas|tapete|controle|pulseira|refil|peca|cesto|bolsa|protetor|manual|armario|emblema|borracha|kit reparo|mochila|mesa|escrivaninha|prateleira|limpa|limpar|limpador|brinquedo|maleta|rack|painel|estante|antena|conversor|receptor|luminaria|moldura)\b/;

  /* Nomes diferentes para o mesmo produto. "re" acha qualquer um deles (sem acento, minúsculo); "loja" é o nome que
     traz mais resultado nas lojas; "nao" é o que usa o nome mas é outra coisa. Produto novo com dois nomes: uma linha aqui. */
  const NOMES = [
    { id: 'tvbox', loja: 'tv box', re: /\b(tv ?box|box tv|tv stick)\b/, titulo: /\b(fire ?tv|chromecast|roku (express|streaming)|streaming stick)\b/ },
    { id: 'tv', loja: 'smart tv', re: /\b(smart ?tvs?|smartv|televis(ao|oes|or|ores)|tvs?)\b/, nao: /\b(stick|tv ?box|transforma)\b/ },
    { id: 'geladeira', loja: 'geladeira', re: /\b(geladeiras?|refrigerador(es|a)?)\b/ },
    { id: 'celular', loja: 'smartphone', re: /\b(telefones? celular(es)?|celular(es)?|smart ?(ph|f)ones?)\b/ },
    { id: 'airfryer', loja: 'air fryer', re: /\b(air ?fr[iy]er|fritadeiras? (eletrica )?sem oleo|fritadeiras? eletricas?)\b/ },
    { id: 'notebook', loja: 'notebook', re: /\b(note ?books?|laptops?|computador portatil)\b/ },
    { id: 'lavaloucas', loja: 'lava loucas', re: /\b((maquina de lavar|lavadora de|lava) ?loucas?)\b/ },
    { id: 'pressao', loja: 'lavadora de alta pressao', re: /\b(lavadoras? (de )?(alta )?pressao|lava ?jatos?)\b/, titulo: /\blavadora.*\bpressao\b/ },
    { id: 'lavadora', loja: 'maquina de lavar', re: /\b(maquinas? de lavar( roupas?)?(?! ?louca)|lava ?roupas?|lavadoras? de roupas?)\b/, titulo: /\blavadoras?\b(?!.*(pressao|louca|piso))/, nao: /\b(tanquinhos?|semiautomatic[ao]s?|centrifugas?)\b/ },
    // Só "lavadora" pode ser qualquer uma: traz todas e o app mostra as opções em cima.
    { id: 'lavatudo', loja: 'lavadora', re: /\blavadoras?\b/, titulo: /\b(maquinas? de lavar|lava ?(roupa|louca|jato)s?)\b/, nao: /\b(tanquinhos?|semiautomatic[ao]s?|centrifugas?)\b/ },
    // "Jogo de facas", "conjunto de facas" e "kit de facas" são o mesmo.
    { id: 'conjunto', re: /\b(jogos?|conjuntos?|kits?) (?:de )?(?=(panela|prato|copo|xicara|faca|taca|talhere|ferramenta|chave|pote|toalha|soquete|broca)s?\b)/, titulo: /\b(jogos?|conjuntos?|kits?)\b/, nao: /\bmedidor(as|es)?\b/ },
    { id: 'pao', loja: 'panificadora', re: /\b(panificadoras?|maquinas? de (fazer )?pao)\b/ },
    { id: 'glicose', loja: 'medidor de glicose', re: /\b(glicosimetros?|(medidor(es)?|monitor(es)?|aparelhos?|kits?) (de |para )?(medir )?(glic(ose|emia)|diabetes))\b/, titulo: /\b(medidor|monitor|aparelho)\b.*\bglic(ose|emia)\b/ },
    { id: 'escorredor', re: /\bescorredor(es)? de (loucas?|pratos?)\b/ },
    { id: 'garrafacafe', loja: 'garrafa termica', re: /\bgarrafas? (de|para) cafe\b/, titulo: /\bgarrafas? termicas?\b/ },
    { id: 'fio', loja: 'cabo flexivel', re: /(?<!\b(?:sem|com) )\b(fios?|cabos?) (eletricos?|flexive(l|is))\b/, titulo: /\b(fios?|cabos?)( eletricos?)? (flex|paralel)/ },
    { id: 'chuveiro', re: /\bchuveiros?\b/, titulo: /\bduchas?\b(?! (higienica|manual))/, nao: /^(resistencia|registro|refil|kit reparo)|\bbrinquedo\b/ },
    { id: 'futsal', loja: 'chuteira futsal', re: /\b(tenis|chuteiras?) (de |para )?futsal\b/, titulo: /\b(tenis|chuteiras?)\b.*\bfutsal\b/ },
    { id: 'aparador', loja: 'aparador de pelos', re: /\b(aparador(es)?|barbeador(es)?) (de |para )?(barbas?|pelos?)\b/, titulo: /\baparador(es)?\b.*\b(barbas?|pelos?)\b|\b(barbas?|pelos?)\b.*\baparador(es)?\b/ },
    { id: 'roupabebe', loja: 'roupa de bebe', re: /\b(roup(a|inha)s?) (de |para )?bebes?\b/, titulo: /\b(body|bodies|macac(ao|oes)|conjuntos?|mijao|culote|saida de maternidade|pijamas?)\b.*\b(bebes?|recem nascido|rn)\b|\bbebes?\b.*\b(body|macac(ao|oes))\b/ },
    { id: 'processaalim', loja: 'processador', re: /\b(multi)?processador(es)?(?= (de alimentos?|philco|mondial|oster|arno|britania|walita|philips|electrolux|cadence)\b)/, titulo: /\b(multi)?processador(es)?\b/ },
    { id: 'waffle', loja: 'maquina de waffle', re: /\b(waffleiras?|maquinas? (de|para) (fazer )?waffles?)\b/, titulo: /\bwaffles?\b.*\bmaquina\b|\bmaquina\b.*\bwaffles?\b/ },
    { id: 'sorvete', loja: 'sorveteira', re: /\b(sorveteiras?|maquinas? de (fazer )?sorvetes?)\b/ },
    { id: 'jantar', loja: 'aparelho de jantar', re: /\b(aparelhos?|jogos?) de jantar\b/, nao: /\b(cadeiras?|mesas?)\b/ },
    // Camisa de time ou de marca: metade dos anúncios diz "camiseta". "Camisa social" continua sendo camisa.
    { id: 'camisa', re: /\bcamisas?\b(?=.* (flamengo|corinthians|palmeiras|vasco|sao paulo|santos|gremio|internacional|cruzeiro|atletico|botafogo|fluminense|bahia|brasil|selecao|time|futebol|nike|adidas|puma)\b)/, titulo: /\bcamis(a|eta)s?\b/ },
    { id: 'perfume', loja: 'perfume', re: /\bperfumes?\b/, titulo: /\bcolonias?\b|\beau de\b|\bed[pt]\b/ },
    { id: 'capa', re: /\b(capinhas?|capas?|cases?)\b/ },
    { id: 'ar', loja: 'ar condicionado', re: /\b(ar(es)? condicionados?|condicionador de ar|central de ar)\b/, titulo: /\bsplit\b/ },
    { id: 'microondas', loja: 'micro-ondas', re: /\b((forno (de )?)?micro ?ondas?)\b/ },
    { id: 'fone', loja: 'fone de ouvido', re: /\b(fones?( de ouvidos?)?|headphones?|headsets?|earphones?|earbuds?)\b/, titulo: /\bairpods\b/ },
    { id: 'caixasom', loja: 'caixa de som', re: /\b((caixas?|caixinhas?) de som)\b/ },
    { id: 'roupeiro', loja: 'guarda roupa', re: /\b(guarda ?roupas?|roupeiros?)\b/ },
    { id: 'videogame', loja: 'console', re: /\b(video ?games?|consoles?)\b/ },
    { id: 'smartwatch', loja: 'smartwatch', re: /\b(smart ?watch(es)?|relogios? inteligentes?)\b/ },
    { id: 'bicicleta', loja: 'bicicleta', re: /\b(bicicletas?|bikes?)\b/ },
    { id: 'pendrive', loja: 'pen drive', re: /\b(pen ?drives?)\b/ },
    { id: 'chapinha', loja: 'chapinha', re: /\b(chapinhas?|piastras?|pranchas? (de cabelo|alisadora|modeladora))\b/ },
    { id: 'ps5', loja: 'playstation 5', re: /\b(ps ?5|play ?station ?5)\b/ },
    { id: 'ps4', loja: 'playstation 4', re: /\b(ps ?4|play ?station ?4)\b/ },
    { id: 'powerbank', loja: 'carregador portatil', re: /\b(power ?banks?|carregador(es)? portat(il|eis)|baterias? (portatil|externa))\b/ },
    { id: 'sanduicheira', loja: 'sanduicheira', re: /\b(sanduicheiras?|misteiras?)\b/ },
    { id: 'barbeador', loja: 'barbeador', re: /\b(barbeador(es)?|(maquinas?|aparelhos?) de barbear)\b/ },
    { id: 'nebulizador', loja: 'nebulizador', re: /\b(nebulizador(es)?|inalador(es)?)\b/ },
    { id: 'vaso', loja: 'vaso sanitario', re: /\b(vasos? sanitarios?|privadas?|bacias? sanitarias?)\b/ },
    { id: 'esmerilhadeira', loja: 'esmerilhadeira', re: /\b(esmerilhadeiras?|lixadeiras? angular(es)?)\b/ },
    { id: 'arterial', loja: 'medidor de pressao', re: /\b((medidor|aparelho|monitor|aferidor)(es)? (digital )?(de )?(medir )?pressao( arterial)?)\b/, titulo: /\bpressao arterial\b/ },
    { id: 'cadeirinha', loja: 'cadeirinha para carro', re: /\b(cadeirinhas? (de |para )?(bebe )?(de |para )?(carro|auto)|bebe ?conforto|cadeiras? (para |de )?(auto|carro))\b/, titulo: /\b(cadeir(a|inha)s?.*\b(auto|carros?|isofix)|dispositivo de retencao)\b/ },
    { id: 'projetor', loja: 'projetor', re: /\b(projetor(es)?|data ?shows?|retroprojetor(es)?)\b/ },
    { id: 'coluna', loja: 'ventilador de coluna', re: /\b(ventilador(es)? (de )?(coluna|pedestal|pe))\b/, titulo: /\bventilador\b.*\b(coluna|pedestal)\b/ },
    { id: 'edredom', loja: 'edredom', re: /\bedred(om|on|ons)\b/ },
    { id: 'cobertor', loja: 'cobertor', re: /\b(cobertor(es)?|cobertas?)\b/ },
    { id: 'halter', loja: 'halteres', re: /\b(halter(es)?|pesos? (de |para )?(academia|musculacao))\b/ },
    { id: 'sulfite', loja: 'papel sulfite a4', re: /\b(papel( sulfite)? a4|folhas? a4|resmas?( de papel)?( a4)?|papel sulfite)\b/, titulo: /\b(sulfite|papel.* a4)\b/ },
    { id: 'fechadura', loja: 'fechadura digital', re: /\b(fechaduras? (digital|digitais|eletronicas?|inteligentes?|biometricas?))\b/ },
    { id: 'camera', loja: 'camera de seguranca', re: /\b(cameras? (de )?(seguranca|vigilancia|monitoramento|ip|wifi))\b/, titulo: /\bcamera\b.*\b(seguranca|vigilancia|monitoramento|ip|wi ?fi)\b/ },
    { id: 'escritorio', loja: 'cadeira de escritorio', re: /\b(cadeiras? (de |para )?(escritorio|computador))\b/, titulo: /\bcadeira\b.*\bescritorio\b/ },
    { id: 'escrivaninha', loja: 'escrivaninha', re: /\b(escrivaninhas?|mesas? (de |para )?(escritorio|computador|estudos?))\b/, titulo: /\bmesa\b.*\b(escritorio|computador|estudos?)\b/ },
    { id: 'computador', loja: 'computador', re: /\b(computador(es)?|desktop|pc(?= (gamer|completo|de mesa)|$))\b/, titulo: /\b(pc|mini pc)\b/, nao: /^(kit )?(mesa|escrivaninha|cadeira|memoria|antena|controle|camera|microfone|hd|ssd|bateria|capa|bolsa|lego|game|caixa de som|gabinete|suporte|mouse|teclado|monitor|headset|fone|webcam|placa|fonte|cooler|cabo|adaptador|jogo|estante)\b/ },
    { id: 'velotrol', loja: 'triciclo infantil', re: /\b(velotrol|velocipedes?|totocas?|motocas?|triciclos? infantil)\b/, titulo: /\btriciclo\b/ },
    { id: 'galocha', loja: 'bota de borracha', re: /\b(botas? de borracha|galochas?|botas? sete leguas)\b/ },
    { id: 'botina', loja: 'botina de seguranca', re: /\b(bot(a|ina)s? de (seguranca|trabalho)|botinas?)\b/, titulo: /\bbota\b.*\b(seguranca|epi|bico)\b/ },
    { id: 'cortar', loja: 'maquina de cortar cabelo', re: /\b(maquin(a|inha)s? (de |para )?(cortar |corte de |corta )?cabelos?)\b/, titulo: /\b(maquina.*(cabelo|corte)|aparador.*cabelo)\b/ },
    { id: 'duplex', loja: 'duplex', re: /\b(duplex|(2|duas) portas)\b/ },
    { id: 'motosserra', loja: 'motosserra', re: /\b(moto ?ss?erras?)\b/ }
  ];
  /* Modelo de celular: "galaxy s23 ultra" é o celular mesmo sem a palavra "smartphone". Vale para a busca e para o título.
     Antes do modelo só pode vir marca ou "usado"; se vier "película", "bateria", "compatível com"... é acessório. */
  const MODELO = /\b(galaxy (?:[asmfz]|note|xcover) ?\d+[a-z]*|galaxy z (?:flip|fold)|(?:samsung )(?:[asmf]\d{2}[a-z]*|note ?\d+)|s2\d (?:ultra|plus|fe)|iphone(?: (?:\d+[a-z]*|x[rs]?|se|air))?|moto(?:rola)? (?:[ge] ?\d+[a-z]*|edge|razr)|redmi (?:note ?)?\d+[a-z]*|redmi [ak]\d+[a-z]*|poco [xfmc] ?\d+[a-z]*|realme (?:note )?[cgx]?\d+[a-z]*|xiaomi \d{2}[a-z]*|zenfone \d+)\b/;
  const ANTES_MODELO = /^((samsung|galaxy|apple|motorola|xiaomi|asus|smart ?phones?|celular(es)?|telefones?|aparelho|usado|seminovo|recondicionado|vitrine|open box|novo|original|oficial|lacrado|de|5g|4g)( |$))*$/;
  const DEPOIS_MODELO = /^ ?(((pro|plus|ultra|max|mini|fe|lite|neo|5g|4g) )*)(capas?|capinhas?|cases?|peliculas?|carregador(es)?|cabos?|displays?|frontal|tampa|lentes?|bateria(?! \d)|suporte|tela (frontal|original|display|touch))\b/;
  const VERSOES = ['ultra', 'plus', 'pro', 'max', 'mini', 'fe', 'lite', 'neo', 'edge', 'e', 'fusion', 'turbo', 'power', 'play'];
  // Devolve as versões ("ultra", "plus", "fe"...) se o texto é de um celular desses, ou null.
  const celularDe = lembrar((texto) => {
    const s = arrumar(String(texto).replace(/(\d)\+(?!\d)/g, '$1 plus ')), m = s.match(MODELO);
    if (!m || !ANTES_MODELO.test(s.slice(0, m.index))) return null;
    const resto = s.slice(m.index + m[0].length);
    if (DEPOIS_MODELO.test(resto)) return null;
    const v = [];
    if (/\d(e|fe)$/.test(m[0])) v.push(m[0].match(/\d(e|fe)$/)[1]);
    for (const x of m[0].split(' ').slice(1)) if (VERSOES.includes(x)) v.push(x);
    for (const x of resto.trim().split(' ')) { if (VERSOES.includes(x)) v.push(x); else if (!/^(5g|4g|\d{2})$/.test(x)) break; }
    return v;
  });

  // Tira acento e escreve as medidas de um jeito só: 50", 50'' e "50 polegadas" → 50pol; "12.000 BTUs" → 12000btu; "3,5 litros" → 3d5l.
  function arrumar(s) {
    return semAcento(s).replace(/(\d)\s*("|''|[″”“¨]|´´|``|'(?!\w))/g, '$1pol ').replace(/(\d)\s*(?:polegadas?|pol[a-z]{0,6})\b/g, '$1pol')
      .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2').replace(/(\d)[.,]0+(?=\s*(litros?|lts?|l|kgs?|quilos?|ah)\b)/g, '$1').replace(/(\d)[.,](\d{1,2})(?!\d)/g, '$1d$2')
      .replace(/(\d)\s*(?:litros?|lts?|l)\b/g, '$1l').replace(/(\d)\s*(?:quilos?|kilos?|kgs?)\b/g, '$1kg').replace(/(\d)\s*btus?(\/h)?\b/g, '$1btu')
      .replace(/(\d)\s*(gb|tb|ml|w|v|hz|cm|ah)\b/g, '$1$2').replace(/(\d) un\b/g, '$1 unidades').replace(/(?<!fralda.*)(\d\d) (?:g|gr|gramas)\b/g, '$1g').replace(/\bwatts?\b/g, 'w').replace(/(\d) w\b/g, '$1w').replace(/[^a-z0-9/]+/g, ' ')
      // Escritas diferentes da mesma coisa: "espresso", "gaming", "tricot", "D 33", "05 gav".
      .replace(/\bespress[oa]\b/g, 'expresso').replace(/\bgaming\b/g, 'gamer').replace(/\btricot\b/g, 'trico').replace(/\bcrochet\b/g, 'croche')
      .replace(/\bd ?agua\b/g, 'agua').replace(/\bd (?=\d\d\b(?! ?cm))/g, 'd').replace(/\bgav\b/g, 'gavetas').replace(/\b0(?=\d (portas?|gavetas?|bocas?|pecas?|lugares)\b)/g, '')
      .replace(/\bps ?([2-5])\b/g, 'playstation $1').replace(/\bl o l\b/g, 'lol').replace(/\bcoca cola\b/g, 'cocacola')
      .replace(/\b(dois|duas|tres|quatro|cinco|seis)(?= (portas|gavetas|bocas|lugares|pecas|cadeiras)\b)/g, (n) => ({ dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6 }[n]))
      .replace(/\b(mes|garraf|panel|caix)inha\b/g, '$1a').replace(/\bnasal\b/g, 'nariz')
      .replace(/\b(mickey|minnie) mouse\b/g, '$1') // estampa do Mickey Mouse não é mouse
      .replace(/\b(?:(?:motorola|moto) )*(edge|razr)\b/g, (m, w, i, t) => (/(galaxy|samsung|s\d+) $/.test(t.slice(0, i)) ? m : 'motorola moto ' + w))
      .replace(/\b(usb )?type c\b|\busb ?c\b|\btipo c\b/g, 'usb tipo c').replace(/\busb (?=usb tipo c)/g, '')
      .replace(/\bcarregador(es)? portat(il|eis)\b/g, 'powerbank').replace(/\bpowerbank (?=power ?bank)/g, '').replace(/(\d) mah\b/g, '$1mah')
      // "3 metros", "3 mts" e "3,00 m"; "2,00 x 3,00" e "2x3".
      .replace(/(\d+)d0+(?=( ?m)?( |$)| ?m? ?x)/g, '$1').replace(/(\dd\d+) ?(?:metros?|mts?|m)\b/g, '$1').replace(/(\d) ?(?:metros?|mts?|m)\b(?!\/)/g, '$1m').replace(/\b(\d(?:d\d+)?)m? ?x ?(\d(?:d\d+)?)m?\b(?! ?(?:degraus|pecas|un))/g, '$1x$2')
      .replace(/(\d) ?cm ?x ?(\d+(?:d\d+)?) ?(m|mts?|metros?)\b/g, '$1cm $2m').replace(/(\d) ?amperes?\b/g, '$1ah').replace(/(\d) ?m ?x ?(?=\d+ ?mm\b)/g, '$1m ')
      .replace(/(\d)(?:cm)? x (?=\d[\dxd ]*(?:cm )?[\dxd ]*cm\b)/g, '$1x').replace(/(\d)cm(?=x\d)/g, '$1')
      .replace(/\bsemi (?=automatic)/g, 'semi').replace(/\b(wi) (?=fi\b)|\b(no) (?=break\b)/g, '$1$2') // "semi automática" não é automática
      // "Flip7" e "Flip 7", "Note14" e "Note 14" são o mesmo; "Galaxy A 56" é o A56.
      .replace(/\b(iphone|redmi|note|flip|fold|watch|buds|charge|corre|realme|partybox|vivobook|ideapad)(?=\d)/g, '$1 ')
      .replace(/\b((?:galaxy|moto|poco|samsung) )([a-z]) (?=\d{1,3}\b)/g, '$1$2').trim();
  }
  // Diferença de no máximo uma letra (trocada, a mais ou a menos).
  function quaseIgual(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
  }
  // A busca virada em partes: '=tv' é o produto (com qualquer nome), o resto são palavras e medidas.
  // Guarda o que já calculou: a lista é refeita várias vezes enquanto as lojas respondem.
  function lembrar(f) {
    const m = new Map();
    return (x) => { if (!m.has(x)) { if (m.size > 3000) m.clear(); m.set(x, f(x)); } return m.get(x); };
  }
  const partes = lembrar((busca) => {
    let s = arrumar(busca);
    if (/^(tela )?(de )?\d+(d\d+)?pol$/.test(s)) s = 'tv ' + s; // só o tamanho em polegadas: é TV
    // Cada nome vira a sua marca; as marcas ficam separadas para um grupo não mexer no nome de outro.
    const achados = [];
    NOMES.forEach((n) => { s = s.replace(new RegExp(n.re.source, 'g'), () => { achados.push('=' + n.id); return ` #${achados.length - 1}# `; }); });
    let l = s.replace(/#(\d+)#/g, (_, i) => achados[i]).split(/[^a-z0-9=]+/).filter((p) => p && !VAZIAS.has(p));
    if (l.length > 1 && l[0] === '=conjunto') l.push(l.shift()); // o produto é a faca, não o conjunto
    // Modelo de celular: a marca não precisa estar no título ("Samsung S23 Ultra" e "Galaxy S23 Ultra" são o mesmo).
    if (celularDe(busca)) l = ['=celular', ...l.filter((p) => !/^(=celular|samsung|galaxy|apple|motorola|xiaomi)$/.test(p) || (p === 'xiaomi' && /\bxiaomi \d/.test(arrumar(busca))))];
    // "Console Xbox Series S": os anúncios quase nunca escrevem "console".
    if (l.length > 1 && l.some((x) => /^(xbox|=ps[45]|nintendo|playstation)$/.test(x))) l = l.filter((x) => x !== '=videogame');
    // Máquina de lavar automática: os anúncios quase nunca dizem "automática" (as outras são "semiautomática" ou tanquinho).
    if (l.includes('=lavadora') || l.includes('=lavatudo')) l = l.filter((x) => !/^automatic[ao]s?$/.test(x));
    if (l[0] === '=powerbank') l = l.filter((x) => !/^portat(il|eis)$/.test(x)); // todo power bank é portátil
    return [...new Set(l)];
  });
  const partesTitulo = lembrar((titulo) => {
    const s = arrumar(String(titulo).replace(/(\d)\+(?!\d)/g, '$1 plus '));
    return [...palavras(s), ...NOMES.filter((n) => n.re.test(s) || (n.titulo && n.titulo.test(s)) || (n.id === 'celular' && celularDe(titulo))).map((n) => '=' + n.id)];
  });
  /* TV num tamanho que quase ninguém vende (80 polegadas): devolve os tamanhos comuns logo abaixo e acima (75 e 85). */
  const TVS = [24, 32, 40, 43, 50, 55, 65, 75, 85, 98], TVS_RARAS = [42, 48, 58, 60, 70, 77, 83, 86, 100, 115];
  function tamanhoTv(ps) {
    if (ps[0] !== '=tv') return null;
    const n = ps.slice(1).map((p) => (p.match(/^(\d{2,3})(pol)?$/) || [])[1]).find((x) => x >= 19 && x <= 130);
    if (!n) return null;
    const t = +n, vizinhos = [TVS.filter((x) => x < t).pop(), TVS.find((x) => x > t)].filter(Boolean);
    return { t, vizinhos, vende: TVS.includes(t) || TVS_RARAS.includes(t) };
  }
  // Outras buscas para fazer junto, quando o tamanho pedido não é vendido.
  function buscasPerto(busca) {
    const x = tamanhoTv(partes(busca));
    return !x || x.vende ? [] : x.vizinhos.map((v) => arrumar(busca).replace(new RegExp('\\b' + x.t + '(pol)?\\b'), v + ' polegadas').replace(/\bde (?=\d)/, ''));
  }
  // Tamanho escrito no título. Sem "polegadas", vale o primeiro número que é tamanho de TV, também no começo do modelo
  // (75PUG7231/78 é de 75; o 78 do fim é código da Philips).
  const tamanhoNoTitulo = (titulo) => {
    const s = arrumar(titulo), m = s.match(/\b(\d{2,3})(?:d\d+)?pol\b/);
    return m ? +m[1] : (s.match(/\b\d{2,3}(?=[a-z]|\b)/g) || []).map(Number).find((x) => TVS.includes(x) || TVS_RARAS.includes(x)) || 0;
  };

  // O que vai para a loja: "televisão 50 polegadas" → "smart tv 50", que é como elas cadastram.
  function paraLoja(busca) {
    const l = partes(busca), n = l[0] && NOMES.find((x) => '=' + x.id === l[0]);
    if (!n || !n.loja) return String(busca).trim();
    let s = arrumar(busca);
    if (n.id === 'celular' && !n.re.test(s)) return 'smartphone ' + s;
    if (n.id === 'tv') s = s.replace(/(\d)pol\b/g, '$1').replace(/\bde (?=\d)/, '');
    s = s.replace(/(\d)d(\d)/g, '$1,$2').replace(/(\d)pol\b/g, '$1 polegadas').replace(/(\d)btu\b/g, '$1 btus');
    return (n.re.test(s) ? s.replace(n.re, n.loja) : n.loja + ' ' + s).replace(/\s+/g, ' ').replace(/\b([a-z]+) \1\b/g, '$1').trim();
  }

  function temParte(lista, junto, p, solto) {
    if (p[0] === '=' || p.length === 1 && /[a-z]/.test(p)) return lista.includes(p) || (/^[gex]$/.test(p) && lista.some((x) => /^(moto|poco)$/.test(x)) && lista.some((x) => x[0] === p && /^.\d/.test(x))); // o "s" de "Series S" é só o S; "moto g" é qualquer Moto G
    // "50 polegadas" vale para 50", "50 pol" e para o "50" sozinho.
    if (/pol$/.test(p) && /^\d/.test(p)) return lista.includes(p) || (lista.includes(p.slice(0, -3)) && !lista.some((t) => /^\d{2,3}pol$/.test(t))); // a de 55" com "24" no código não é de 24
    // "automotiva" vale para "automotivo", "elétrica" para "elétrico"...
    if (p.length >= 7 && /(iv|ic|at|os)[oa]s?$/.test(p)) { const r = p.replace(/[oa]s?$/, ''); if (lista.some((t) => t.startsWith(r) && t.length <= r.length + 2)) return true; }
    if (/^\d{3,4}$/.test(p) && lista.some((t) => t.length === p.length + 1 && t.endsWith(p) && /^[a-z]/.test(t))) return true; // tinta "544" é a "T544"
    if (/^\d+$/.test(p)) return lista.some((t) => new RegExp('^' + p + '(d\\d+)?[a-z]*$').test(t));
    if (p === 'agua' && lista.includes('bomba') && lista.includes('submersa')) return true; // toda bomba submersa é de água
    if (/^usad[oa]$/.test(p)) return lista.some((t) => /^(usad|seminov|recondicionad)[oa]s?$/.test(t));
    if (/^desodorantes?$/.test(p) && lista.includes('antitranspirante')) return true;
    if (/^massinhas?$/.test(p) && lista.includes('massa') && lista.includes('modelar')) return true;
    if (p === 'moto' && lista.some((t) => /^motocicletas?$/.test(t))) return true;
    if (/^pequen[oa]s?$/.test(p) && lista.some((t) => /^(mini|compact[oa]s?)$/.test(t))) return true;
    if (/^(cachorr[oa]|cao)s?$|^caes$/.test(p) && lista.some((t) => /^(cachorr[oa]s?|cao|caes)$/.test(t))) return true;
    if (/^galao$/.test(p) && lista.includes('garrafao')) return true;
    if (p === 'jogo' && lista.some((t) => /^(playstation|xbox|nintendo|switch|ps[2-5])$/.test(t)) && !lista.some((t) => /^(consoles?|controles?|lego|gb)$/.test(t))) return true; // "Mario Kart World - Nintendo Switch"
    if (/^rodinhas?$/.test(p) && lista.includes('rodas')) return true;
    if (p === 'motor' && lista.some((t) => /^\d+w\d+$/.test(t))) return true; // óleo 20w50 é de motor
    if (/^(automotiv[oa]|veicular)s?$/.test(p) && lista.some((t) => /^(automotiv[oa]s?|veicular(es)?|carros?)$/.test(t))) return true;
    // "Tapete 180 cm" é o de 150x180cm (ou 1,50x1,80m); "desodorante 50ml" é também o "2x50ml".
    const md = p.match(/^(\d+(?:d\d+)?)(cm|m|ml|g|kg|l|w)?$/);
    if (md && (md[2] || /^\dd\d/.test(p))) {
      const em = (v, u) => numero(v) * (u === 'm' ? 100 : 1), alvo = em(md[1], md[2] || 'm'), comp = !md[2] || /m$/.test(md[2]) && md[2] !== 'ml';
      if (lista.some((t) => {
        const x = t.match(/^((?:\d+(?:d\d+)?x)+\d+(?:d\d+)?)(cm|m|ml|g|kg|l|w)?$/); if (!x) return false;
        const ns = x[1].split('x'), u = x[2] || (ns.some((n) => numero(n) > 15) ? 'cm' : 'm');
        if (comp && !x[2] && lista.some((y) => /^\d+m$/.test(y))) return false; // "extensão 3x0,75 10m" é de 10 metros
        return comp ? /^c?m$/.test(u) && ns.some((n) => Math.abs(em(n, !x[2] && /^\dd\d/.test(n) ? 'm' : u) - alvo) < 0.01) : u === md[2] && ns.includes(md[1]);
      })) return true;
    }
    // "2x3" e "200x300cm" são o mesmo tapete.
    if (/^\d(d\d+)?x\d(d\d+)?$/.test(p) && lista.includes(p.split('x').map((v) => Math.round(numero(v) * 100)).join('x') + 'cm')) return true;
    // "180cm" e "1,80 m" são a mesma medida.
    if (/^\dd\d{1,2}m?$/.test(p) && lista.includes(Math.round(numero(p) * 100) + 'cm')) return true;
    if (/^[1-9]\d\dcm$/.test(p)) { const m = p[0] + 'd' + p.slice(1, 3); return lista.some((t) => t === p || t === m || t === m + 'm' || t === m.replace(/0$/, '') + 'm'); }
    if (/^\d+g$/.test(p)) return lista.includes(p); // "4g" não é 4gb
    if (/^\d+(d\d+)?(l|kg|btu|gb|tb|ml|w|v|hz|cm|ah|mah|m)$/.test(p)) return lista.includes(p);
    // Os anúncios quase nunca escrevem "pequeno": dizem mini ou compacto. Epson e HP chamam a impressora só de "multifuncional".
    if (/^pequen[oa]s?$/.test(p) && lista.some((t) => /^(mini|compact[oa]s?|pequen[oa]s?)$/.test(t))) return true;
    if (/^impressoras?$/.test(p) && lista.includes('multifuncional') && lista.some((t) => /^(epson|hp|canon|brother|ecotank|laserjet|deskjet)$/.test(t))) return true;
    // "feminino" vale para "feminina", "preto" para "preta"...
    const cor = /^(feminin|masculin|pret|branc|vermelh|amarel|rox)[oa]s?$/.test(p);
    const raiz = cor ? p.replace(/[oa]s?$/, '') : p.length > 3 ? p.replace(/s$/, '') : p;
    // Modelo pode continuar ("brm56" → BRM56AKBNA). Palavra tem que ser a palavra toda, no máximo com o fim diferente
    // ("bota" → botas): pedaço não vale, senão "automática" acha semiautomática e "colar" acha escolar.
    if (/\d/.test(p)) return lista.some((t) => t.startsWith(raiz)) || (p.length > 3 && junto.includes(raiz));
    // Final diferente só o do plural e parecidos ("solda" → soldar): "remo" não acha remoto, "roupa" não acha roupão, "gel" não acha gelo.
    const final = /^(secador|estabilizador)$/.test(raiz) ? /^(es|\d.*)?$/ : cor ? /^([oa]s?|\d.*)?$/ : /^(e?s|as?|ns?|r|\d.*)?$/;
    const plural = raiz.length > 3 && /([aeou]l|il|ao|m)$/.test(raiz) ? raiz.replace(/([aeou])l$/, '$1is').replace(/il$/, 'is').replace(/ao$/, 'oes').replace(/m$/, 'ns') : '';
    return lista.some((t) => t === plural || t.startsWith(raiz) && final.test(t.slice(raiz.length)))
      || !!solto && p.length >= 5 && /^[a-z]+$/.test(p) && lista.some((t) => t[0] === p[0] && quaseIgual(t.replace(/s$/, ''), raiz));
  }
  // "Guarda-sol" e "guardasol" são o mesmo: acrescenta ao título as palavras da busca que ele escreveu juntas (ou o contrário).
  function comJuntas(l, ps) {
    const mais = [];
    for (let i = 0; i + 1 < ps.length; i++) if (l.includes(ps[i] + ps[i + 1])) mais.push(ps[i], ps[i + 1]);
    ps.forEach((p) => { if (p.length > 5 && l.some((t, i) => i + 1 < l.length && t.length > 2 && t + l[i + 1] === p)) mais.push(p); });
    return mais.length ? [...l, ...mais] : l;
  }
  // O produto do título é mesmo o que foi pedido? Em "sofá com puff" e "cabeceira de cama" o puff e a cama são só complemento.
  const LIGACAO = /^(de|do|da|para|pra|p|com|c)$/, JUNTO = /^(kits?|jogos?|conj|conjuntos?|pares|par|pacotes?|combos?|pecas?|pcs|unidades?|un|duo|trio|garrafas?|frascos?|colecao|caixa|\d+)$/;
  const MATERIA = /^(moletom|jeans|couro|renda|malha|seda|linho|algodao|colageno|creatina|vitamina|omega|maquiagem|alexa|inox|madeira|vidro|plastico|led|pelucia|lego|vestido|biquini|pijama)s?$/;
  function eComplemento(titulo, ps) {
    const n = ps[0][0] === '=' && NOMES.find((x) => '=' + x.id === ps[0]);
    if (n ? ps[0] === '=capa' : ps[0].length < 4 || /\d/.test(ps[0]) || MATERIA.test(ps[0])) return false;
    const s = arrumar(titulo), raiz = n ? '' : ps[0].replace(/s$/, ''), re = n ? new RegExp(n.re.source, 'g') : new RegExp('\\b' + raiz + '[a-z]{0,2}\\b', 'g');
    let achou = false;
    for (const m of s.matchAll(re)) {
      achou = true;
      const a = s.slice(0, m.index).trim().split(' '), liga = a.pop();
      if (!liga || !LIGACAO.test(liga)) return false;
      // "Jogo de facas" é faca; "jogo de cama" e "jogo de mesa" não são cama nem mesa.
      if (a.length && JUNTO.test(a[a.length - 1]) && !/^(cama|mesa|banho|cozinha|berco)$/.test(raiz)) return false;
    }
    return achou;
  }
  // O que o anúncio vende: o primeiro produto citado no título. Quem busca "ssd" não quer "PC Gamer ... SSD 1TB",
  // quem busca "xícara" não quer "Cafeteira 15 xícaras". Cada linha é uma família; nomes na mesma linha servem um pelo outro.
  const FAMILIAS = [
    'livros?|biblias?|mangas?|gibis?|hqs?',
    'camisetas?|camisas?|blusas?|blus(ao|oes)|casacos?|jaquetas?|calcas?|shorts?|bermudas?|saias?|vestidos?|macac(ao|oes)|body(?! splash)|bodies|pijamas?|sungas?|biquinis?|maios?|leggings?|molet(om|ons)|regatas?|cropped|fantasias?|roup(ao|oes)|kimonos?|ternos?|blazers?|coletes?|cardigan?s?|sueters?|roupas? (infantil|feminina|masculina)',
    'cuecas?|calcinhas?|sutias?|soutiens?',
    'meias?(?! (noite|pata|malha))',
    'tenis(?! de mesa)|sandalias?|sapat(o|os|ilhas?|enis)|botas?|botinas?|chinelos?|chuteiras?|tamancos?|rasteir(a|inha)s?|coturnos?|mocassim|pantufas?|galochas?|alpargatas?|scarpins?|saltos? altos?',
    'cintos?', 'gravatas?|suspensorios?', 'bones?|chapeus?|viseiras?', 'oculos', 'colar(es)?|brincos?|pulseiras?|aneis|anel(?! (de )?(iluminador|luz|led|ring))|aliancas?|tornozeleiras?|gargantilhas?',
    'mochilas?', 'estojos?', 'lancheiras?', 'malas?', 'bolsas?', 'carteiras?',
    'computador(es)?|pc|desktops?|all in one', 'memorias? (ram|ddr\\d|(de |para |p )?(notebook|desktop|pc))|memorias? (\\d+gb )ddr\\d', 'notebooks?|laptops?|macbooks?|chromebooks?', 'monitor(es)?(?! (digital |automatico )?(de |da )?(pressao|arterial|cardiaco|glicose))', 'ssds?|hds?(?! ?(tv|\\d))',
    'placas? de video|geforce|radeon', 'placas? mae', 'processador(es)?(?! (de alimento|e tri))|ryzen|core i\\d', 'gabinetes?', 'fontes?|carregador(es)?', 'teclados?', 'mouse ?pads?', 'mouses?', 'coolers?(?! cervejeir)', '(camera )?webcams?', 'impressoras?',
    'celular(es)?|smartphones?|iphones?', 'tablets?|ipads?', 'smartwatch(es)?|relogios?', 'televis(ao|oes|or|ores)|smart ?tvs?|tvs?', 'consoles?|playstation \\d|xbox', 'controles?(?! remoto)|dualsense|dualshock',
    'fones?|headsets?|headphones?', 'microfones?', 'caixas? de som|soundbars?|home theaters?|aparelhos? de som|radios?(?! relogio)', 'cameras?', 'guitarras?|viol(ao|oes)', 'projetor(es)?',
    'geladeiras?|refrigerador(es)?|cervejeiras?|frigobar', 'freezers?', 'adegas?', 'cristaleiras?', '(forno (de )?)?micro ?ondas', 'air ?fryers?|fritadeiras?', 'fornos?', 'fog(ao|oes)|cooktops?|fogareiros?', 'sanduicheiras?|grills?|misteiras?', 'cafeteiras?', 'xicaras?', 'jarras?', 'panelas?|caldeir(ao|oes)|frigideiras?',
    'liquidificador(es)?|batedeiras?|mixers?|processador(es)? de alimentos?|espremedor(es)?', 'facas?|faqueiros?|fac(ao|oes)', 'lava ?loucas?|lavadoras? de loucas?|maquinas? de lavar loucas?', 'detergentes?', 'lavadoras?|maquinas? de lavar|tanquinhos?|lava ?jatos?|lava e seca', 'cestos?', 'lixeiras?', 'baldes?', 'mops?', 'aspirador(es)?|robo aspirador', 'depurador(es)?|exaustor(es)?|coifas?',
    'balc(ao|oes)', 'pias?|cubas?', 'torneiras?', 'fechaduras?|macanetas?|travas?( de)? porta', 'mangueiras?', 'cadeados?', 'capacetes?', 'espelhos?',
    'guarda ?roupas?|roupeiros?|closets?', 'comodas?|gaveteiros?', 'racks?|pain(el|eis) para tv|estantes?', 'escrivaninhas?', 'cadeiras?|poltronas?', 'sofas?( cama)?', 'almofadas?', 'puffs?|pufes?', 'penteadeiras?', 'mesas?', 'sapateiras?', 'escadas?',
    '(jogos?|roupas?)( \\d+ pecas)?( de)? cama(?! box)|lenc(ol|ois)|fronhas?|edredom|edredons|colchas?|cobre leitos?|cobertor(es)?|mantas?', '(?<!porta )toalhas?', 'cortinas?|persianas?', 'travesseiros?', 'colch(ao|oes)', 'camas? elasticas?|pula pula|trampol(im|ins)', 'camas?|beliches?|treliches?|bicamas?', '(mini ?)?bercos?|moises',
    'shampoos?|condicionador(es)?(?! de ar)|cremes?|loc(ao|oes)|hidratantes?|sabonetes?|serum|mascaras? (facial|capilar)|protetor(es)? solar(es)?|desodorantes?|repelentes?|perfumes?', 'colageno|whey|creatina|omega 3|vitamina c|suplementos?|pre treinos?',
    'bonecas?|bonecos?|barbie|blocos? (de montar|lego)|lego|pelucias?|quebra cabecas?|massinhas?|caminh(ao|oes)|tratores|trator|carrinhos? (de brinquedo|infantil)', 'skates?|patins|patinetes?', 'bicicletas?|bikes?', 'piscinas?', 'guarda ?s(ol|ois)|ombrelones?', 'guarda ?chuvas?',
    'estabilizador(es)?|nobreaks?', 'bieletas?|bandejas? balanca|buchas? bandeja|coxim|pivos?|amortecedor(es)?', 'furadeiras?|parafusadeiras?|marteletes?', 'pisca pisca', 'lampadas?', 'ring lights?|iluminador(es)?', 'tripes?', 'halter(es)?', 'canetas?', 'refrigerantes?',
    // "Porta guardanapo" não é guardanapo, "Suporte para galão" não é galão ("1 porta" é só detalhe de móvel).
    '(?<!\\b1 )porta( [a-z]+)?|suportes?|dispensers?',
    'papel( de parede)?', 'canecas?|copos?|tacas?', 'vasos?', 'churrasqueiras?', 'coleiras?|peitora(l|is)', 'escovas?(?! progressiva)', 'janelas?', 'esmaltes?', 'tintas?', 'cabeceiras?', 'bombas?|compressor(es)?', 'toca discos?|vitrolas?', '(centra(l|is) )?multimidia', 'carcacas?|chaves? canivetes?', 'pinceis|pincel', 'armarios?', 'rac(ao|oes)|alpistes?', 'placas? decorativas?', 'maquinas? de macarrao',
  ];
  // Só para saber o que foi pedido ("varal" não é "Livro ... no varal"); no título, sozinhos, não dizem que é outra coisa.
  const SOZINHOS = ['varal|varais', 'flautas?', 'gaiolas?', 'pipas?', 'vassouras?', 'cadernos?', 'agendas?', 'aquarios?', 'enxadas?', 'ukuleles?', 'retificas?', 'sementes?',
    'registros?', 'betoneiras?', 'balancas?', 'tomadas?', 'interruptor(es)?', 'disjuntor(es)?', 'espetos?', 'grelhas?', 'alarmes?', 'silicones?', 'puxador(es)?',
    'nichos?', 'binoculos?', 'arvores? de natal', 'bolas?', 'chupetas?', 'garrafas?', 'barracas?', 'tabuas? de passar', 'ferros? de passar', 'calculadoras?', 'telefones? sem fio', 'dobradicas?',
    'chaves? inglesas?', 'martelos?', 'alicates?', 'potes?', 'pratos?', 'talheres', 'violinos?', 'baterias?', 'antenas?', 'binoculos?', 'lanternas?', 'pneus?', 'regador(es)?', 'telescopios?', 'abajur(es)?',
    // Estas também são cor, estampa, material ou sabor: "cola" não é refrigerante, "blush" não é iPhone rosa.
    'tijolos?', 'telhas?', 'cimentos?', 'carvao', 'limas?', 'arames?', 'cordas?', 'verniz', 'velas?', 'incensos?', 'chas?', 'chocolates?', 'cervejas?', 'cuias?', 'sombras?', 'pregos?', 'eletrodos?', 'selador',
    'ioio', 'trenzinhos?', 'baralhos?', 'guilhotinas?', 'avental|aventais', 'trompetes?', 'gangorras?', 'form(ao|oes)', 'slimes?', 'jogos? da memoria', 'jogos? americanos?', 'serras?', 'cavaletes?',
    'esquadros?', 'funil|funis', 'rodos?', 'guardanapos?', 'gal(ao|oes)', 'inseticidas?', 'amaciantes?', 'argamassas?', 'steps?', 'garfos?', 'travessas?', 'elipticos?', 'joelheiras?', 'cotoveleiras?',
    'arroz', 'feijao|feijoes', 'macarrao', 'azeites?', 'vinhos?', 'whisky|uisque', 'gin', 'vodka', 'sucos?', 'biscoitos?', 'bolachas?', 'ovos? de pascoa', 'panetones?', 'bombom|bombons', 'mei(ao|oes)', 'molhos? de tomate', 'energeticos?', 'cafe em graos',
    'maquiagem|maquiagens', 'ferros?',
    'algodao', 'blush', 'gel', 'cola', 'xadrez', 'correntes?', 'clipes', 'fio dental', 'canguru', 'borrachas?', 'palhetas?', 'tambor(es)?', 'pentes?', 'remos?', 'lapis( de cor)?', 'canivetes?', 'po compacto', 'luz(es)? de natal', 'canetinhas?', 'reguas?', 'bengalas?', 'curativos?', 'bancos?'];
  const PRODUTOS = [...FAMILIAS, ...SOZINHOS].map((x) => new RegExp('\\b(' + x + ')\\b', 'g'));
  // A família que aparece primeiro no texto (no mesmo lugar, ganha o nome mais comprido: "jogo de cama" antes de "cama").
  function produtosDe(texto) {
    const l = [];
    PRODUTOS.forEach((re, f) => { for (const m of texto.matchAll(re)) l.push({ f, i: m.index, fim: m.index + m[0].length }); });
    l.sort((a, b) => a.i - b.i || b.fim - a.fim);
    return l.filter((x, n) => !l.slice(0, n).some((y) => x.i < y.fim && y.f !== x.f));
  }
  const guardaPedido = lembrar((busca) => {
    const b = arrumar(busca).replace(/\bgarrafas? de tinta\b/g, 'tinta').replace(/^kits? (de )?(?=[a-z])/, ''), l = b === 'processador' ? [] : produtosDe(b); // só "processador" pode ser o do computador ou o de alimentos
    // "Mouse e teclado" pede os dois; em "suporte para tv" e "capa de celular" o produto é outro.
    return l.length && l[0].i === 0 ? l.filter((x, n) => !n || !/\b(de|da|do|para|pra|p|com)$/.test(b.slice(0, x.i).trim())).map((x) => x.f) : [];
  });
  const guardaVende = lembrar((titulo) => {
    const t = arrumar(titulo).replace(/\bgarrafas? de tinta\b/g, 'tinta').replace(/\d+ ?pcs?\b/g, ''); // "2 pçs" não é PC
    const l = produtosDe(t);
    // Em "Bebedouro de mesa" a mesa não é o produto; em "Jogo de facas" a faca é.
    const a = l.length ? t.slice(0, l[0].i).trim().split(' ') : [], liga = a.pop();
    if (liga && LIGACAO.test(liga) && a.length && !JUNTO.test(a[a.length - 1])) return null;
    return l.length && l[0].f < FAMILIAS.length ? { f: l[0].f, forno: /air ?fryer/.test(t), cama: /^camas?\b/.test(t.slice(l[0].i)) && /\bcolch(ao|oes)\b/.test(t), celular: !!celularDe(titulo) } : null;
  });
  // Só "ps5" ou "xbox series s" é o videogame, não o jogo nem o fone para ele.
  const SO_CONSOLE = /^(consoles? |video ?games? )?(playstation [2-5]|xbox( (one|series|360))?( [xs])?|nintendo switch)( (slim|pro|digital|oled|lite|2))?$/;
  function outroProduto(titulo, busca) {
    if (SO_CONSOLE.test(arrumar(busca)) && !/\b(consoles?|bundle|\dtb|\d+(d\d+)?gb)\b|^((novo|usado|sony|microsoft|video ?game|nintendo) )*(playstation|xbox|switch) ?(\d|one|series|360|slim|oled|lite|$)/.test(arrumar(titulo))) return true;
    const pede = guardaPedido(busca), v = pede.length && guardaVende(titulo);
    if (/\broupas?\b/.test(arrumar(busca)) && !/\bguarda ?roupa/.test(arrumar(busca)) && !pede.length && /\bguarda ?roupa/.test(arrumar(titulo))) return true;
    if (!v || pede.includes(v.f)) return false;
    if (v.celular && pede.some((f) => PRODUTOS[f].source.includes('smartphone'))) return false; // "Motorola Moto G06, câmera 50MP"
    if (v.cama && pede.some((f) => PRODUTOS[f].source.includes('colch(ao'))) return false; // "Cama box conjugada: colchão ortopédico"
    return !(v.forno && pede.some((f) => PRODUTOS[f].source.includes('air ?fryer'))); // "Forno Air Fryer" também é air fryer
  }
  // "Fone com fio" não é "fone sem fio".
  function contrario(titulo, busca) {
    const t = ' ' + arrumar(titulo) + ' ';
    return [...arrumar(busca).matchAll(/\b(com|sem) ([a-z]{3,})/g)].some(([, c, p]) => t.includes(` ${c === 'com' ? 'sem' : 'com'} ${p} `) && !t.includes(` ${c} ${p} `));
  }
  // "Charge 5" não é a "Charge 6 ... Bluetooth 5": o número tem que ser o que vem depois da palavra.
  function outroNumero(titulo, busca) {
    const t = ' ' + arrumar(titulo) + ' ', b = arrumar(busca);
    // "Capa de moto" não é capa do celular Moto G.
    if (/\bmotos?\b/.test(b) && !/\b(celular|smartphone|motorola|capinha|pelicula|moto [a-z]{1,4}\d*)\b(?! chuva)/.test(b) && /\b(motorola|moto [ge] ?\d+)\b/.test(t)) return true;
    if (partes(busca)[0] === '=tv') return false;
    // "6 portas" não é "4 portas 6 gavetas": o número tem que ser o daquela coisa.
    for (const [, q, c] of b.matchAll(/\b(\d{1,3}) (porta|gaveta|lugar|peca|boca|cadeira|pessoa|degrau|tecla|marcha|unidade|folha|prateleira|par|compartimento|velocidade|tomada|monitor|cor)(?:e?s)?\b/g)) {
      const l = [...t.matchAll(new RegExp('((?:\\b\\d{1,3}(?: ?(?:/|e|ou|a|x|,) ?| ))+)' + c + '(?:e?s)?\\b', 'g'))];
      if (l.length && !l.some((m) => (m[1].match(/\d+/g) || []).some((x) => +x === +q || (/ a /.test(m[1]) && +(m[1].match(/\d+/g)[0]) < +q && +(m[1].match(/\d+/g).pop()) > +q)))) return true;
    }
    const aro = b.match(/\baro (\d{1,2})\b/), aros = aro ? [...t.matchAll(/\baro (\d{1,2})\b/g)] : [];
    if (aros.length && !aros.some((m) => m[1] === aro[1])) return true;
    return [...b.matchAll(/\b([a-z]{2,}) (\d{1,2})(?=$| (?:\d|pret|branc|azul|vermelh|verde|rosa|cinza|pro\b|plus\b|mini\b|bluetooth|portatil|original))/g)].some(([, p, n]) => !t.includes(` ${p} ${n} `) && new RegExp(` ${p} \\d{1,2} `).test(t));
  }
  // "Fogão Cooktop 4 bocas" não tem forno: quem pede fogão quer o de piso.
  const soCooktop = (titulo, busca) => /\bfog(ao|oes)\b/.test(semAcento(busca)) && !/cook ?top/.test(semAcento(busca)) && /\bcook ?top\b/.test(semAcento(titulo));
  const outraCoisa = (titulo, busca) => contrario(titulo, busca) || soCooktop(titulo, busca) || outroNumero(titulo, busca) || NOMES.some((n) => n.nao && partes(busca).includes('=' + n.id) && n.nao.test(arrumar(titulo)) && !n.nao.test(arrumar(busca)));

  // O título tem tudo que foi buscado? ("128gb" também vale para "128 GB", "televisão" para "Smart TV")
  function combina(titulo, busca) {
    const ps = partes(busca), l = comJuntas(partesTitulo(titulo), ps), junto = palavras(titulo).join('');
    return !outraCoisa(titulo, busca) && partes(busca).every((p) => temParte(l, junto, p));
  }
  // "Geladeira 450l": quase nunca existe a medida redonda. Pega as mais próximas (até 15% de diferença).
  const NOME_MEDIDA = { l: 'litros', kg: 'kg', w: 'watts', cm: 'cm', btu: 'BTUs', ml: 'ml', ah: 'Ah', mah: 'mAh' };
  const numero = (x) => parseFloat(x.replace('d', '.'));
  function medidaPerto(l, ps, tem) {
    const m = ps.slice(1).map((p) => p.match(/^(\d+(?:d\d+)?)(l|kg|w|cm|btu|ml|ah|mah)$/)).filter(Boolean);
    if (m.length !== 1) return null;
    const [p, v, u] = m[0], pede = numero(v), resto = ps.filter((x) => x !== p), re = new RegExp('^(\\d+(?:d\\d+)?)' + u + '$');
    const achados = l.filter((t) => resto.every((x) => tem(t, x))).map((t) => {
      const n = t.l.map((x) => (x.match(re) || [])[1]).filter(Boolean).map(numero).sort((a, b) => Math.abs(a - pede) - Math.abs(b - pede))[0];
      return { t, n, d: n ? Math.abs(n - pede) / pede : 9 };
    }).filter((x) => x.d <= 0.15).sort((a, b) => a.d - b.d);
    return achados.length ? { achados, pedido: pede, nome: NOME_MEDIDA[u] } : null;
  }
  // Para a lista toda. Palavra que não aparece em título nenhum pode ser erro de digitação: aceita uma letra diferente.
  // Se nem assim vier nada, mostra os que têm o produto e pelo menos metade do resto, avisando que são parecidos.
  function filtrar(produtos, busca) {
    const ps = partes(busca);
    const l = produtos.filter((p) => !ehAcessorio(p.titulo, busca) && !outraCoisa(p.titulo, busca)).map((p) => ({ p, l: comJuntas(partesTitulo(p.titulo), ps), j: palavras(p.titulo).join('') }));
    const soltas = new Set(ps.filter((x) => !entender.conhece(x) && !l.some((t) => temParte(t.l, t.j, x))));
    const tem = (t, x) => temParte(t.l, t.j, x, soltas.has(x));
    // Quem busca o S23 não quer o S23 Ultra nem o S23 FE: as outras versões vão para "Relacionados".
    const versao = celularDe(busca);
    const outraVersao = (t) => { const v = versao && /\d/.test(arrumar(busca).replace(/\b\d+(gb|tb|pol|mp|ghz|g)\b|\b\d+ (ram|giga|gigas)\b/g, '')) && celularDe(t.p.titulo); return !!v && v.some((x) => !versao.includes(x)); };
    let certos = l.filter((t) => ps.every((x) => tem(t, x)) && !outraVersao(t) && !(versao && !celularDe(t.p.titulo)));
    const principais = ps.length ? certos.filter((t) => !eComplemento(t.p.titulo, ps) && !outroProduto(t.p.titulo, busca)) : certos;
    if (principais.length) certos = principais;
    // Só veio produto de outro tipo ("lava-louças" e só tem detergente): mostra, mas avisando que não é o que foi pedido.
    else if (certos.length && certos.every((t) => outroProduto(t.p.titulo, busca))) return { lista: certos.map((t) => t.p), parecidos: true, relacionados: [] };
    // Relacionados: têm o produto no nome, mas são acessório ou de outro tamanho. Vão embaixo, separados.
    const dentro = new Set(certos.map((t) => t.p));
    const med = certos.length < 10 ? medidaPerto(l.filter((t) => !dentro.has(t.p) && !outroProduto(t.p.titulo, busca) && !eComplemento(t.p.titulo, ps)), ps, tem) : null;
    const perto2 = [...new Set([...(med ? med.achados.map((x) => x.t.p) : []), ...produtos])].filter((p) => !dentro.has(p) && ps.length && !outroProduto(p.titulo, busca) && temParte(partesTitulo(p.titulo), '', ps[0], true));
    if (certos.length || ps.length < 2) return { lista: certos.map((t) => t.p), parecidos: false, relacionados: perto2 };
    const tv = tamanhoTv(ps);
    if (tv) {
      // Tamanho que não existe: só os vizinhos. Tamanho comum que faltou nessa marca: dois para cada lado.
      const resto = ps.filter((x) => x !== tv.t + 'pol' && x !== String(tv.t)), k = tv.vende ? 2 : 1;
      const de = TVS.filter((x) => x < tv.t).slice(-k)[0] || tv.t, ate = TVS.filter((x) => x > tv.t).slice(0, k).pop() || tv.t;
      const tvs = l.map((t) => ({ t, n: tamanhoNoTitulo(t.p.titulo) })).filter((x) => x.n >= de && x.n <= ate && resto.every((y) => tem(x.t, y)));
      if (tvs.length) return { lista: tvs.map((x) => x.t.p), parecidos: true, relacionados: [], tamanhos: { pedido: tv.t, achados: [...new Set(tvs.map((x) => x.n))].sort((a, b) => a - b) } };
    }
    if (med) return { lista: med.achados.map((x) => x.t.p), parecidos: true, relacionados: [], tamanhos: { pedido: med.pedido, nome: med.nome, achados: [...new Set(med.achados.map((x) => x.n))].sort((a, b) => a - b) } };
    // Dos parecidos, só os que têm mais do que foi pedido ("poco m7" sem o M7: mostra o M7 Pro, não todo Poco).
    const quase = l.map((t) => ({ t, n: tem(t, ps[0]) ? ps.filter((x) => tem(t, x)).length : 0 })).filter((x) => x.n >= Math.max(ps.length / 2, 1));
    const maior = Math.max(0, ...quase.map((x) => x.n)), perto = quase.filter((x) => x.n === maior).map((x) => x.t);
    return { lista: perto.map((t) => t.p), parecidos: perto.length > 0, relacionados: [] };
  }

  // Palavra que serve para mais de uma coisa → opções que aparecem em cima, e também nas sugestões ao digitar.
  const OPCOES = [
    ['televisão', '=tv', ['suporte para tv', 'painel para tv', 'rack para tv', 'tv box', 'controle para tv', 'antena para tv']],
    ['lavadora', '=lavatudo', ['lavadora de roupas', 'lavadora de alta pressão', 'lava-louças']],
    ['máquina', 'maquina', ['máquina de lavar', 'máquina de costura', 'máquina de cortar cabelo', 'máquina de solda']],
    ['secador', 'secador', ['secador de cabelo', 'secadora de roupas', 'escova secadora']],
    ['secadora', 'secadora', ['secadora de roupas', 'escova secadora', 'lava e seca']],
    ['geladeira', '=geladeira', ['geladeira frost free', 'geladeira duplex', 'geladeira inox', 'frigobar', 'freezer']],
    ['celular', '=celular', ['celular samsung', 'celular motorola', 'celular xiaomi', 'iphone', 'capinha de celular', 'carregador de celular']],
    ['notebook', '=notebook', ['notebook gamer', 'notebook samsung', 'notebook dell', 'mochila para notebook', 'suporte para notebook']],
    ['ar-condicionado', '=ar', ['ar-condicionado split', 'ar-condicionado portátil', 'ar-condicionado de janela', 'climatizador']],
    ['fogão', 'fogao', ['fogão 4 bocas', 'fogão 5 bocas', 'cooktop', 'fogão industrial']],
    ['ventilador', 'ventilador', ['ventilador de mesa', 'ventilador de coluna', 'ventilador de teto', 'ventilador de parede']],
    ['ferro', 'ferro', ['ferro de passar', 'ferro de solda']],
    ['panela', 'panela', ['panela de pressão', 'panela elétrica de arroz', 'jogo de panelas']],
    ['cama', 'cama', ['cama box casal', 'cama box solteiro', 'jogo de cama', 'cama elástica']],
    ['mesa', 'mesa', ['mesa de jantar', 'mesa para computador', 'mesa de plástico', 'mesa de centro']],
    ['cadeira', 'cadeira', ['cadeira de escritório', 'cadeira gamer', 'cadeira de plástico', 'cadeira de praia']],
    ['sofá', 'sofa', ['sofá retrátil', 'sofá-cama', 'sofá 3 lugares', 'capa de sofá']],
    ['fone', '=fone', ['fone bluetooth', 'fone com fio', 'headset gamer']],
    ['caixa', 'caixa', ['caixa de som', 'caixa térmica', 'caixa organizadora', "caixa d'água"]],
    ['bomba', 'bomba', ["bomba d'água", 'bomba de ar', 'bomba submersa']],
    ['bicicleta', '=bicicleta', ['bicicleta aro 29', 'bicicleta elétrica', 'bicicleta infantil', 'bicicleta ergométrica']],
    ['furadeira', 'furadeira', ['furadeira de impacto', 'parafusadeira', 'furadeira a bateria', 'kit de brocas']],
    ['serra', 'serra', ['serra circular', 'serra mármore', 'serra tico-tico', 'motosserra']],
    ['relógio', 'relogio', ['relógio masculino', 'relógio feminino', 'smartwatch', 'relógio de parede']],
    ['carregador', 'carregador', ['carregador de celular', 'carregador portátil', 'carregador de notebook', 'carregador de bateria']],
    ['aspirador', 'aspirador', ['aspirador de pó', 'aspirador robô', 'aspirador vertical']],
    ['impressora', 'impressora', ['impressora multifuncional', 'impressora laser', 'tinta para impressora']],
    ['tênis', 'tenis', ['tênis feminino', 'tênis masculino', 'tênis infantil']],
    ['sandália', 'sandalia', ['sandália feminina', 'sandália masculina', 'sandália infantil']],
    ['bota', 'bota', ['bota feminina', 'bota masculina', 'bota de segurança']],
    ['mochila', 'mochila', ['mochila escolar', 'mochila para notebook', 'mochila feminina']],
    ['videogame', '=videogame', ['playstation 5', 'xbox series', 'nintendo switch', 'controle de videogame']],
    ['perfume', '=perfume', ['perfume feminino', 'perfume masculino', 'perfume importado']],
    ['air fryer', '=airfryer', ['air fryer 4 litros', 'air fryer forno', 'forma para air fryer']]
  ];
  // Só quando a busca começa pela palavra e ainda não diz qual é ("lavadora brastemp" sim, "ferro de solda" não).
  function opcoesDe(busca) {
    if (celularDe(busca)) return []; // já disse o modelo
    const perto = buscasPerto(busca);
    if (perto.length) return perto.map((x) => ('TV ' + x.replace(/\b(smart ?tvs?|televisao|televisor|tvs?)\b/g, '')).replace(/\s+/g, ' ').trim());
    const ps = partes(busca), o = OPCOES.find((x) => ps[0] && ps[0].replace(/s$/, '') === x[1].replace(/s$/, ''));
    if (!o) return [];
    const b = arrumar(busca);
    return o[2].some((x) => arrumar(x) === b || (x.includes(' ') && !/^=/.test(o[1]) && b.startsWith(arrumar(x)))) ? [] : o[2];
  }
  const SOLTAS = ['liquidificador', 'batedeira', 'micro-ondas', 'cafeteira', 'sanduicheira', 'guarda-roupa', 'colchão casal', 'tablet', 'smart tv 32', 'smart tv 43', 'smart tv 50', 'smart tv 55', 'smart tv 65', 'chapinha', 'barbeador', 'pneu', 'roçadeira', 'gerador', 'chuveiro', 'purificador de água', 'vestido', 'chinelo', 'carrinho de bebê', 'berço', 'fralda', 'mouse', 'teclado', 'monitor', 'roteador', 'pen drive', 'iphone 15', 'galaxy a55'];
  // Sugestões do próprio app enquanto a pessoa digita (as da loja entram depois, no app.js).
  function sugerir(texto, recentes = []) {
    const t = semAcento(texto).trim();
    if (t.length < 2) return [];
    const comeca = (s) => semAcento(s).startsWith(t), palavra = (s) => semAcento(s).split(/[\s-]+/).some((p) => p.startsWith(t));
    const donas = OPCOES.filter((o) => comeca(o[0]) || partes(t)[0] === o[1]);
    const todas = [...recentes.filter(palavra), ...donas.flatMap((o) => [o[0], ...o[2]]), ...[...OPCOES.flatMap((o) => o[2]), ...SOLTAS].filter((s) => comeca(s) || palavra(s))];
    return unicas(todas).slice(0, 8);
  }
  function unicas(l) {
    const vistas = new Set();
    return l.filter((s) => { const k = palavras(arrumar(s)).map((x) => x.replace(/s$/, '')).join(' '); return k && !vistas.has(k) && vistas.add(k); });
  }

  // "Capinha para iPhone 13" não é o iPhone: some, a não ser que a pessoa tenha buscado a capinha.
  function ehAcessorio(titulo, busca) {
    if (partes(busca)[0] === '=powerbank' && partesTitulo(titulo).includes('=powerbank')) return false; // "Carregador portátil" é o próprio produto
    const m = semAcento(titulo).trim().match(ACESSORIO);
    if (m) return !semAcento(busca).includes(m[1]) && !(partes(busca)[0] === '=capa' && /^(capa|capinha|case)/.test(m[1]));
    // "Pressurizador de água para geladeira": antes do "para" não tem nada do que foi buscado.
    // "Cadeira para escritório": o "para" faz parte do nome do produto.
    const ps0 = partes(busca)[0] || '', n0 = ps0[0] === '=' && NOMES.find((n) => '=' + n.id === ps0);
    if (n0) { const s = arrumar(titulo), a = s.search(n0.re), pa = s.search(/\b(para|p|compativel|compatible)\b/); if (a >= 0 && (pa < 0 || a < pa)) return false; }
    const antes = semAcento(titulo).split(/\bpara\b|\bp\/|\bcompativel\b|\bcompatible\b/);
    if (antes.length < 2) return false;
    const l = partesTitulo(antes[0]), ps = partes(busca);
    if (ps[0] && ps[0][0] === '=') return !l.includes(ps[0]);
    return !ps.some((p) => temParte(l, l.join(''), p, true));
  }

  const ehUsado = (t) => /\b(usad[oa]|seminov[oa]|recondicionad[oa]|vitrine|open box|refurbished|midea outlet)\b/.test(semAcento(t)); // Midea Outlet: a própria loja diz que pode ter arranhão ou amassado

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

  // Filtra e ordena. "usadosFora": quantos usados combinam com a busca mas ficaram de fora.
  // Preço muito abaixo do normal (menos de 35% da mediana) ganha "suspeito" e não vira a melhor oferta.
  function comparar(produtos, busca, f = {}) {
    let l = produtos.filter((p) => (!f.lojas || !f.lojas.length || f.lojas.includes(p.loja)) && (!f.vendedor || vendedorDe(p) === f.vendedor));
    let parecidos = false, relacionados = [], tamanhos = null;
    if (!f.tudo) {
      const tudo = l;
      ({ lista: l, parecidos, relacionados, tamanhos = null } = filtrar(tudo, busca));
      // O app consertou a escrita, mas a palavra podia ser uma marca: vale também o que tem exatamente o que foi escrito.
      const outro = f.escrito ? filtrar(tudo, f.escrito) : null;
      if (outro && outro.lista.length && !outro.parecidos) {
        const ja = new Set(parecidos ? [] : l), novos = outro.lista.filter((p) => !ja.has(p)), dentro = new Set(novos);
        l = [...ja, ...novos]; parecidos = false; tamanhos = null; relacionados = relacionados.filter((p) => !dentro.has(p));
      }
    }
    let usadosFora = 0;
    if (!f.usados && !ehUsado(busca)) { const n = l.length; l = l.filter((p) => !ehUsado(p.titulo)); usadosFora = parecidos ? 0 : n - l.length; }
    const med = mediana(l.map((p) => p.preco));
    l = l.map((p) => ({ ...p, usado: ehUsado(p.titulo), suspeito: l.length >= 5 && p.preco < med * 0.35 }));
    if (f.min) l = l.filter((p) => p.preco >= f.min);
    if (f.max) l = l.filter((p) => p.preco <= f.max);
    // Suspeitos vão para o fim, para não ficarem na frente das ofertas de verdade.
    l.sort((a, b) => a.suspeito - b.suspeito || (f.ordem === 'maior' ? b.preco - a.preco : a.preco - b.preco));
    const melhor = parecidos ? null : l.filter((p) => !p.suspeito && (!p.usado || ehUsado(busca))).reduce((m, p) => (!m || p.preco < m.preco ? p : m), null);
    return { lista: l, tamanhos, usadosFora, melhor, mediana: med, parecidos, relacionados: relacionados.filter((p) => (f.usados || !ehUsado(p.titulo)) && !(f.min && p.preco < f.min) && !(f.max && p.preco > f.max)) };
  }

  /* Voltagem e tamanho de roupa ou calçado se escolhem dentro da loja: quase nunca estão no título. Saem da busca, e só fica
     de fora o anúncio que diz ser de outra voltagem ou de outro número. */
  const VESTE = /\b(tenis|air (force|max|jordan)|sandalias?|sapat(o|os|ilhas?)|botas?|botinas?|chinelos?|chuteiras?|tamancos?|coturnos?|camisetas?|camisas?|blusas?|jaquetas?|casacos?|calcas?|shorts?|bermudas?|saias?|vestidos?|macac(ao|oes)|pijamas?|cuecas?|calcinhas?|sutias?|moletom|leggings?|biquinis?|maios?|sungas?|cropped|regatas?|conjunto (academia|fitness|feminino|masculino))\b/;
  const VOLT = /\b(110|115|127|220)(?: ?v(?:olts?)?)?\b/g;
  function opcaoDaLoja(busca) {
    let s = String(busca), volt = '', tam = '';
    const a = semAcento(s);
    if (a.split(/\s+/).length > 8) return { s, volt, tam };
    const v = a.match(/(?:^| )(?:de |em )?(110|115|127|220) ?v(?:olts?)?(?= |$)/g);
    if (v && v.length === 1 && a.trim() !== v[0].trim()) { volt = /220/.test(v[0]) ? '220' : '127'; s = a.replace(v[0], ''); }
    else if (VESTE.test(a) && !/\b(kit|bebe|mesa)\b/.test(a)) {
      const t = a.match(/ (?:(?:de )?(?:tamanho|tam|numero|num|n)[ .º°]*)?(3[3-9]|4[0-9]|5[0-4])(?= |$)(?! ?(?:cm|m|mm|ml|l|kg|g|w|v|litros|pares|pecas|unidades|un|lugares|polegadas)\b)/) || a.match(/ (?:de )?(?:tamanho|tam) (pp|p|m|g|gg|xg|xxg|xgg|eg|g[1-4]|\d{1,2})(?= |$)/) || a.match(/ (pp|p|m|g|gg|xg|xxg|xgg|eg|g[1-4])$/);
      if (t) { tam = t[1]; s = a.slice(0, t.index) + a.slice(t.index + t[0].length); }
    }
    return { s: s.replace(/\s+/g, ' ').trim(), volt, tam };
  }
  function outraOpcao(titulo, o) {
    const t = semAcento(titulo);
    if (o.volt && !/bivolt/.test(t)) { const l = [...t.matchAll(VOLT)].filter((m) => /v/.test(m[0])).map((m) => (m[1] === '220' ? '220' : '127')); if (l.length && !l.includes(o.volt)) return true; }
    if (/^\d/.test(o.tam)) { const m = t.match(/\b(?:n|no|num|numero|tam|tamanho)[ .º°]*(\d{2})\b/); if (m && m[1] !== o.tam) return true; }
    else if (o.tam) { const m = t.match(/\b(?:tam|tamanho)[ .]*(pp|p|m|g|gg|xg|xxg|xgg|eg|g[1-4])\b/); if (m && m[1] !== o.tam) return true; }
    return false;
  }
  const limpa = (busca) => opcaoDaLoja(entender(busca)).s;

  const api = { LOJAS, ATALHOS, atalhosDe, lerPreco, lerLoja, lerOfertasBuscape, vendedorDe, naoTem, sugerir, unicas, PIX, comPix, ehUsado, entender, consertou: entender.consertou, escrito: entender.escrito,
    comparar: (produtos, busca, f = {}) => {
      const op = opcaoDaLoja(entender(busca)), certos = op.volt || op.tam ? produtos.filter((p) => !outraOpcao(p.titulo, op)) : produtos;
      const faz = (max, min = f.min) => comparar(certos, limpa(busca), { ...f, max, min, escrito: entender.escrito(busca) });
      // "celular até 1000": só até esse preço; se não tiver nenhum, mostra os outros avisando.
      const limite = f.max ? 0 : entender.limite(busca), r = faz(f.max || limite, f.min || (limite && entender.limite.min(busca)));
      if (!limite || r.lista.length) return r;
      const t = faz(); return { ...t, parecidos: t.lista.length > 0 };
    }, combina: (t, busca) => combina(t, limpa(busca)), escolher: (busca) => { const o = opcaoDaLoja(entender(busca)); return o.volt ? 'a voltagem' : o.tam ? 'o tamanho' : ''; }, paraLoja: (busca) => paraLoja(limpa(busca)),
    buscasPerto: (busca) => buscasPerto(limpa(busca)), opcoesDe: (busca) => opcoesDe(limpa(busca)), ehAcessorio: (t, busca) => ehAcessorio(t, limpa(busca)), endereco };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Lojas = api;
})(typeof window !== 'undefined' ? window : globalThis);
