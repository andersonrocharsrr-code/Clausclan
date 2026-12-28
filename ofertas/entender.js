/* Entende o que a pessoa escreveu antes de procurar: tira "quero comprar", "barato"..., conserta letra errada
   ("esmerilhadera"), separa palavra colada ("arcondicionado") e troca jeitos de falar ("fone de mulher" → feminino).
   As palavras certas vêm de palavras.js, tiradas dos títulos das próprias lojas. Palavra que já é certa nunca é mexida. */
(function (raiz) {
  'use strict';
  const no = typeof module !== 'undefined' && module.exports;
  const { PALAVRAS, FRASES, COMUNS } = no ? require('./palavras.js') : raiz.PALAVRAS_LOJAS;
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'pra', 'sem', 'por', 'em', 'e', 'a', 'o', 'as', 'os', 'um', 'uma', 'no', 'na']);

  // Conversa em volta do produto. Só tira se sobrar alguma coisa.
  const COMECO = /^(oi|ola|bom dia|boa (tarde|noite)|eu|por favor|(estou|to|tou|tava|estava) (procurando|precisando|querendo|atras|buscando|a procura)( de)?|(quero|queria|gostaria( de)?|preciso|vou|desejo|posso|quer|querendo|precisando)( de)?( (comprar|ver|achar|encontrar|procurar|buscar|saber|adquirir|pesquisar))?|procur(o|ar|e|ando)( por)?|busc(o|ar|a|que|ando)( por)?|pesquis(o|ar|a|e)|compr(ar|o|a)|achar|ach(e|a)|encontr(e|ar|a)|ver|mostr(a|e|ar)|me (mostr(a|e)|ve|da|ache|acha|manda)|tem|onde (tem|compr(ar|o|a)|(eu )?(acho|encontro|encontrar|achar|vende))|quanto (custa|e|ta|esta|sai|fica)|qual (o|a) (melhor|menor|preco|valor)( preco)?|(ver )?(o )?(menor |melhor |bom )?(preco|precos|valor|valores)( d[aeo]s?)?|(as )?(melhores|melhor|boas|boa|bom|otim[ao]|super)?\s*(ofertas?|promoc(ao|oes)|descontos?|liquidac(ao|oes))( d[aeo]s?| em| para)?|(os |as |o |a )?(melhor(es)?|mais barat[ao]s?|barat[ao]s?)( marcas? d[aeo]s?)?|algum(a)?|uns|umas|uma?|o|a|os|as|d[aeo]s?|loja d[ae]) +/;
  const FIM = /(?<!\b(?:de|para|pra|mata|contra|anti)) +(por favor|pfv?|obrigad[oa]|(com |em |na |no |de )?(super |boa |bom |otim[ao] )?(promoc(ao|oes)|ofertas?|descontos?|liquidac(ao|oes)|precos? (bom|baixo|bacana)|bom preco|preco)|(bem |mais |muito |super |bom e |boa e |bons e |boas e )*(barat(o|a|os|as|inho|inha|inhos|inhas)|em conta)|(com )?(frete|entrega) (gratis|rapida)|de (boa |otima )?qualidade|(muito )?(bom|boa|bons|boas|otim[oa]s?)|(o )?melhor(es)?( preco| marca)?|menor preco|preco( baixo)?|valor|perto de mim|na internet|online|para comprar|pra comprar|a venda|a pronta entrega|nov[oa]s?|original|hoje|urgente|agora)$/;
  // Jeitos de escrever que não são letra errada. O lado direito é como as lojas escrevem.
  const TROCAS = [
    // Jeito falado: quem não lembra o nome diz para que serve.
    [/\bdi (?=(lava|corta|cabelo|som|roupa))/g, 'de '],
    [/^(?:negocio|coisa|trem|aparelho|maquina|maquininha|aquele negocio) (?:(?:de|para|pra|que) )(?:cort[ae]r?|apar[ae]r?) (?:a )?grama\b/, 'cortador de grama'],
    [/^(?:negocio|coisa|trem|aparelho|maquina|maquininha) (?:(?:de|para|pra|que) )(?:sec[ae]r?) (?:o )?cabelo\b/, 'secador de cabelo'], [/^(?:negocio|coisa|trem|aparelho|maquina) (?:(?:de|para|pra|que) )(?:sec[ae]r?) (?:a )?roupas?\b/, 'secadora de roupa'],
    [/^(?:negocio|coisa|trem|aparelho|maquina) (?:(?:de|para|pra|que) )(?:faz(?:er)?) (?:o )?cafe\b/, 'cafeteira'], [/^(?:negocio|coisa|trem|aparelho|maquina) (?:(?:de|para|pra|que) )(?:faz(?:er)?) (?:o )?pao\b/, 'panificadora'],
    [/^(?:negocio|coisa|trem|aparelho|maquina) (?:(?:de|para|pra|que) )(?:med(?:ir|e)|ver) (?:a )?pressao\b/, 'medidor de pressao'], [/^(?:negocio|coisa|trem|aparelho|maquina) (?:(?:de|para|pra|que) )(?:(?:med(?:ir|e)|ver) (?:a )?)?(?:glicose|glicemia|diabetes?)\b/, 'medidor de glicose'],
    [/^panela (?:que|de|para|pra) (?:cozinhar?|fazer?|faz) (?:o )?arroz\b/, 'panela de arroz'], [/^(maquina de lavar|lavadora)(?: de)?(?: roupas?)? (?:que|e) (?:seca|secar)( roupas?)?\b/, 'lava e seca'],
    [/ que nao (?:tem|usa|precisa de) fio\b/, ' sem fio'], [/ que nao faz (?:barulho|zoada)\b/, ' silencioso'], [/^(ar condicionado) que (?:gasta pouco|economiza)( energia)?\b/, '$1 inverter'], [/ que (?:gasta pouco|economiza)( energia)?$/, ''],
    [/ que acende (?:sozinh[ao]|automatic[ao])\b/, ' com sensor'], [/\b(?:de|para|pra) criancas?\b/g, 'infantil'], [/^(computador|pc|notebook|cadeira|mouse|teclado|monitor|mesa|fone|celular) (?:de|para|pra) (?:jogar|jogos?|joguinhos?)\b/, '$1 gamer'],
    [/^(tenis) (?:de|para|pra) (?:correr)\b/, '$1 corrida'], [/^(carr(?:o|inho)) (?:de|com) controle$/, '$1 de controle remoto'], [/\bseminov(o|a)s?\b/g, 'usad$1'], [/ ?\bblack ?friday\b ?/g, ' '],
    [/^cooler (?=(com|de) (rodinhas?|rodas?|\d+ (litros?|latas?))|para (praia|cerveja))/, 'caixa termica '],
    [/^placas? (solar|fotovoltaica)(es|s)?\b/, 'painel solar'],
    [/^(?:consoles?|video ?games?) (?=(playstation|ps ?\d|xbox|nintendo))/, ''],
    [/^forminhas? (de|para|pra) (brigadeiros?|docinhos?|doces?)\b/, 'forminha de papel'], [/^andador (de |para |pra )?(idos[oa]s?|adultos?)\b/, 'andador de aluminio'],
    [/^ventilado$/, 'ventilador'], [/^carregado (?=(de|do|da|para|pra|port|cel|turbo|iphone|tipo|rapido)[a-z]*\b)/, 'carregador '], [/^(oculos) de so[ul]\b/, '$1 de sol'], [/^(wey|uei|uey|way) ?(prot[a-z]+)?$/, 'whey protein'], [/^bonequ?as?$/, 'boneca'], [/\bsuper bonder\b/g, 'cola super bonder'],
    [/\b(pra|p\/)(?= )/g, 'para'], [/\b(d|p) (?=\w)/g, ''],
    [/(\d) ?mil( ?btus?)?\b/g, '$1000 btus'], [/(\d) ?(teras?|terabytes?)\b/g, '$1tb'], [/(\d) ?(gigas?|gigabytes?|gbs)\b/g, '$1gb'],
    [/\b(play|playstation|play station|plaisteixon|pley|pleisteition) ?([2345])\b/g, 'playstation $2'],
    [/\b(?:(?:ai|hi|i|e|ae|ay)(?:phones?|fones?|phoni|fony|foni|foune|pone)|i (?:phone|fone))(?=\d|\b)/g, 'iphone'], [/\biphone(?=\d)/g, 'iphone '],
    [/\b(galaxi|galax|galaxe|galaquisi|galaxya)\b/g, 'galaxy'],
    [/\bs(?:anba|ansu|ansun|ansung|ansug|amsug|amsum|amsun|amsumg|amsungue|ansungue|amisung|anssung)\b/g, 'samsung'],
    [/\b(feminin[oa]?|masculin[oa]?)s? (?:de|para) (mulher|homem)\b/g, '$1'],
    [/\b(?:de|para|p) (?:mulher(es)?|moca|senhora)\b(?! (?:maravilha|gato))/g, 'feminino'], [/\b(?:de|para|p) (?:homem|homens|rapaz|macho|senhor)\b(?! (?:aranha|de ferro))/g, 'masculino'], [/ mulher(es)?$/, ' feminino'], [/ (homem|homens)$/, ' masculino'],
    [/\b(carrinho|berco|banheira|cadeirinha|roupa|cadeira|roupinha) (de |para )?(nenem|neném|bb|baby|recem nascido)\b/g, '$1 de bebe'],
    [/^maquina? (?:de )?lava\b/, 'maquina de lavar'], [/\baspirado de po\b/g, 'aspirador de po'],
    [/^(?:pneus?|pineus?) (?:de )?(1[2-9]|2[0-2])$/, 'pneu aro $1'], [/^(bicicletas?|bikes?) (?:de )?(1[2-9]|2\d)$/, '$1 aro $2'],
    [/^solda inversora\b/, 'inversora de solda'],
    [/\btevs?e?\b/g, 'tv'], [/\btv (de )?tela plana\b/g, 'tv'], [/\btv smart\b/g, 'smart tv'], [/^aparelho (de )?(?=(tv|som|dvd|celular|telefone|ar)\b)/, ''],
    [/\b(?:a[iy]r?|er|ar)[ -]?(?:f|ph)r[a-z]{1,5}\b/g, 'air fryer'], [/\bbl[uo]e?t[a-z]*(?: ?(?:tooth|uf))?\b/g, 'bluetooth'], [/\bbluetooth (fones?|caixa de som)\b/g, '$1 bluetooth'],
    [/\b(?:gins|jins|geans|jeens|jens|jeas)\b/g, 'jeans'], [/\bbarraca de acampar\b/g, 'barraca de camping'], [/\bnintendo s[wu][a-z]+\b/g, 'nintendo switch'], [/\bimpressora xerox\b|\bxerox impressora\b/g, 'impressora multifuncional'], [/\bhd ssd\b/g, 'ssd'], [/^fogo (?=a (lenha|gas)|\d)/, 'fogao '], [/^(vap|wap)$/, 'lavadora de alta pressao'], [/\btanquinho de lavar( roupas?)?\b/g, 'tanquinho'], [/\bgel[ao]? ?agua\b/g, 'bebedouro'],
    [/\b(fones?)( de ouvido)? (?:sem fio|(?:de )?bluetooth|(?:de )?blu\w*)\b/g, 'fone bluetooth'], [/^(?:aparelho (?:de )?|roteador (?:de )?)(?:wi ?-?fi|internet)$|^wi ?-?fi roteador$/, 'roteador wifi'],
    [/\b(ferro) (?:de passar roupas?|eletrico|a vapor)$/g, '$1 de passar'], [/^copos$/, 'jogo de copos'], [/^talheres$/, 'jogo de talheres'],
    [/\bcaixinha (jbl|bluetooth)\b/g, 'caixa de som $1'], [/\bisopor grande\b|\bcaixa de isopor\b/g, 'caixa termica'], [/\bcarro controle\b/g, 'carrinho de controle remoto'],
    [/\bwi ?-?fi\b/g, 'wifi'], [/\bmoto[ -]?ss?err?as?\b/g, 'motosserra'], [/\bfrost? ?free?\b/g, 'frost free'], [/^gelo seco$|\bgeladeira gelo seco\b/g, 'geladeira frost free']
  ];

  // Como a palavra soa: letras que o brasileiro troca ficam iguais.
  function som(p) {
    return p.replace(/ph/g, 'f').replace(/[cs]h/g, 'x').replace(/lh/g, 'li').replace(/nh/g, 'ni').replace(/h/g, '').replace(/y/g, 'i').replace(/w/g, 'v')
      .replace(/s?c(?=[ei])/g, 's').replace(/z/g, 's').replace(/qu(?=[ei])/g, 'k').replace(/[cq]/g, 'k').replace(/g(?=[ei])/g, 'j').replace(/ao$/, 'am').replace(/aum$/, 'am')
      .replace(/l(?=[bcdfgjkmpqstvx]|$)/g, 'u').replace(/n(?=[bcdfgjkpqstvx]|$)/g, 'm').replace(/ei/g, 'e').replace(/ou/g, 'o').replace(/e/g, 'i').replace(/o/g, 'u').replace(/(.)\1+/g, '$1');
  }
  // Quantas letras trocadas, a mais, a menos ou invertidas (para de contar em "max").
  function letras(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 9;
    let ant = null, l = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const n = [i]; let menor = i;
      for (let j = 1; j <= b.length; j++) {
        let v = Math.min(l[j] + 1, n[j - 1] + 1, l[j - 1] + (a[i - 1] !== b[j - 1]));
        if (ant && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ant[j - 2] + 1);
        n.push(v); if (v < menor) menor = v;
      }
      if (menor > max) return 9;
      ant = l; l = n;
    }
    return l[b.length];
  }

  const lista = PALAVRAS.split(' '), CERTA = new Map(lista.map((p, i) => [p, i])), EXISTE = new Set(COMUNS.split(' '));
  const frases = FRASES.map(semAcento), PARES = new Map(), COLADAS = new Map();
  frases.forEach((f) => {
    const w = f.split(/[^a-z0-9]+/).filter(Boolean), c = w.filter((x) => !LIGA.has(x));
    c.forEach((x) => c.forEach((y) => x !== y && PARES.set(x + ' ' + y, 1)));
    if (w.length > 1 && !/\d/.test(f)) { COLADAS.set(w.join(''), w.join(' ')); COLADAS.set(c.join(''), w.join(' ')); }
    // "arcondicionado portatil": também o começo da frase colado
    for (let n = 2; n < w.length; n++) if (!LIGA.has(w[n - 1]) && !/\d/.test(w.slice(0, n).join('')) && !COLADAS.has(w.slice(0, n).join(''))) COLADAS.set(w.slice(0, n).join(''), w.slice(0, n).join(' '));
  });
  const certa = (p) => CERTA.has(p) || LIGA.has(p) || CERTA.has(p.replace(/s$/, '')) || CERTA.has(p.replace(/oes$/, 'ao')) || CERTA.has(p.replace(/(?<=[rz])es$/, '')) || CERTA.has(p.replace(/ns$/, 'm')) || CERTA.has(p.replace(/(?<=[aou])is$/, 'l'));

  function consertar(p, outras) {
    if (p.length < 4 || certa(p) || NAS_FRASES.has(p)) return p;
    if (COLADAS.has(p)) return COLADAS.get(p);
    if (/ss$/.test(p) && certa(p.slice(0, -1))) return p.slice(0, -1);
    const s = som(p), existe = EXISTE.has(p) || EXISTE.has(p.replace(/s$/, '')), max = p.length >= 9 && !existe ? 2 : 1;
    let melhor = null, nota = 9;
    for (const [c, i] of CERTA) {
      if (c.length < 4 || Math.abs(c.length - p.length) > 2) continue;
      const igual = som1(c) === s, d = igual ? 0.6 : letras(p, c, max);
      if (d > max) continue;
      // "ventilado" é palavra que existe: só troca se a certa combina com o resto ("ventilado de mesa").
      // Nome raro pode ser marca (Wiwu, Bluetti): só conserta para palavra bem usada ou que combina com o resto.
      const junto = outras.some((o) => PARES.has(o + ' ' + c));
      if (!junto && !NAS_FRASES.has(c) && i > 2500) continue;
      if (p.length < 6 && c[0] !== p[0] && !igual && !junto) continue;
      if (existe && !junto) continue;
      // Primeira letra diferente é raro; palavra muito usada e que combina com as outras da busca ganha o empate.
      const n = d + (c[0] !== p[0] && !igual ? 0.7 : 0) + 0.5 * i / lista.length - (junto ? 0.8 : 0) - (NAS_FRASES.has(c) ? 0.35 : 0);
      if (n < nota) { nota = n; melhor = c; }
    }
    if (melhor || existe) return melhor || p;
    if (p.length >= 8) for (const [j, f] of COLADAS) if (som1(j) === s || letras(p, j, 1) <= 1) return f;
    return p;
  }
  const guardaSom = new Map(), som1 = (p) => { let s = guardaSom.get(p); if (s === undefined) guardaSom.set(p, s = som(p)); return s; };
  const NAS_FRASES = new Set(frases.flatMap((f) => f.split(/[^a-z]+/).filter((x) => x.length > 3)));

  const memoria = new Map(), escritos = new Map();
  // "celular até 1000 reais": o valor vira limite de preço, não palavra da busca.
  const LIMITE = / +(?:de |por |custando )?(?:ate|menos de|abaixo de|no maximo)(?: uns)? (?:r\$ ?)?(\d{1,3}(?:\.\d{3})+|\d{2,5}|\d{1,2} mil)( reais| real| contos?)?$/;
  function limite(busca) {
    const m = semAcento(busca).trim().match(LIMITE);
    if (!m) return 0;
    const v = / mil$/.test(m[1]) ? parseInt(m[1], 10) * 1000 : +m[1].replace('.', '');
    return v >= 200 || m[2] ? v : 0; // "suporte para tv até 65" é tamanho
  }
  function entender(busca) {
    if (memoria.has(busca)) return memoria.get(busca);
    const original = String(busca || '').trim();
    let s = semAcento(original).replace(/^[\s"'“”#.,;:!?*-]+|[\s.,;:!?*#-]+$/g, '').replace(/\s+/g, ' ').replace(/^(bom dia|boa tarde|boa noite|oi|ola)[ ,.!]+/, '');
    // Aspas em volta de tudo saem; a de polegada (50") fica.
    s = s.replace(/^(.*\D)["“”']+$/, '$1').trim();
    const inicio = s;
    // Título inteiro de produto (os Salvos procuram assim): não mexe.
    if (s.split(' ').length <= 14) {
      for (let i = 0; i < 6; i++) { const a = s; s = s.replace(COMECO, '').replace(FIM, '').trim() || a; if (s === a) break; }
      if (limite(busca)) s = s.replace(LIMITE, '').trim();
      escritos.set(busca, s);
      TROCAS.forEach(([de, por]) => { s = s.replace(de, por); });
      const w = s.split(/[^a-z0-9]+/).filter(Boolean);
      // "para fusadeira", "guar da roupa": duas partes que juntas são uma palavra certa.
      for (let i = 0; i + 1 < w.length; i++) if (/^[a-z]+$/.test(w[i] + w[i + 1]) && !(certa(w[i]) && certa(w[i + 1])) && CERTA.has(w[i] + w[i + 1]) && (w[i] + w[i + 1]).length > 6) s = s.replace(w[i] + ' ' + w[i + 1], w[i] + w[i + 1]);
      s = s.replace(/(^|[^a-z0-9])([a-z]{4,})(?![a-z0-9])/g, (_, a, p) => a + consertar(p, w.filter((x) => x !== p)));
      // "fogões" → "fogão", "ventiladores" → "ventilador": o nome no plural acha menos coisa.
      s = s.replace(/^[a-z]{6,}/, (p) => { if (NAS_FRASES.has(p)) return p; const u = p.replace(/oes$/, 'ao').replace(/(?<=[rz])es$/, '').replace(/ns$/, 'm').replace(/(?<=[aou])is$/, 'l'); return u !== p && CERTA.has(u) ? u : p; });
      // Depois de consertar pode aparecer conversa que estava com letra errada ("bratto").
      for (let i = 0; i < 3; i++) { const a = s; s = s.replace(COMECO, '').replace(FIM, '').trim() || a; if (s === a) break; }
    }
    const r = s && s !== inicio ? s.replace(/\s+/g, ' ').trim() : original.replace(/^[\s"'“”#.,;:!?*-]+|[\s.,;:!?*#-]+$/g, '') || original;
    if (memoria.size > 2000) { memoria.clear(); escritos.clear(); }
    memoria.set(busca, r); memoria.set(r, r);
    return r;
  }
  // Nome de produto escrito certo: não precisa procurar por outra parecida ("tamanco" não é "tamanho").
  entender.conhece = (p) => NAS_FRASES.has(p);
  // A pessoa pediu para procurar do jeito que escreveu.
  entender.semConserto = (busca) => { memoria.set(busca, busca); escritos.delete(busca); };
  entender.limite = limite;
  // Trocou alguma palavra? (Só tirar "quero comprar", acento ou plural não conta.)
  entender.consertou = (busca) => {
    const antes = semAcento(busca), junto = antes.replace(/[^a-z0-9]/g, '');
    const base = (x) => x.replace(/oes$/, 'ao').replace(/ns$/, 'm').replace(/([aeou])is$/, '$1l').replace(/([rz])es$|s$/, '$1'), eram = antes.split(/[^a-z0-9]+/);
    // Tirar ou trocar letra no fim também é trocar ("bombay" → "bomba", "orak" → "oral"); juntar partes ("guar da roupa") não é.
    const trocou = (p) => !eram.some((x) => base(x) === base(p)) && (!junto.includes(p) || eram.some((x) => x.includes(p)));
    return entender(busca) !== busca && semAcento(entender(busca)).split(/[^a-z0-9]+/).some((p) => p.length > 2 && !LIGA.has(p) && trocou(p));
  };
  // Sem a conversa, mas com as palavras que a pessoa escreveu: o app procura também assim, porque podia estar certo.
  entender.som = som;
  entender.escrito = (busca) => (entender.consertou(busca) && escritos.get(busca)) || '';
  if (no) module.exports = entender; else raiz.entender = entender;
})(typeof window !== 'undefined' ? window : globalThis);
