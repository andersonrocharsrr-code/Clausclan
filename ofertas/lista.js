/* Lista de compras: as contas. Cada item guarda as ofertas que o app achou; aqui se escolhe a melhor de cada loja
   e se compara "cada um na melhor loja" com "tudo numa loja só". A tela fica no app.js. Funciona no Node (testes). */
(function (raiz) {
  'use strict';
  const limpo = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // "KaBuM!" no Buscapé e a KaBuM! lida direto são a mesma loja.
  const chaveLoja = (nome) => limpo(nome).replace(/^lojas? (?!do )/, '').replace(/\.com(\.br)?$/, '').replace(/[^a-z0-9]/g, '');

  // Código do modelo no título (CRM44MB): o mesmo código em outra loja é o mesmo produto. "110v" e "12000btus" não são código.
  const codigos = (t) => (limpo(t).match(/\b(?=[a-z0-9-]*\d)(?=[a-z0-9-]*[a-z][a-z0-9-]*[a-z])[a-z0-9-]{5,}\b/g) || [])
    .filter((c) => !/^\d+(x\d+)*-?(l|litros?|btus?|polegadas?|pol|watts?|volts?|cm|mm|kg|gb|tb|ml|hz|mah|bocas|portas|lugares|[a-z]{1,3})$/.test(c));
  function mesmoProduto(a, b) {
    if (a.url === b.url || limpo(a.titulo) === limpo(b.titulo)) return true;
    const c = codigos(a.titulo), d = codigos(b.titulo);
    return c.some((x) => d.includes(x));
  }

  const vale = (o) => !o.suspeito; // usado já ficou de fora, a não ser que a pessoa tenha pedido
  // As ofertas que contam para um item: do modelo que a pessoa escolheu ou, se não escolheu, todas as que combinam com a busca.
  function candidatas(item) {
    const l = item.ofertas || [];
    if (!item.modelo) return item.parecidos ? [] : l.filter(vale);
    const iguais = l.filter((o) => mesmoProduto(item.modelo, o) && (vale(o) || o.url === item.modelo.url));
    return iguais.length ? iguais : [item.modelo];
  }
  // A mais barata de cada loja.
  function porLoja(item) {
    const m = new Map();
    for (const o of candidatas(item)) { const k = chaveLoja(o.quem); if (!m.has(k) || o.preco < m.get(k).preco) m.set(k, o); }
    return m;
  }
  const melhor = (item) => candidatas(item).reduce((m, o) => (!m || o.preco < m.preco ? o : m), null);

  // Guarda o que interessa: as mais baratas e, de cada loja, pelo menos a melhor.
  function guardar(ofertas, max = 50) {
    const vistas = new Set(), l = ofertas.filter((o, i) => { const k = chaveLoja(o.quem), nova = vale(o) && !vistas.has(k); if (nova) vistas.add(k); return nova || i < max; });
    return l.map(({ titulo, preco, normal, pix, url, chave, imagem, loja, vendedor, quem, usado, suspeito }) => ({ titulo, preco, normal, pix, url, chave, imagem, loja, vendedor, quem, usado, suspeito }));
  }

  // Promoções: o que a loja diz que baixou ("de/por"). O mesmo modelo mais barato em outra loja tira da lista: não é promoção.
  // "menor": em quantas lojas o app achou o mesmo modelo, quando este é o mais barato. Acima de 80% costuma ser "de" errado.
  function promocoes(l, paga = (p) => p.preco) {
    const boas = l.filter((p) => !p.suspeito && !p.usado);
    return boas.map((p) => {
      const por = paga(p), taxa = p.de > por ? Math.round((1 - por / p.de) * 100) : 0;
      // Desconto que todo produto ganha no Pix não é promoção: o preço normal também tem que ter baixado.
      if (taxa < 5 || taxa > 80 || (p.normal && p.normal > p.de * 0.95)) return null;
      const iguais = boas.filter((o) => chaveLoja(o.quem) !== chaveLoja(p.quem) && mesmoProduto(o, p));
      if (iguais.some((o) => paga(o) < por * 0.98)) return null;
      return { ...p, taxa, menor: iguais.length ? new Set([p, ...iguais].map((o) => chaveLoja(o.quem))).size : 0 };
    }).filter(Boolean).sort((a, b) => b.taxa - a.taxa);
  }

  const soma = (l) => +l.reduce((s, x) => s + x.oferta.preco, 0).toFixed(2);
  function contas(itens) {
    const com = itens.map((item) => ({ item, oferta: melhor(item), lojas: porLoja(item) })).filter((x) => x.oferta);
    const cada = { itens: com.map(({ item, oferta }) => ({ item, oferta })) };
    cada.total = soma(cada.itens); cada.lojas = new Set(com.map((x) => chaveLoja(x.oferta.quem))).size;
    const nomes = new Map();
    for (const x of com) for (const [k, o] of x.lojas) if (!nomes.has(k)) nomes.set(k, o.quem);
    const so = [...nomes].map(([k, nome]) => {
      const l = com.filter((x) => x.lojas.has(k)).map((x) => ({ item: x.item, oferta: x.lojas.get(k) }));
      return { nome, itens: l, total: soma(l), falta: com.filter((x) => !x.lojas.has(k)).map((x) => x.item) };
    });
    const completas = so.filter((x) => !x.falta.length).sort((a, b) => a.total - b.total);
    // Quase tudo numa loja só: serve quando nenhuma tem a lista inteira.
    const parciais = so.filter((x) => x.falta.length && x.itens.length > 1).sort((a, b) => a.falta.length - b.falta.length || a.total - b.total);
    return { cada, completas, parciais, semPreco: itens.length - com.length, economia: completas.length ? +(completas[0].total - cada.total).toFixed(2) : 0 };
  }

  const api = { promocoes, chaveLoja, mesmoProduto, candidatas, porLoja, melhor, guardar, contas };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.Lista = api;
})(typeof window !== 'undefined' ? window : globalThis);
