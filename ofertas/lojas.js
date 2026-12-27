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
        vendedor: soTexto(pega(/aria-label="Menor preço"[^>]*>([\s\S]*?)<\/div>/)).replace(/^via\s+/i, '')
      };
    });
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

  const LOJAS = [
    { id: 'buscape', nome: 'Buscapé', base: 'https://www.buscape.com.br',
      busca: (q) => 'https://www.buscape.com.br/search?q=' + encodeURIComponent(q), ler: lerBuscape },
    { id: 'amazon', nome: 'Amazon', base: 'https://www.amazon.com.br',
      busca: (q) => 'https://www.amazon.com.br/s?k=' + encodeURIComponent(q), ler: lerAmazon }
  ];
  // Estas não deixam aplicativos lerem a busca (pedem verificação ou recusam): o app só abre a busca pronta nelas.
  const ATALHOS = [
    { id: 'ml', nome: 'Mercado Livre', busca: (q) => 'https://lista.mercadolivre.com.br/' + encodeURIComponent(q.trim().replace(/\s+/g, '-')) },
    { id: 'magalu', nome: 'Magalu', busca: (q) => 'https://www.magazineluiza.com.br/busca/' + encodeURIComponent(q) + '/' }
  ];

  function lerLoja(loja, html) {
    const vistos = new Set();
    return loja.ler(html, loja.base).filter((p) => {
      if (!p.titulo || !p.preco || !p.url || vistos.has(p.url)) return false;
      vistos.add(p.url);
      p.loja = loja.id;
      return true;
    });
  }

  const VAZIAS = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'e', 'o', 'a', 'em', 'por', 'um', 'uma']);
  const palavras = (s) => semAcento(s).split(/[^a-z0-9]+/).filter((p) => p && !VAZIAS.has(p));
  const ACESSORIO = /^(capa|capinha|case|pelicula|suporte|cabo|carregador|adesivo|kit capa|forma|formas|tapete|controle|pulseira|refil|peca|cesto|bolsa|protetor|manual)\b/;

  // O título tem todas as palavras da busca? ("128gb" também vale para "128 GB")
  function combina(titulo, busca) {
    const junto = palavras(titulo).join('');
    const lista = palavras(titulo);
    return palavras(busca).every((p) => {
      const raiz = p.length > 3 ? p.replace(/s$/, '') : p;
      return /^\d+$/.test(p) ? lista.some((t) => t === p || new RegExp('^' + p + '[a-z]+$').test(t)) : lista.some((t) => t.startsWith(raiz)) || (p.length > 3 && junto.includes(raiz));
    });
  }
  // "Capinha para iPhone 13" não é o iPhone: some, a não ser que a pessoa tenha buscado a capinha.
  function ehAcessorio(titulo, busca) {
    const m = semAcento(titulo).trim().match(ACESSORIO);
    return !!m && !semAcento(busca).includes(m[1]);
  }

  const ehUsado = (t) => /\b(usad[oa]|seminov[oa]|recondicionad[oa]|vitrine|open box|refurbished)\b/.test(semAcento(t));

  function mediana(ns) {
    if (!ns.length) return 0;
    const s = ns.slice().sort((a, b) => a - b), i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  }

  // Filtra e ordena. Preço muito abaixo do normal (menos de 35% da mediana) ganha "suspeito" e não vira a melhor oferta.
  function comparar(produtos, busca, f = {}) {
    let l = produtos.filter((p) => (!f.lojas || !f.lojas.length || f.lojas.includes(p.loja)));
    if (!f.tudo) l = l.filter((p) => combina(p.titulo, busca) && !ehAcessorio(p.titulo, busca));
    if (!f.usados && !ehUsado(busca)) l = l.filter((p) => !ehUsado(p.titulo));
    const med = mediana(l.map((p) => p.preco));
    l = l.map((p) => ({ ...p, usado: ehUsado(p.titulo), suspeito: l.length >= 5 && p.preco < med * 0.35 }));
    if (f.min) l = l.filter((p) => p.preco >= f.min);
    if (f.max) l = l.filter((p) => p.preco <= f.max);
    l.sort((a, b) => (f.ordem === 'maior' ? b.preco - a.preco : a.preco - b.preco));
    const melhor = l.filter((p) => !p.suspeito && (!p.usado || ehUsado(busca))).reduce((m, p) => (!m || p.preco < m.preco ? p : m), null);
    return { lista: l, melhor, mediana: med };
  }

  const api = { LOJAS, ATALHOS, lerPreco, lerLoja, comparar, combina, ehAcessorio, ehUsado, endereco };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Lojas = api;
})(typeof window !== 'undefined' ? window : globalThis);
