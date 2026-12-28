/* Cupons verdadeiros: o código vem da página inicial da própria loja, e só aparece depois que a loja confirma o desconto
   naquele produto (a mesma conta que o carrinho dela faz). Assim cupom vencido ou inventado nunca chega na tela.
   Só servem lojas feitas na VTEX que deixam consultar o carrinho; a Bemol proíbe no robots.txt.
   Funciona no app (window.Cupons) e no Node (testes). */
(function (raiz) {
  'use strict';
  // canal: canal de venda da loja (com o errado ela responde "não encontrado"). provas: buscas usadas na tela Cupons.
  const LOJAS = {
    electrolux: { canal: 1, provas: ['air fryer', 'geladeira'] },
    midea: { canal: 1, provas: ['lava loucas', 'ar condicionado'] },
    consul: { canal: 3, provas: ['geladeira', 'fogao'] },
    brastemp: { canal: 1, provas: ['geladeira', 'fogao'] },
    motorola: { canal: 1, provas: ['moto g'] },
    cea: { canal: 1, provas: ['vestido', 'jeans'] },
    hering: { canal: 1, provas: ['camiseta', 'calca'] },
    telhanorte: { canal: 1, provas: ['torneira', 'piso'] },
    cobasi: { canal: 1, provas: ['racao'] },
    americanas: { canal: 1, provas: ['colchao', 'perfume'] },
    epoca: { canal: 1, provas: ['perfume'] }
  };
  const PRIMEIRA = /primeira|\b1 ?[ªa°º]? ?compra|bem ?-?vind/i;
  // ¦ marca onde acaba um bloco da página, para o texto de um cupom não valer para o vizinho.
  const limpar = (s) => s.replace(/&#x27;|&quot;|&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\\u003c/gi, '<').replace(/\\u003e/gi, '>').replace(/\\u0026ordf;|&ordf;/gi, 'ª').replace(/\\[nrt"]/g, ' ').replace(/<\/?(?:b|strong|span|i|em|a|u|br|font)\b[^>]*>/gi, ' ').replace(/<[^>]+>/g, ' ¦ ').replace(/\s+/g, ' ');

  // Códigos escritos perto da palavra "cupom". Pode pegar um que não vale: a loja recusa e ele não aparece.
  function codigos(html) {
    const t = limpar(html), r = new Map();
    for (const re of [/"(?:couponCode|cupom|coupon)" ?: ?"([A-Z][A-Z0-9]{3,17})"/g, /\b(?:cupom|cupon|CUPOM|Cupom|use|Use|USE|c[óo]digo)\b[ :"“'*-]{1,5}([A-Z][A-Z0-9]{3,17})\b/g]) {
      for (const m of t.matchAll(re)) {
        const fim = m.index + m[0].length, perto = t.slice(Math.max(0, m.index - 60), m.index).split(/[¦{}]/).pop() + m[0] + t.slice(fim, fim + 60).split(/[¦{}]/)[0], c = r.get(m[1]) || { cod: m[1] };
        if (/^CUPO(M|NS?)$/.test(c.cod)) continue;
        if (/primeira compra|\b1 ?[ªa°º]? compra/i.test(perto) || PRIMEIRA.test(c.cod)) c.primeira = true;
        // Só vale no aplicativo da loja: não serve para quem compra pelo site.
        c.app = c.app !== false && ((/\b(no|pelo|via) app\b|aplicativo/i.test(perto) && !/\bsite\b/i.test(perto)) || /APP/.test(c.cod));
        r.set(c.cod, c);
      }
    }
    return [...r.values()].filter((c) => !c.app).map(({ cod, primeira }) => ({ cod, primeira: !!primeira })).slice(0, 24);
  }

  const endereco = (host, lojaId) => `https://${host}/api/checkout/pub/orderForms/simulation?sc=${LOJAS[lojaId].canal}`;
  // Conta para um produto pago no Pix, com ou sem código. 125 é o Pix na VTEX.
  function pedido(p, cod) {
    const v = Math.round((p.normal || p.preco) * 100);
    return { items: [{ id: p.sku, quantity: 1, seller: p.seller }], country: 'BRA', marketingData: cod ? { coupon: cod } : null, paymentData: { payments: [{ paymentSystem: 125, referenceValue: v, value: v, installments: 1 }] } };
  }
  function lerConta(txt) {
    const j = typeof txt === 'string' ? JSON.parse(txt) : txt, soma = (id) => (j.totals || []).filter((t) => t.id === id).reduce((a, t) => a + t.value, 0);
    const nomes = ((j.ratesAndBenefitsData || {}).rateAndBenefitsIdentifiers || []).map((x) => x.name || '').join(' ');
    return {
      total: (soma('Items') + soma('Discounts')) / 100, pix: /\bpix\b|\bvista\b/i.test(nomes), primeira: PRIMEIRA.test(nomes),
      morto: (j.messages || []).some((m) => /cupom.*(expirad|inv[aá]lid|n[aã]o existe)/i.test(m.text || ''))
    };
  }
  // Primeiro os que valem para todos, depois os de primeira compra; em cada grupo, o que deixa mais barato. Só conta se baixou em relação à mesma conta sem código e ao preço que já está na tela.
  function melhor(p, sem, contas) {
    return contas.filter(({ conta: c }) => c.total > 0 && sem.total > 0 && sem.total - c.total >= 0.5 && c.total < p.preco - 0.49)
      .map(({ cupom, conta: c }) => ({ cod: cupom.cod, primeira: cupom.primeira || c.primeira, preco: c.total, pix: c.pix, taxa: Math.round((1 - c.total / sem.total) * 100) }))
      .sort((a, b) => a.primeira - b.primeira || a.preco - b.preco);
  }

  const api = { LOJAS, codigos, endereco, pedido, lerConta, melhor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  raiz.Cupons = api;
})(typeof window !== 'undefined' ? window : globalThis);
