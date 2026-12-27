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

  // Todos os JSON guardados dentro da página (JSON-LD, __NEXT_DATA__...).
  function jsons(html) {
    const lista = [];
    const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(html))) {
      if (!/application\/(ld\+)?json/i.test(m[1])) continue;
      try { lista.push(JSON.parse(m[2])); } catch (e) { /* não era JSON inteiro */ }
    }
    return lista;
  }

  function percorrer(no, fn, prof = 0) {
    if (!no || typeof no !== 'object' || prof > 30) return;
    if (!Array.isArray(no)) fn(no);
    for (const k of Object.keys(no)) percorrer(no[k], fn, prof + 1);
  }

  const imagemDe = (i) => (Array.isArray(i) ? imagemDe(i[0]) : i && typeof i === 'object' ? i.url || i.contentUrl || '' : i || '');

  // Leitura padrão: produtos em schema.org (JSON-LD), que as lojas publicam para os buscadores.
  function lerSchema(html, base) {
    const out = [];
    for (const j of jsons(html)) {
      percorrer(j, (o) => {
        if (![].concat(o['@type'] || []).includes('Product') || !o.name) return;
        const of = [].concat(o.offers || [])[0] || {};
        out.push({
          titulo: decodificar(o.name), preco: lerPreco(of.price ?? of.lowPrice),
          url: endereco(o.url || of.url || '', base), imagem: endereco(imagemDe(o.image), base)
        });
      });
    }
    return out;
  }

  const LOJAS = [
    { id: 'ml', nome: 'Mercado Livre', cor: '#b98a00', base: 'https://lista.mercadolivre.com.br',
      busca: (q) => 'https://lista.mercadolivre.com.br/' + encodeURIComponent(q.trim().replace(/\s+/g, '-')), ler: lerSchema },
    { id: 'amazon', nome: 'Amazon', cor: '#b85c00', base: 'https://www.amazon.com.br',
      busca: (q) => 'https://www.amazon.com.br/s?k=' + encodeURIComponent(q), ler: lerSchema },
    { id: 'magalu', nome: 'Magalu', cor: '#0a6fd6', base: 'https://www.magazineluiza.com.br',
      busca: (q) => 'https://www.magazineluiza.com.br/busca/' + encodeURIComponent(q) + '/', ler: lerSchema },
    { id: 'buscape', nome: 'Buscapé', cor: '#7a2fb5', base: 'https://www.buscape.com.br',
      busca: (q) => 'https://www.buscape.com.br/search?q=' + encodeURIComponent(q), ler: lerSchema }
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

  function mediana(ns) {
    if (!ns.length) return 0;
    const s = ns.slice().sort((a, b) => a - b), i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  }

  // Filtra e ordena. Preço muito abaixo do normal (menos de 45% da mediana) ganha "suspeito" e não vira a melhor oferta.
  function comparar(produtos, busca, f = {}) {
    let l = produtos.filter((p) => (!f.lojas || !f.lojas.length || f.lojas.includes(p.loja)));
    if (!f.tudo) l = l.filter((p) => combina(p.titulo, busca) && !ehAcessorio(p.titulo, busca));
    const med = mediana(l.map((p) => p.preco));
    l = l.map((p) => ({ ...p, suspeito: l.length >= 5 && p.preco < med * 0.45 }));
    if (f.min) l = l.filter((p) => p.preco >= f.min);
    if (f.max) l = l.filter((p) => p.preco <= f.max);
    l.sort((a, b) => (f.ordem === 'maior' ? b.preco - a.preco : a.preco - b.preco));
    const melhor = l.filter((p) => !p.suspeito).reduce((m, p) => (!m || p.preco < m.preco ? p : m), null);
    return { lista: l, melhor, mediana: med };
  }

  const api = { LOJAS, lerPreco, lerLoja, lerSchema, comparar, combina, ehAcessorio, jsons, percorrer, soTexto, decodificar, endereco };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Lojas = api;
})(typeof window !== 'undefined' ? window : globalThis);
