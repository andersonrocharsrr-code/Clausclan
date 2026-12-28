/* Entende o que a pessoa escreveu antes de procurar: tira "quero comprar", "barato"..., conserta letra errada
   ("esmerilhadera"), separa palavra colada ("arcondicionado") e troca jeitos de falar ("fone de mulher" → feminino).
   As palavras certas vêm de palavras.js, tiradas dos títulos das próprias lojas. Palavra que já é certa nunca é mexida. */
(function (raiz) {
  'use strict';
  const no = typeof module !== 'undefined' && module.exports;
  const { PALAVRAS, FRASES, COMUNS, DEIXAR = '' } = no ? require('./palavras.js') : raiz.PALAVRAS_LOJAS;
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const LIGA = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'para', 'pra', 'sem', 'por', 'em', 'e', 'a', 'o', 'as', 'os', 'um', 'uma', 'no', 'na']);

  // Conversa em volta do produto. Só tira se sobrar alguma coisa.
  const COMECO = /^(oi|ola|bom dia|boa (tarde|noite)|eu|por favor|(estou|to|tou|tava|estava) (procurando|precisando|querendo|atras|buscando|a procura)( de)?|(quero|queria|gostaria( de)?|preciso|vou|desejo|posso|quer|querendo|precisando)( de)?( (comprar|ver|achar|encontrar|procurar|buscar|saber|adquirir|pesquisar))?|procur(o|ar|e|ando)( por)?|busc(o|ar|a|que|ando)( por)?|pesquis(o|ar|a|e)|compr(ar|o|a)|achar|ach(e|a)|encontr(e|ar|a)|ver|mostr(a|e|ar)|me (mostr(a|e)|ve|da|ache|acha|manda)|tem|onde (tem|compr(ar|o|a)|(eu )?(acho|encontro|encontrar|achar|vende))|quanto (custa|e|ta|esta|sai|fica)|qual (o|a) (melhor|menor|preco|valor)( preco)?|(ver )?(o )?(menor |melhor |bom )?(preco|precos|valor|valores)( d[aeo]s?)?|(as )?(melhores|melhor|boas|boa|bom|otim[ao]|super)?\s*(ofertas?|promoc(ao|oes)|descontos?|liquidac(ao|oes))( d[aeo]s?| em| para)?|(os |as |o |a )?(melhor(es)?|mais barat[ao]s?|barat[ao]s?)( marcas? d[aeo]s?)?|algum(a)?|uns|umas|uma?|o|a|os|as|d[aeo]s?|loja d[ae]) +/;
  const FIM = /(?<!\b(?:de|para|pra|mata|contra|anti)) +(por favor|pfv?|obrigad[oa]|(com |em |na |no |de )?(super |boa |bom |otim[ao] )?(promoc(ao|oes)|ofertas?|descontos?|liquidac(ao|oes)|precos? (bom|baixo|bacana)|bom preco|preco)|(bem |mais |muito |super |bom e |boa e |bons e |boas e )*(barat(o|a|os|as|inho|inha|inhos|inhas)|em conta)|(com )?(frete|entrega) (gratis|rapida)|de (boa |otima )?qualidade|(muito )?(bom|boa|bons|boas|otim[oa]s?)|(o )?melhor(es)?( preco| marca)?|menor preco|preco( baixo)?|valor|perto de mim|na internet|online|para comprar|pra comprar|a venda|a pronta entrega|nov[oa]s?|original|hoje|urgente|agora)$/;
  // Jeitos de escrever que não são letra errada. O lado direito é como as lojas escrevem.
  // Jeito curto: "fogão 4b", "guarda roupa 6p", "máquina 12kg".
  const CURTO = [
    [/^((?:fogao|cooktop|depurador|coifa).*? \d) ?b(?:c|oc)?(?= |$)/, '$1 bocas'], [/^((?:guarda ?roupas?|armario|roupeiro|geladeira|freezer).*? \d) ?p(?:t|ts|orts?)?(?= |$)/, '$1 portas'],
    [/^maquina (?:de )?(?=\d+ ?(?:kg|quilos?|kilos?)\b)/, 'maquina de lavar '], [/^controle (?:de |da |para |pra )?(?=(?:lg|samsung|philco|aoc|tcl|semp|philips|panasonic|toshiba|hisense|multilaser|roku|gree|midea|elgin|electrolux|consul|ar condicionado|portao)$)/, 'controle remoto '],
  ];
  // "10 qiilos", "150 kios", "10 wattss": medida com letra errada depois do número.
  const MEDIDAS = ['quilos', 'kilos', 'litros', 'polegadas', 'watts', 'metros', 'bocas', 'portas', 'gavetas', 'lugares', 'lugar', 'pecas'];
  function perto(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }
  const medida = (s) => s.replace(/(\d ?[a-z]{3,}s)s(?= |$)/g, '$1').replace(/(\d) ?([a-z]{4,10})(?= |$)/g, (tudo, n, p) => { const m = certa(p) ? '' : MEDIDAS.find((x) => perto(p, x) || perto(p, x.slice(0, -1))); return m ? `${n} ${m}` : tudo; });
  // "lampada5w", "fogao mueller4b": o número grudou na palavra. Modelo ("s23", "ps5", "wh1000") não mexe.
  const soltar = (s) => s.replace(/(^| )(de|ar|tv|pc|usb|ssd|hd|led|ram|wap|lg|mor|kit|sol|po|mae|box|som|gas)(?=\d+(?:[.,]\d+)? ?(?:gb|tb|gigas?|teras?|w|watts?|kgs?|k?quilos?|kilos?|l|lts?|litros?|m|metros?|cm|btus?|pol|polegadas|hz|ml|pecas)\b)/g, '$1$2 ').replace(/^ar(?=\d{4,5}\b)/, 'ar ').replace(/^(tv (?:lg|tcl|aoc)|tv)(?=\d\d\b)/, '$1 ').replace(/(^| )([a-z]{4,})(?=\d)/g, (tudo, a, p) => (certa(p) ? `${a}${p} ` : tudo));
  // Cor escrita errada ("prto", "brnco"), só depois do nome do produto.
  const COR = [[/(?<=[a-z0-9"] )(?:prto|pret|perto|peto|preot|pretp|prteo|rpeto)(?=$| \d)/, 'preto'], [/(?<=[a-z0-9"] )prto\b/, 'preto'], [/(?<=[a-z0-9"] )brnco\b/, 'branco'], [/(?<=[a-z0-9"] )verd$/, 'verde'], [/(?<=[a-z0-9"] )(?:cina|cinz)$/, 'cinza'], [/(?<=[a-z0-9"] )(?:parta|praat|prat)$/, 'prata'], [/(?<=[a-z0-9"] )(?:prta|perta|preat|prtea)$/, 'preta'], [/(?<=[a-z0-9"] )(?:brnco|barnco|branc|brancp|bracno)$/, 'branco'], [/(?<=[a-z0-9"] )(?:brnca|barnca|bracna)$/, 'branca']];
  const CASA = '(?:frigobar|geladeira|fogao|freezer|micro ?ondas|cooktop|tenis|celular|smartphone|iphone|notebook|tablet|adega|travesseiro|ventilador|teclado|mouse|fone|headset|luminaria|cortina|vestido|camiseta|camisa|blusa|short|saia|calca|colchao|cobertor|edredom|lencol|toalha|chuveiro|gabinete|monitor|smartwatch)';
  // Erros comuns que formam outra palavra ("terna" é trena, "raça para gato" é ração): só trocam quando o resto da busca confirma.
  const CONFIRMA = [
    [/^terna(?= (?:\d|profissional|laser|a laser|aco|emborrachada|bosch|stanley|digital))/, 'trena'], [/^boma\b/, 'bomba'], [/^caia (?=(?:de |d ?agua|termica|organizadora))/, 'caixa '], [/^raca (?=(?:para |de |pra )?(?:gatos?|cachorros?|caes|cao|golden|premier|pedigree|whiskas|filhotes?|\d))/, 'racao '],
    [/^tina (?=\d|acrilica|spray|esmalte|epson|piso)/, 'tinta '], [/^alter(?:es)?\b(?! ego)/, 'halter'], [/^fogo (?=\d|vidro|inox|a gas|eletrico|industrial|preto|branco)/, 'fogao '], [/^(?:fote|fotne|fonet|font)(?= (?:\d+ ?w|atx|gamer|dell|acer|hp|lenovo|notebook|para notebook|\d+ ?v))/, 'fonte'], [/^fone (?=atx|\d{3,4} ?w)/, 'fonte '],
    [/^(fogao|cooktop)( .*?\d) boas\b/, '$1$2 bocas'], [/(\d) litos\b/, '$1 litros'], [/(?<= )(?:viro|vidor)(?= |$)/, 'vidro'], [/\bpacar\b/, 'passar'], [/\bprecao\b/, 'pressao'], [/^processador (?=alimentos\b)/, 'processador de '], [/^panel\b/, 'painel'], [/^celula(?= )/, 'celular'], [/^cont(?:rol|orle)(?= )/, 'controle'], [/^po?we ?bank/, 'power bank'],
    [/^tennis (?!de mesa)/, 'tenis '], [/^(?:stia|suita|sutian|soutien)\b/, 'sutia'], [/^h?olofotes?\b/, 'refletor'], [/^area (?=(?:para|pra|de|higienica).*gato)/, 'areia '], [/^va[cs]oura/, 'vassoura'], [/^a[kc]u?ario\b/, 'aquario'], [/\bnespreco\b/, 'nespresso'], [/\bexpreco\b/, 'expresso'], [/^comida (?:de|para|pra) (?=gato|cachorro|caes)/, 'racao para '], [/^motor de luz\b/, 'gerador de energia'],
    [/\b(?:whiksy|whisyk|wisky|uisk[iy])\b/, 'whisky'], [/\bgorwth\b/, 'growth'], [/(?<=\b(?:ipad|iphone|watch|macbook) )appel\b|\bappel(?= (?:ipad|iphone|watch|macbook))/, 'apple'], [/\bcolagen\b/, 'colageno'], [/\bquene\b/, 'queen'], [/^(tanquinho|depurador|cooktop|coifa|lavadora|fogao|adega)( .*?)?\bsugar\b/, '$1$2suggar'], [/^cadeira game\b/, 'cadeira gamer'], [/^(?:drome|dorne|dronne)\b/, 'drone'],
    [/^portatil carregador\b/, 'carregador portatil'], [new RegExp('^(' + CASA + ' (?:.* )?)(?:braco|banco)(?= \\d|$| (?:samsung|electrolux|midea|consul|philco|lg|feminino|masculino)\\b)'), '$1branco'], [new RegExp('^(' + CASA + ' (?:.* )?)(?:peto|perto|pret)(?= )'), '$1preto'], [/^(aspirador de po|cadeira gamer|caixa de som|ar condicionado|air fryer) (?:peto|perto|pret)\b/, '$1 preto'],
  ];
  // Número falado ("quatrocentos litros", "um tera", "doze mil btus"), como sai na busca por voz.
  const N1 = 'um uma dois duas tres quatro cinco seis sete oito nove dez onze doze treze quatorze catorze quinze dezesseis dezessete dezoito dezenove vinte trinta quarenta cinquenta sessenta setenta oitenta noventa cem cento duzentos duzentas trezentos trezentas quatrocentos quatrocentas quinhentos quinhentas seiscentos seiscentas setecentos setecentas oitocentos oitocentas novecentos novecentas'.split(' ');
  const N2 = [1, 1, 2, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 14, 15, 16, 17, 18, 19, 20, 30, 40, 50, 60, 70, 80, 90, 100, 100, 200, 200, 300, 300, 400, 400, 500, 500, 600, 600, 700, 700, 800, 800, 900, 900];
  const NUM = '(?:' + [...N1].sort((a, b) => b.length - a.length).join('|') + '|mil)', FALA = NUM + '(?: (?:e )?' + NUM + ')*';
  const UNIDADE = '(?:litros?|quilos?|kilos?|gramas?|watts?|polegadas?|btus?|gigas?|gb|teras?|tb|centimetros?|metros?|bocas?|portas?|lugares|lugar|gavetas?|mah|miliamperes?|amperes?|volts?|hertz|pecas?|unidades?|folhas?|ml|mililitros?|cabecas?|degraus?|pessoas|velocidades|cadeiras|andares|prateleiras|vagas|marchas)';
  const contar = (t) => { let total = 0, parte = 0; t.split(' ').forEach((p) => { if (p === 'mil') { total += (parte || 1) * 1000; parte = 0; } else if (p !== 'e') parte += N2[N1.indexOf(p)]; }); return total + parte; };
  const MEIO = new RegExp(`(^| )(${FALA}|\\d+) (litros?|quilos?|metros?) e meio(?= |$)`, 'g'), FALADO = new RegExp(`(^| )(${FALA})(?= ${UNIDADE}(?: |$))`, 'g');
  const FALADO2 = new RegExp(`(^|.* )((?:smart )?tv|televisao|monitor|iphone|play ?station|play|ps|redmi note|redmi|galaxy [as]|tamanho|numero|aro) (${FALA})(?= |$)`);
  const numeros = (s) => s.replace(new RegExp(`(\\d) mil(?= ${UNIDADE})`, 'g'), '$1000').replace(MEIO, (_, a, n, u) => `${a}${/^\d/.test(n) ? n : contar(n)},5 ${u}`).replace(FALADO, (_, a, n) => a + contar(n))
    .replace(FALADO2, (tudo, a, p, n) => (/^(um|uma)$/.test(n) ? tudo : `${a}${p}${/ [as]$/.test(p) ? '' : ' '}${contar(n)}`));
  // Mais conversa: "vc tem...", "qual ... comprar", "para presente", "em 12x", "na cor preto", "da marca Wap".
  const CORES = '(?:pret[oa]|branc[oa]|prata|inox|cinza|azul|vermelh[oa]|rosa|verde|bege|marrom|dourad[oa]|rox[oa]|amarel[oa]|laranja|lilas|vinho|nude|grafite|madeira|freijo|carvalho|colorid[oa])';
  const PAPO = [
    [/^(?:sera que )?(?:vcs?|voces?|ces?|ai|la|ainda) (?:tem|teria|vendem?|trabalham? com)(?: ai)? /, ''], [/^(?:ta|esta|custa|sai) quanto (?:a |o |uma? )?|^quanto (?:ta|esta) (?:a |o |uma? )?/, ''], [/^(?:pode |vc pode |voce pode )?me (?:ajudar?|ajude) a (?:achar|encontrar|comprar|escolher) (?:uma? )?/, ''],
    [/^qual (?:o |a |e o |e a )?(?:melhor |bom |boa )?(.+?) (?:para |pra |eu |devo |vale a pena )*(?:comprar|escolher)$/, '$1'], [/ (?:para|pra) (?:mim|eu comprar|eu)$/, ''],
    [/ que (?:seja |e |sejam )?(?:muito )?(?:bom|boa|bons|boas|preste|presta|prestem|dure|dura|duravel|resistente|funcione|funciona)(?: mesmo)?$/, ''], [/(?<!\b(?:caixas?(?! ?(?:de som|d ?agua|termica|organizadora))|papel|papeis|embalage[mn]s?|sacolas?|sacos?|sacos?|fitas?|lacos?|cestas?|cartao(?! de memoria)|kit|caneca)\b.*) (?:para|pra|de) (?:dar de )?presente(?: d.*)?$/, ''],
    [/ (?:para|pra) (?:a |o )?(?:minha|meu|nossa|nosso) (?:casa|mae|pai|esposa|esposo|marido|mulher|namorad[oa]|filh[oa]|irma|irmao|avo|apartamento|ape|amig[oa]|sogra|sogro|lar)$/, ''], [/ (?:para|pra) (?:hoje|amanha|ja)$/, ''],
    [/ (?:(?:em|ate|de) )*\d{1,2} ?x(?: sem juros| no cartao)*$/, ''], [/ (?:parcelad[oa]s?|a vista|sem juros|no (?:pix|cartao|boleto|carne)|(?:com |de )?garantia|(?:em |de |na )?(?:uma )?lojas? (?:confiavel|confiaveis|segura)|(?:com |de )?(?:bom |otimo |melhor )?custo[ -]beneficio|(?:com |de |por )?(?:um )?(?:bom|menor|melhor|otimo) (?:preco|valor)|(?:em|no|para|pra|entrega em|que entrega em) (?:rio branco|acre|boca do acre|manaus|porto velho))$/, ''],
    [new RegExp(' (?:(?:na|da|de|em) )?cor (?:de )?(?=' + CORES + '\\b)'), ' '], [/ (?:d[ae] )?marca (?!texto|pagina|passo|dagua|d agua)(?=[a-z])/, ' '],
    [/^cadeirinha (?=de (?:escritorio|plastico|praia|madeira|jantar|balanco))/, 'cadeira '], [/^cadeirinha (?=gamer|presidente)/, 'cadeira '], [/^caixinha (?=(?:de som|d ?agua|termica|organizadora))/, 'caixa '], [/^(?:mesinha)\b/, 'mesa'], [/^(?:panelinha)\b/, 'panela'], [/^(?:geladeirinha)\b/, 'geladeira'], [/^(?:garrafinha)\b/, 'garrafa'], [/^(?:bolsinha)\b/, 'bolsa'], [/^(?:tapetinho)\b/, 'tapete'], [/^(?:armarinho)\b(?! de costura)/, 'armario'], [/^(?:caminha)\b/, 'cama'], [/^(?:fogaozinho)\b/, 'fogao'], [/^(?:vestidinho)\b/, 'vestido'], [/^(?:celularzinho)\b/, 'celular'], [/^(?:sofazinho)\b/, 'sofa'], [/^(?:ventiladorzinho)\b/, 'ventilador'],
  ];
  const papo = (s) => { for (let i = 0; i < 4; i++) { const a = s; PAPO.forEach(([de, por]) => { s = s.replace(de, por).trim() || s; }); if (s === a) break; } return s; };
  const TROCAS = [
    [/^consol\b/, 'console'], [/^guardas roupas?\b/, 'guarda-roupa'], [/^sandalias? rasteirinhas?\b/, 'rasteirinha'], [/^cloro (?:para|pra|de) piscina\b/, 'cloro piscina'], [/^(?:amazon )?fire ?tv$/, 'fire tv stick'], [/^fogao (?:de |por )?inducao\b/, 'cooktop inducao'], [/^carregador ([a-z]+) portatil$/, 'carregador portatil $1'], [/\bfuraderia\b/, 'furadeira'], [/\bhreing\b/, 'hering'], [/^shot (?!glass)/, 'short '], [/\bpanela de preca?(?:o|ao)\b/, 'panela de pressao'], [/^beco (?!de\b)/, 'berco '],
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
    // "Boa pra coluna", "que tira foto boa": o que as lojas escrevem no lugar.
    [/^(cadeira|colchao)(?: boa| bom)? (?:de|para|pra) (?:a )?(?:coluna|costas)\b/, '$1 ortopedico'], [/^cadeira ortopedico/, 'cadeira ergonomica'], [/^travesseiro (?:bom )?(?:de|para|pra) (?:dor (?:no|de) )?(?:o )?pescoco\b/, 'travesseiro cervical'],
    [/^(celular|smartphone|telefone) (?:com|que tem|que tira|de) (?:(?:boa|otima) )?(?:camera|fotos?|bateria)(?: boas?)?$/, '$1'], [/^(notebook|computador|tablet|celular) (?:bom )?(?:de|para|pra) (?:estudar|estudos?|trabalhar|trabalho|faculdade|escola)$/, '$1'],
    [/^(fone)(?: de ouvido)? (?:bom )?(?:de|para|pra) (?:correr|corrida|academia|treinar|treino)\b/, 'fone esportivo'], [/^sapato (?:de|para|pra) (?:trabalhar|trabalho|servico)\b/, 'sapato de seguranca'], [/^roupas? (?:de|para|pra) (?:gravida|gestante)s?\b/, 'roupa gestante'],
    [/^roupas? de academia\b/, 'conjunto fitness'], [/^relogio que (?:mede|ve|tira)(?: a)? pressao\b/, 'smartwatch'], [/^(?:robo|robozinho) (?:de|que|para|pra) (?:limpar?|varrer?|passa pano)(?: a)?(?: casa| chao| pano)?\b|^aspirador que passa pano\b/, 'robo aspirador'],
    [/^(?:negocio|coisa|trem|aparelho|maquina|panela|fritadeira) (?:(?:que|q|de|para|pra) )?(?:frita(?:r)? )?sem oleo\b/, 'air fryer'], [/^forninho\b/, 'forno'], [/^fogao de mesa\b/, 'cooktop'], [/^geladeira (?:de|para|pra) (?:bebidas?|cervejas?)\b/, 'cervejeira'],
    [/^maquina de fazer gelo\b/, 'maquina de gelo'], [/^(?:maquina|aparelho|maquininha) (?:de|para|pra) (?:tirar|cortar|aparar) (?:os )?pel(?:o|os)\b/, 'aparador de pelos'], [/^aparelho (?:de|para|pra) depilar\b/, 'depilador'], [/^aparelho (?:de|para|pra) (?:fazer )?massagem\b/, 'massageador'],
    [/^aparelho (?:de|para|pra) (?:surdez|ouvir|audicao)\b/, 'aparelho auditivo'], [/^maquin(?:a|inha) de cartao\b/, 'maquininha de cartao'], [/\bcx (?=de som)/g, 'caixa '], [/^cel (?=[a-z])/, 'celular '], [/^liquidifica$/, 'liquidificador'], [/^manger?a(?= de| \d|$)/, 'mangueira'],
    [/^ventilado (?=(de|do)\b)/, 'ventilador '], [/\bpilhas? palito\b/g, 'pilha aaa'], [/^bateria (?:cr ?)?(2032|2025|2016)\b/, 'bateria cr$1'], [/^bateria (?:de|para|pra) relogio\b/, 'bateria cr2032'], [/^cabo (?:de|para|pra) carregar (?:o )?/, 'cabo carregador '], [/^motorol+a g ?(\d)/, 'motorola moto g$1'],
    [/^edge (?=[2-9]0)/, 'motorola edge '], [/^carregador (?!portat|de pilha|veicular)(?:de celular )?(?=(?:.* )?\d{4,5} ?mah\b)/, 'carregador portatil '], [/^carregador (?=.*\bportatil\b.*mah|.*mah.*\bportatil\b)/, 'carregador portatil '], 
    [/^ventilado$/, 'ventilador'], [/^carregado (?=(de|do|da|para|pra|port|cel|turbo|iphone|tipo|rapido)[a-z]*\b)/, 'carregador '], [/^(oculos) de so[ul]\b/, '$1 de sol'], [/^(wey|uei|uey|way) ?(prot[a-z]+)?$/, 'whey protein'], [/^bonequ?as?$/, 'boneca'], [/\bsuper bonder\b/g, 'cola super bonder'],
    [/\b(pra|p\/)(?= )/g, 'para'], [/\b(d|p) (?=\w)/g, ''],
    [/(\d) ?mil ?btus?\b/g, '$1000 btus'], [/^(ar(?: |-).*\d) ?mil\b/, '$1000 btus'], [/^ar (?=(9|12|18|24|30)000\b)/, 'ar condicionado '], [/(\d) ?mil\b/g, '$1000'], [/(\d) ?(teras?|terabytes?)\b/g, '$1tb'], [/(\d) ?(gigas?|gigabytes?|gbs)\b/g, '$1gb'],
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
    [/\b(ferro) (?:de passar roupas?|eletrico)$/g, '$1 de passar'], [/^ferro (?:de passar (?:roupas? )?)?a? ?vapor$/, 'ferro de passar a vapor'], [/^copos$/, 'jogo de copos'], [/^talheres$/, 'jogo de talheres'],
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

  const lista = PALAVRAS.split(' '), CERTA = new Map(lista.map((p, i) => [p, i])), EXISTE = new Set(COMUNS.split(' ')), INTEIRA = new Set(DEIXAR.split(' '));
  const frases = FRASES.map(semAcento), PARES = new Map(), COLADAS = new Map();
  frases.forEach((f) => {
    const w = f.split(/[^a-z0-9]+/).filter(Boolean), c = w.filter((x) => !LIGA.has(x));
    c.forEach((x) => c.forEach((y) => x !== y && PARES.set(x + ' ' + y, 1)));
    if (w.length > 1 && !/\d/.test(f)) { COLADAS.set(w.join(''), w.join(' ')); COLADAS.set(c.join(''), w.join(' ')); }
    // "arcondicionado portatil": também o começo da frase colado
    for (let n = 2; n < w.length; n++) if (!LIGA.has(w[n - 1]) && !/\d/.test(w.slice(0, n).join('')) && !COLADAS.has(w.slice(0, n).join(''))) COLADAS.set(w.slice(0, n).join(''), w.slice(0, n).join(' '));
  });
  const certa = (p) => CERTA.has(p) || LIGA.has(p) || CERTA.has(p.replace(/s$/, '')) || CERTA.has(p.replace(/oes$/, 'ao')) || CERTA.has(p.replace(/(?<=[rz])es$/, '')) || CERTA.has(p.replace(/ns$/, 'm')) || CERTA.has(p.replace(/(?<=[aou])is$/, 'l'));

  // Tudo junto ("torneirapreto", "vestidoinfantil"): começa por nome de produto e o resto é todo palavra certa.
  const PEQUENAS = new Set(['aoc', 'mor', 'tcl', 'aro', 'sol', 'aco', 'rosa', 'azul', 'inox', 'ipad', 'pre', 'sem', 'fio', 'pc', 'tv', 'ar', 'led', 'usb', 'ssd', 'lg', 'wap', 'jbl', 'hp', 'cama', 'mesa', 'de', 'para']);
  function separar(p) {
    const achar = (r, prim) => {
      if (!r) return [];
      for (let n = r.length; n > 1; n--) {
        const c = r.slice(0, n); if (!(PEQUENAS.has(c) || (n > 3 && (prim ? NAS_FRASES.has(c) || (n > 5 && (CERTA.get(c) ?? 9e9) < 1500) : certa(c) && (CERTA.get(c) ?? CERTA.get(c.replace(/s$/, '')) ?? 9e9) < 9000)))) continue;
        const f = achar(r.slice(n), false); if (f && !(f.length === 1 && f[0].length < 4 && !PEQUENAS.has(f[0]))) return [c, ...f];
      }
      return null;
    };
    const f = achar(p, true); return f && f.length > 1 && f.length < 5 ? f.join(' ') : '';
  }
  const existe0 = (p) => EXISTE.has(p) || /^(?!micro ?ondas|microfone|smartwatch|motosserra|mini ?system)(?:super|ultra|micro|mini|moto|smart|video|power)/.test(p);
  function consertar(p, outras) {
    if (INTEIRA.has(p)) return p;
    if (/[^s]ss$/.test(p) && p.length > 5 && !/(fitness|wireless|business|stainless|express|princess|cross|wellness|seamless)$/.test(p) && certa(p.slice(0, -1))) return p.slice(0, -1);
    if (p.length < 4 || certa(p) || NAS_FRASES.has(p)) return p;
    if (COLADAS.has(p)) return COLADAS.get(p);
    if (/ss$/.test(p) && certa(p.slice(0, -1))) return p.slice(0, -1);
    const peq = /inh[oa]s?$/.test(p) && [p.replace(/z?inh[oa]s?$/, ''), p.replace(/inh([oa])s?$/, '$1')].find((x) => x.length > 3 && certa(x)); if (peq) return peq; // "lampadinha"
    const partes = p.length >= 8 && !existe0(p) && separar(p); if (partes) return partes;
    const s = som(p), existe = EXISTE.has(p) || EXISTE.has(p.replace(/s$/, '')), max = p.length >= 6 && !existe ? 2 : 1;
    let melhor = null, nota = 9;
    for (const [c, i] of CERTA) {
      if (c.length < 4 || Math.abs(c.length - p.length) > 2) continue;
      const igual = som1(c) === s, d = igual ? 0.6 : letras(p, c, max);
      if (d > max) continue;
      // Dois erros numa palavra curta: só para nome muito usado ou que combina com o resto, e começando pela mesma letra.
      if (d > 1 && p.length < 9 && (c[0] !== p[0] || c.length < 6 || !(NAS_FRASES.has(c) || outras.some((o) => PARES.has(o + ' ' + c))) || i > 1200)) continue;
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
  // "celular até 1000 reais", "tv por 1500", "tênis entre 200 e 300": o valor vira limite de preço, não palavra da busca.
  const POR_EXTENSO = { cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500, seiscentos: 600, setecentos: 700, oitocentos: 800, novecentos: 900, cinquenta: 50, um: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10 };
  const EXT = Object.keys(POR_EXTENSO).join('|'), VALOR = `(?:r\\$? ?)?((?:\\d{1,3}(?:\\.\\d{3})+|\\d+)(?:,\\d{1,2})?(?: ?mil)?|(?:(?:${EXT}) )?mil(?: e (?:${EXT}))?|${EXT})`, REAIS = '( ?reais| ?real| ?contos?| ?pila| ?r\\$)?';
  const ATE = new RegExp(` +(?:de |por |custando |com )?(?:ate|menos de|menos que|abaixo de|(?:no )?maximo(?: de)?)(?: uns)? ${VALOR}${REAIS}$`);
  const ENTRE = new RegExp(` +(?:entre|de) ${VALOR}${REAIS} (?:e|a|ate) ${VALOR}${REAIS}$`), POR = new RegExp(` +(de|por|com|na faixa de|uns)(?: uns)? ${VALOR}${REAIS}$`);
  function valor(t) {
    if (/^\d/.test(t)) { const n = parseFloat(t.replace(/ ?mil$/, '').replace(/\./g, '').replace(',', '.')); return / ?mil$/.test(t) ? n * 1000 : n; }
    if (!/\bmil\b/.test(t)) return POR_EXTENSO[t] || 0;
    const [antes, depois] = t.split(/ ?\bmil\b(?: e )?/); return (POR_EXTENSO[antes] || 1) * 1000 + (POR_EXTENSO[depois] || 0); // "dois mil e quinhentos"
  }
  // Devolve { min, max, sobra } ou nada. Número pequeno sem "reais" é tamanho ("suporte para tv até 65").
  function precoPedido(busca) {
    const t = semAcento(busca).trim().replace(/\s+/g, ' ').replace(/ no pix$/, '').replace(/[ .,;!?]+$/, '');
    let m = t.match(ENTRE);
    if (m) { const a = valor(m[1]), b = valor(m[3]), k = / ?mil$/.test(m[3]) && a < 20 ? a * 1000 : a; if (k < b && (m[2] || m[4] || (/ entre /.test(m[0]) && b >= 200))) return { min: k, max: b, sobra: t.slice(0, m.index) }; }
    if ((m = t.match(ATE))) { const v = valor(m[1]); if (v >= 200 || m[2] || /r\$/.test(m[0])) return { min: 0, max: v, sobra: t.slice(0, m.index) }; }
    // "celular de 800 reais", "tv por 1500"; "power bank de 20000" não é preço.
    if ((m = t.match(POR))) { const v = valor(m[2]); if (m[3] || /r\$/.test(m[0]) || (m[1] === 'por' && v >= 200)) return { min: 0, max: v, sobra: t.slice(0, m.index) }; }
    if ((m = t.match(new RegExp(` +${VALOR}( ?reais| ?contos)$`)))) return { min: 0, max: valor(m[1]), sobra: t.slice(0, m.index) };
    return null;
  }
  const limite = (busca) => (precoPedido(busca) || { max: 0 }).max;
  limite.min = (busca) => (precoPedido(busca) || { min: 0 }).min;
  function entender(busca) {
    if (memoria.has(busca)) return memoria.get(busca);
    const original = String(busca || '').trim().replace(/^["“”'](.*?)["“”']+$/, '$1').trim(); // "redmi note 13" entre aspas não é 13 polegadas
    let s = semAcento(original).replace(/^[\s"'“”#.,;:!?*-]+|[\s.,;:!?*#-]+$/g, '').replace(/\s+/g, ' ').replace(/^(bom dia|boa tarde|boa noite|oi|ola)[ ,.!]+/, '');
    // Aspas em volta de tudo saem; a de polegada (50") fica.
    s = s.replace(/^(.*\D)["“”']+$/, '$1').trim();
    const inicio = s;
    // Título inteiro de produto (os Salvos procuram assim): não mexe.
    if (s.split(' ').length <= 14) {
      if (!/ /.test(s) && /-.*-|-\d/.test(s) && (certa(s.split('-')[0]) || /^(ar|tv|pc)-/.test(s))) s = s.replace(/-/g, ' '); // "air-fryer-5-litros"
      else if (/^[a-z]+-[a-z]+$/.test(s) && !COLADAS.has(s.replace('-', '')) && s.split('-').every((p) => certa(p) && p.length > 3)) s = s.replace('-', ' ');
      s = s.replace(/^([a-z]{4,}) \1\b/, '$1');
      // "cadeiragamer120kg", "copo473mlstanley": tudo junto com a medida no meio.
      if (!/[ -]/.test(s) && /^[a-z]{4,}\d/.test(s)) s = s.replace(/^([a-z]{4,})(\d+(?:[.,]\d+)?)(bocas?|portas?|metros?|lugares|gavetas?|pecas|polegadas|quilos?|kilos?|kgs?|litros?|lts?|l|watts|w|hz|gb|tb|ml|cm|mm|m|g|v|b|x)?(?![a-z]?\d)([a-z]{3,})?$/, (tudo, p, n, u, r) => { const a = COLADAS.get(p) || separar(p) || (certa(p) || NAS_FRASES.has(p) ? p : ''), z = r ? separar(r) || (certa(r) ? r : '') : ''; return a && (u || r) && (!r || z) ? `${a} ${n}${(u || '').length > 3 ? ' ' : ''}${u || ''}${z ? ' ' + z : ''}` : tudo; });
      s = numeros(s).replace(/(\d) ?hertz\b/g, '$1 hz').replace(/(\d), ?(?=[a-z])/g, '$1 ').replace(/(\d) ?centimetros?\b/g, '$1 cm').replace(/(\d) ?volts?\b/g, '$1v');
      for (let i = 0; i < 6; i++) { const a = s; s = papo(s).replace(COMECO, '').replace(FIM, '').trim() || a; if (s === a) break; }
      const pedido = precoPedido(s); if (pedido) { s = pedido.sobra; for (let i = 0; i < 6; i++) { const a = s; s = papo(s).replace(COMECO, '').replace(FIM, '').trim() || a; if (s === a) break; } }
      escritos.set(busca, s);
      s = medida(soltar(s)); [...COR, ...CONFIRMA].forEach(([de, por]) => { s = s.replace(de, por); });
      // Cor com dois erros no fim ("prrteo", "brqnco"): tem que ter as letras principais dela.
      s = s.replace(/(?<=[a-z0-9] )[a-z]{4,8}$/, (p) => { if (certa(p) || EXISTE.has(p) || INTEIRA.has(p)) return p; const c = [['preto', /^p(?=.*r)(?=.*t)/], ['preta', /^p(?=.*r)(?=.*t).*a$/], ['branco', /^b(?=.*r)(?=.*n)(?=.*c)/], ['vermelho', /^v(?=.*r)(?=.*m).*l/], ['marrom', /^m(?=.*r).*m$/], ['amarelo', /^a(?=.*m)(?=.*r)(?=.*l)/]].filter(([x, re]) => re.test(p) && letras(p, x, 2) <= 2).pop(); return c ? c[0] : p; });
      TROCAS.forEach(([de, por]) => { s = s.replace(de, por); });
      const w = s.split(/[^a-z0-9]+/).filter(Boolean);
      // "para fusadeira", "guar da roupa": duas partes que juntas são uma palavra certa.
      for (let i = 0; i + 1 < w.length; i++) if (/^[a-z]+$/.test(w[i] + w[i + 1]) && !(certa(w[i]) && certa(w[i + 1])) && CERTA.has(w[i] + w[i + 1]) && (w[i] + w[i + 1]).length > 6) s = s.replace(w[i] + ' ' + w[i + 1], w[i] + w[i + 1]);
      s = s.replace(/(^|[^a-z0-9])([a-z]{4,})(?![a-z0-9])/g, (_, a, p) => a + consertar(p, w.filter((x) => x !== p)));
      // "fogões" → "fogão", "ventiladores" → "ventilador": o nome no plural acha menos coisa.
      s = s.replace(/^[a-z]{6,}/, (p) => { if (NAS_FRASES.has(p)) return p; const u = p.replace(/oes$/, 'ao').replace(/(?<=[rz])es$/, '').replace(/ns$/, 'm').replace(/(?<=[aou])is$/, 'l'); return u !== p && CERTA.has(u) ? u : p; });
      CURTO.forEach(([de, por]) => { s = s.replace(de, por); });
      // Depois de consertar pode aparecer conversa que estava com letra errada ("bratto").
      for (let i = 0; i < 3; i++) { const a = s; s = papo(s).replace(COMECO, '').replace(FIM, '').trim() || a; if (s === a) break; }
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
