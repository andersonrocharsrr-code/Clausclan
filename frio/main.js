// Companhia do Frio
// WHATSAPP: número com DDI + DDD, só dígitos. Ex.: (62) 99999-9999 → '5562999999999'.
// Número da Companhia do Frio: +55 62 9524-4268.
const WHATSAPP = '556295244268';

// Contador de toques no WhatsApp (cloudflare/frio-contador). Só conta números por dia:
// não manda nome, telefone nem nada da pessoa. Em teste no computador (localhost) não conta.
const CONTADOR = 'https://frio-contador.andersonrocharsrr.workers.dev/t';
const contar = (dados) => {
  if (!/(github\.io|companhiadofrio\.pages\.dev|companhiadofrio\.com\.br)$/.test(location.hostname) || !navigator.sendBeacon) return;
  try { navigator.sendBeacon(CONTADOR, new Blob([JSON.stringify(dados)], { type: 'text/plain' })); } catch {}
};


// Todos os botões "Pedir orçamento" e os cartões de serviço abrem o WhatsApp com a mensagem pronta.
for (const a of document.querySelectorAll('.js-zap')) {
  const msg = encodeURIComponent(a.dataset.msg || 'Olá, Companhia do Frio! Vim pelo site e gostaria de informações sobre serviços e orçamentos.');
  a.href = `https://wa.me/${WHATSAPP}?text=${msg}`;
  a.target = '_blank';
  a.rel = 'noopener';
}

document.getElementById('ano').textContent = new Date().getFullYear();

// Seções aparecem uma vez ao entrar na tela.
const revelar = document.querySelectorAll('.revela');
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver((itens) => {
    for (const it of itens) {
      if (it.isIntersecting) { it.target.classList.add('visto'); io.unobserve(it.target); }
    }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  revelar.forEach((el) => io.observe(el));
} else {
  revelar.forEach((el) => el.classList.add('visto'));
}

// Barra fixa do WhatsApp: some enquanto os botões da abertura estão na tela
// e também na chamada final e no rodapé (para não ter dois botões iguais juntos
// nem cobrir o rodapé, que já tem o WhatsApp).
const barra = document.querySelector('.barra-zap');
const vigiar = [document.querySelector('.hero-acoes'), document.querySelector('.final'), document.querySelector('.rodape')];
if (barra && 'IntersectionObserver' in window) {
  const vis = new Map();
  barra.classList.add('escondida');
  const io2 = new IntersectionObserver((itens) => {
    for (const it of itens) vis.set(it.target, it.isIntersecting);
    barra.classList.toggle('escondida', [...vis.values()].some(Boolean));
  });
  vigiar.forEach((el) => el && io2.observe(el));
}

// Marcas: com movimento liberado, vira uma faixa que passa sozinha.
// As cópias das logos são só visuais (escondidas do leitor de tela).
const faixa = document.querySelector('.marcas-faixa');
const semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (faixa && !semMovimento) {
  const lista = faixa.querySelector('.marcas-lista');
  const originais = [...lista.children];
  const copiar = () => originais.forEach((li) => {
    const c = li.cloneNode(true);
    c.setAttribute('aria-hidden', 'true');
    c.querySelector('img').alt = '';
    lista.appendChild(c);
  });
  // total 6 voltas (4 originais + 5 cópias de 4): a animação anda metade = 3 voltas
  for (let i = 0; i < 5; i++) copiar();
  faixa.classList.add('anda');
  // no celular: tocar segura a faixa, soltar volta a andar
  faixa.addEventListener('touchstart', () => faixa.classList.add('parada'), { passive: true });
  faixa.addEventListener('touchend', () => faixa.classList.remove('parada'), { passive: true });
  faixa.addEventListener('touchcancel', () => faixa.classList.remove('parada'), { passive: true });
}

// ---------- "Qual é o problema?" ----------
// Tocar num cartão de serviço abre uma janela que cresce a partir do cartão.
// O cliente marca o defeito (e, se quiser, marca, casa/comércio e bairro) e o
// botão já leva ao WhatsApp com tudo escrito para o técnico.
// Sem JavaScript, o cartão continua abrindo o WhatsApp direto (link normal).
let servicoAberto;
// Cada opção: [ícone, texto do botão, tipo, texto na mensagem (opcional)].
// tipo 'p' = problema do aparelho (vai em "Problema:"); 'q' = serviço que a pessoa quer (vai em "Quero:");
// 'o' = outro (linha "Outro:" para a pessoa escrever).
const SERVICOS = {
  geladeira: {
    titulo: 'Conserto de Geladeira e Freezer', icone: 'thermometer-cold',
    opcoes: [
      ['thermometer-hot', 'Não gela ou gela pouco', 'p'], ['power', 'Não liga', 'p'],
      ['speaker-high', 'Faz barulho', 'p'], ['snowflake', 'Junta muito gelo', 'p'],
      ['drop', 'Vazando água', 'p'], ['lightning', 'Desliga sozinha', 'p'],
      ['door-open', 'Porta não veda', 'p'], ['question', 'Outro problema', 'o'],
    ],
  },
  horizontal: {
    titulo: 'Freezer Horizontal', icone: 'package',
    opcoes: [
      ['thermometer-hot', 'Não congela', 'p'], ['power', 'Não liga', 'p'],
      ['speaker-high', 'Faz barulho', 'p'], ['snowflake', 'Junta muito gelo', 'p'],
      ['door-open', 'Tampa não veda', 'p'], ['drop', 'Vazando água', 'p'],
      ['lightning', 'Desarma o disjuntor', 'p'], ['question', 'Outro problema', 'o'],
    ],
  },
  cervejeira: {
    titulo: 'Freezer Cervejeira', icone: 'beer-bottle',
    opcoes: [
      ['thermometer-hot', 'Cerveja não gela', 'p'], ['snowflake', 'Congela demais', 'p', 'congela a cerveja'],
      ['warning', 'Erro no visor', 'p'], ['power', 'Não liga', 'p'],
      ['speaker-high', 'Faz barulho', 'p'], ['door-open', 'Porta não veda', 'p'],
      ['question', 'Outro problema', 'o'],
    ],
  },
  chopeira: {
    titulo: 'Chopeira', icone: 'beer-stein',
    pergunta: 'Do que você precisa?',
    opcoes: [
      ['spray-bottle', 'Sanitização de rotina', 'q', 'sanitização de rotina'],
      ['thermometer-hot', 'Chope saindo quente', 'p'], ['wind', 'Muita espuma', 'p'],
      ['smiley-sad', 'Gosto estranho', 'p'], ['drop', 'Vazamento', 'p'],
      ['power', 'Não liga', 'p'], ['question', 'Outro problema', 'o'],
    ],
  },
  instalacao: {
    titulo: 'Instalação de Ar-Condicionado', icone: 'snowflake',
    pergunta: 'Do que você precisa?',
    opcoes: [
      ['plus-circle', 'Instalar aparelho novo', 'q'], ['arrows-out-cardinal', 'Mudar de lugar', 'q', 'mudar o aparelho de lugar'],
      ['fan', 'Mais de um aparelho', 'q'], ['toolbox', 'Suporte e tubulação', 'q'],
      ['wrench', 'Desinstalar', 'q', 'desinstalar aparelho'], ['question', 'Ajuda para escolher os BTUs', 'q'],
    ],
  },
  limpeza: {
    titulo: 'Limpeza e Higienização de Ar-Condicionado', icone: 'wind',
    pergunta: 'Do que você precisa?',
    opcoes: [
      ['calendar-check', 'Limpeza de rotina', 'q'], ['smiley-sad', 'Cheiro ruim', 'p', 'cheiro ruim'],
      ['drop', 'Pingando água', 'p'], ['thermometer-hot', 'Gelando pouco', 'p'],
      ['fan', 'Mais de um aparelho', 'q'], ['question', 'Outro', 'o'],
    ],
  },
  'conserto-ar': {
    titulo: 'Conserto de Ar-Condicionado', icone: 'wrench',
    opcoes: [
      ['thermometer-hot', 'Não gela', 'p'], ['drop', 'Pingando água', 'p'],
      ['power', 'Não liga', 'p'], ['speaker-high', 'Faz barulho', 'p'],
      ['smiley-sad', 'Cheiro ruim', 'p'], ['warning', 'Luz piscando ou erro', 'p', 'luz piscando ou erro no visor'],
      ['lightning', 'Desliga sozinho', 'p'], ['question', 'Outro problema', 'o'],
    ],
  },
  camara: {
    titulo: 'Câmara Fria e Balcão do Comércio', icone: 'warehouse', local: 'Comércio',
    pergunta: 'Do que você precisa?',
    opcoes: [
      ['thermometer-hot', 'Não está gelando', 'p'], ['bell-ringing', 'Temperatura subindo', 'p'],
      ['snowflake', 'Formando muito gelo', 'p'], ['door-open', 'Porta não veda', 'p'],
      ['speaker-high', 'Barulho no motor', 'p'], ['plus-circle', 'Montagem nova', 'q', 'montagem de câmara fria ou balcão novo'],
      ['calendar-check', 'Manutenção preventiva', 'q'], ['question', 'Outro problema', 'o'],
    ],
  },
};
const MARCAS = ['Midea', 'Consul', 'Brastemp', 'Electrolux', 'Metalfrio', 'Gelopar', 'Outra', 'Não sei'];
const LOCAIS = [['house', 'Casa'], ['storefront', 'Comércio']];

const dlg = document.getElementById('pedido');
if (dlg && typeof dlg.showModal === 'function') {
  const $ = (id) => document.getElementById(id);
  const elDef = $('op-defeitos'), elMarca = $('op-marca'), elLocal = $('op-local');
  const enviar = $('pedido-enviar'), enviarTxt = $('pedido-enviar-txt'), direto = $('pedido-direto');
  const bairro = $('pedido-bairro'), caixa = dlg.querySelector('.pedido-in');
  let atual = null, cartaoAberto = null;

  const botaoOpcao = (icone, texto, classe, tipo, naMsg) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = classe; b.setAttribute('aria-pressed', 'false'); b.dataset.valor = texto;
    if (tipo) { b.dataset.tipo = tipo; b.dataset.msg = naMsg || texto; }
    b.innerHTML = (icone ? `<i class="ph ph-${icone}" aria-hidden="true"></i>` : '') +
      `<span>${texto}</span><i class="ph ph-check marca-ok" aria-hidden="true"></i>`;
    return b;
  };
  const marcados = (el) => [...el.querySelectorAll('[aria-pressed="true"]')].map((b) => b.dataset.valor);
  const link = (txt) => `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(txt)}`;

  const atualizar = () => {
    const escolhidos = [...elDef.querySelectorAll('[aria-pressed="true"]')];
    const doTipo = (t) => escolhidos.filter((x) => x.dataset.tipo === t).map((x) => x.dataset.msg);
    const minusc = (t) => t.charAt(0).toLowerCase() + t.slice(1);
    const junta = (l) => l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0];
    const quero = doTipo('q'), problemas = doTipo('p').map(minusc);
    const defeitos = escolhidos, marca = marcados(elMarca)[0], local = marcados(elLocal)[0];
    const b = bairro.value.trim();
    const linhas = ['Olá, Companhia do Frio! Vim pelo site.', '', `*Serviço:* ${atual.titulo}`];
    if (quero.length) linhas.push(`*Quero:* ${junta(quero.map(minusc)).replace(/^./, (c) => c.toUpperCase())}`);
    if (problemas.length) linhas.push(`*Problema:* ${junta(problemas).replace(/^./, (c) => c.toUpperCase())}`);
    if (doTipo('o').length) linhas.push('*Outro:* ');
    if (marca) linhas.push(`*Marca:* ${marca}`);
    if (local || b) linhas.push(`*Local:* ${[local, b && `bairro ${b}`].filter(Boolean).join(', ')}`);
    linhas.push('', 'Quando o técnico pode vir?');
    enviar.href = link(linhas.join('\n'));
    const ok = defeitos.length > 0;
    enviar.setAttribute('aria-disabled', String(!ok));
    enviarTxt.textContent = ok ? `Enviar no WhatsApp (${defeitos.length})` : (atual.pergunta ? 'Escolha uma opção' : 'Escolha o problema');
  };

  const montar = (chave) => {
    atual = SERVICOS[chave];
    $('pedido-titulo').textContent = atual.titulo;
    $('pedido-icone').className = `ph ph-${atual.icone}`;
    $('pedido-pergunta').textContent = atual.pergunta || 'O que está acontecendo?';
    elDef.replaceChildren(...atual.opcoes.map(([ic, t, tipo, naMsg], i) => {
      const b = botaoOpcao(ic, t, 'opcao', tipo, naMsg); b.style.setProperty('--i', i); return b;
    }));
    elMarca.replaceChildren(...MARCAS.map((m) => botaoOpcao('', m, 'pilula')));
    $('grupo-marca').hidden = chave === 'chopeira';
    elLocal.replaceChildren(...LOCAIS.map(([ic, t]) => botaoOpcao(ic, t, 'pilula')));
    if (atual.local) elLocal.querySelector(`[data-valor="${atual.local}"]`).setAttribute('aria-pressed', 'true');
    bairro.value = '';
    direto.href = link(`Olá, Companhia do Frio! Vim pelo site e quero falar com o técnico sobre: ${atual.titulo}.`);
    atualizar();
  };

  // múltipla escolha nos defeitos; marca e local são de uma escolha só (tocar de novo desmarca)
  elDef.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); atualizar();
  });
  for (const grupo of [elMarca, elLocal]) {
    grupo.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const ligar = b.getAttribute('aria-pressed') !== 'true';
      grupo.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false'));
      b.setAttribute('aria-pressed', String(ligar)); atualizar();
    });
  }
  bairro.addEventListener('input', atualizar);
  enviar.addEventListener('click', (e) => {
    if (enviar.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      elDef.classList.remove('chama'); void elDef.offsetWidth; elDef.classList.add('chama');
    }
  });

  // Animação: a janela "nasce" do cartão tocado (FLIP) e as opções entram em cascata.
  // No celular a janela sobe de baixo, como uma gaveta: só "transform", que o aparelho anima
  // sem esforço (o efeito de nascer do cartão travava, principalmente no navegador do Instagram).
  const celular = window.matchMedia('(max-width: 600px)');
  const animar = (abrindo) => {
    if (semMovimento || !caixa.animate) return null;
    if (celular.matches) {
      const baixo = { transform: 'translate3d(0, 100%, 0)' }, cima = { transform: 'translate3d(0, 0, 0)' };
      return caixa.animate(abrindo ? [baixo, cima] : [cima, baixo], {
        duration: abrindo ? 340 : 220, easing: abrindo ? 'cubic-bezier(.22,1,.36,1)' : 'cubic-bezier(.4,0,1,1)', fill: 'none',
      });
    }
    if (!cartaoAberto) return null;
    const c = cartaoAberto.getBoundingClientRect(), d = caixa.getBoundingClientRect();
    const dx = (c.left + c.width / 2) - (d.left + d.width / 2);
    const dy = (c.top + c.height / 2) - (d.top + d.height / 2);
    const sx = Math.max(c.width / d.width, .2), sy = Math.max(c.height / d.height, .2);
    const de = { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, opacity: 0, borderRadius: '40px' };
    const para = { transform: 'none', opacity: 1, borderRadius: '22px' };
    return caixa.animate(abrindo ? [de, para] : [para, de], {
      duration: abrindo ? 460 : 260, easing: abrindo ? 'cubic-bezier(.22,1,.36,1)' : 'cubic-bezier(.4,0,1,1)', fill: 'none',
    });
  };

  const abrir = (cartao) => {
    cartaoAberto = cartao;
    servicoAberto = cartao.dataset.servico;
    montar(cartao.dataset.servico);
    dlg.showModal();
    contar({ t: 'janela', s: cartao.dataset.servico });
    dlg.classList.remove('fechando'); dlg.classList.add('aberto');
    caixa.scrollTop = 0;
    animar(true);
  };
  const fechar = () => {
    if (!dlg.open || dlg.classList.contains('fechando')) return;
    dlg.classList.add('fechando'); dlg.classList.remove('aberto');
    const a = animar(false);
    const fim = () => { dlg.classList.remove('fechando'); dlg.close(); cartaoAberto && cartaoAberto.focus({ preventScroll: true }); };
    a ? (a.onfinish = fim) : fim();
  };

  for (const cartao of document.querySelectorAll('.cel[data-servico]')) {
    cartao.addEventListener('click', (e) => { e.preventDefault(); abrir(cartao); });
  }
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); fechar(); });
  dlg.addEventListener('click', (e) => { if (e.target === dlg || e.target.closest('[data-fechar]')) fechar(); });
}

// Conta cada toque que realmente abre o WhatsApp (ignora o cartão que abre a janela
// e o botão "Enviar" ainda bloqueado, que cancelam o clique antes de chegar aqui).
const origemDo = (a) => {
  if (a.id === 'pedido-enviar') return 'janela';
  if (a.id === 'pedido-direto') return 'direto';
  if (a.classList.contains('barra-zap')) return 'barra';
  if (a.closest('.topo')) return 'topo';
  if (a.closest('.hero')) return 'abertura';
  if (a.closest('.chamadas')) return 'chamada';
  if (a.closest('.final')) return 'final';
  if (a.closest('.rodape')) return 'rodape';
  if (a.closest('.cel')) return 'cartao';
  return 'outro';
};
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="https://wa.me/"]');
  if (!a || e.defaultPrevented) return;
  contar({ t: 'whats', o: origemDo(a), s: a.dataset.servico || (a.closest('#pedido') ? servicoAberto : undefined) });
});

// ---------- Visor de fotos (trabalhos e depoimentos) ----------
// Tocar numa foto (img[data-visor]) abre em tela cheia. As fotos ficam num trilho
// com rolagem horizontal "encaixada": arrastar o dedo passa para a próxima.
// Cada grupo é separado: as fotos dos serviços passam só entre si, e os prints dos
// depoimentos só entre si (grupo = seção onde a foto está).
// No computador: setas na tela, setas do teclado e Esc. Fecha no X ou tocando fora da foto.
const visor = document.getElementById('visor');
const todasFotos = [...document.querySelectorAll('img[data-visor]')];
if (visor && todasFotos.length && typeof visor.showModal === 'function') {
  const trilho = document.getElementById('visor-trilho');
  const legenda = document.getElementById('visor-legenda');
  const ant = visor.querySelector('.visor-ant'), prox = visor.querySelector('.visor-prox');
  const grupoDe = (f) => f.closest('section')?.id || 'fotos';
  let fotos = [], atual = 0;

  const titulo = (f) => f.closest('.trabalho')?.querySelector('h3')?.textContent || (f.closest('.depo') ? 'Depoimento de cliente' : '');
  const mostrarLegenda = () => {
    const f = fotos[atual]; if (!f) return;
    const rot = f.dataset.rotulo ? ` · ${f.dataset.rotulo}` : '';
    legenda.textContent = `${titulo(f)}${rot} · ${atual + 1} de ${fotos.length}`;
    ant.disabled = atual === 0; prox.disabled = atual === fotos.length - 1;
  };
  const ir = (i, suave = true) => {
    atual = Math.max(0, Math.min(fotos.length - 1, i));
    trilho.scrollTo({ left: atual * trilho.clientWidth, behavior: suave && !semMovimento ? 'smooth' : 'instant' });
    mostrarLegenda();
  };
  // monta o trilho só com as fotos do grupo tocado
  const montar = (grupo) => {
    fotos = todasFotos.filter((f) => grupoDe(f) === grupo);
    trilho.replaceChildren(...fotos.map((f) => {
      const fig = document.createElement('figure');
      const img = document.createElement('img');
      // data-grande: no visor mostra outra imagem (ex.: o print inteiro do WhatsApp), em vez do recorte do card
      img.src = f.dataset.grande || f.currentSrc || f.src; img.alt = f.alt; img.decoding = 'async';
      fig.append(img);
      return fig;
    }));
  };
  // ao arrastar com o dedo, descobre em qual foto parou
  let espera;
  trilho.addEventListener('scroll', () => {
    clearTimeout(espera);
    espera = setTimeout(() => { atual = Math.round(trilho.scrollLeft / trilho.clientWidth); mostrarLegenda(); }, 80);
  }, { passive: true });

  todasFotos.forEach((f) => {
    f.tabIndex = 0; f.setAttribute('role', 'button');
    f.setAttribute('aria-label', `Abrir foto em tela cheia: ${f.alt}`);
    const abrir = () => {
      montar(grupoDe(f));
      visor.showModal(); document.body.classList.add('visor-aberto');
      ir(fotos.indexOf(f), false);
    };
    f.addEventListener('click', abrir);
    f.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
  });
  const fechar = () => { visor.close(); };
  visor.addEventListener('close', () => document.body.classList.remove('visor-aberto'));
  ant.addEventListener('click', () => ir(atual - 1));
  prox.addEventListener('click', () => ir(atual + 1));
  visor.addEventListener('click', (e) => {
    if (e.target.closest('[data-fechar-visor]') || e.target.tagName === 'FIGURE' || e.target === trilho) fechar();
  });
  visor.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); ir(atual + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); ir(atual - 1); }
  });
  addEventListener('resize', () => { if (visor.open) ir(atual, false); });
}

// ---------- Chamadas: imagens passam sozinhas a cada 8 segundos ----------
// Se a pessoa passar antes (arrastando ou tocando nas bolinhas), a contagem de 8 s
// recomeça a partir da imagem que ela escolheu. Para enquanto o dedo/mouse está em cima
// ou o card está fora da tela; volta a andar depois.
const chamTrilho = document.querySelector('.cham-trilho');
if (chamTrilho) {
  const pontos = [...document.querySelectorAll('.cham-pontos button')];
  const total = pontos.length;
  const TEMPO = 8000;
  let atualCham = 0, parado = false, visivel = true, timer, automatico = false;
  const passo = () => chamTrilho.clientWidth + 12;
  const marcar = (i) => pontos.forEach((p, k) => p.setAttribute('aria-current', k === i ? 'true' : 'false'));
  const irCham = (i, auto = false) => {
    automatico = auto;
    atualCham = (i + total) % total;
    chamTrilho.scrollTo({ left: atualCham * passo(), behavior: semMovimento ? 'instant' : 'smooth' });
    marcar(atualCham);
  };
  const tocar = () => { clearInterval(timer); timer = setInterval(() => { if (!parado && visivel && !document.hidden) irCham(atualCham + 1, true); }, TEMPO); };
  pontos.forEach((p, k) => p.addEventListener('click', () => { irCham(k); tocar(); }));
  let espera;
  chamTrilho.addEventListener('scroll', () => {
    clearTimeout(espera);
    espera = setTimeout(() => {
      const novo = Math.round(chamTrilho.scrollLeft / passo());
      // a pessoa passou por conta própria: recomeça a contagem de 6 s
      if (!automatico && novo !== atualCham) tocar();
      automatico = false; atualCham = novo; marcar(atualCham);
    }, 120);
  }, { passive: true });
  const segura = () => { parado = true; }, solta = () => { parado = false; tocar(); };
  chamTrilho.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') segura(); });
  chamTrilho.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') solta(); });
  chamTrilho.addEventListener('touchstart', segura, { passive: true });
  chamTrilho.addEventListener('touchend', solta, { passive: true });
  chamTrilho.addEventListener('focusin', segura);
  chamTrilho.addEventListener('focusout', solta);
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visivel = e.isIntersecting; }).observe(chamTrilho);
  addEventListener('resize', () => irCham(atualCham));
  marcar(0); tocar();

  // Tocar na imagem (fora do botão do WhatsApp) leva à parte do site daquela chamada,
  // centraliza na tela e acende um brilho rápido no destino.
  chamTrilho.addEventListener('click', (e) => {
    const link = e.target.closest('.cham-link');
    if (!link) return;
    const alvo = document.querySelector(link.getAttribute('href'));
    if (!alvo) return;
    e.preventDefault();
    alvo.classList.add('visto');
    alvo.scrollIntoView({ behavior: semMovimento ? 'instant' : 'smooth', block: 'center' });
    alvo.classList.remove('destaque'); void alvo.offsetWidth;
    setTimeout(() => alvo.classList.add('destaque'), semMovimento ? 0 : 450);
    setTimeout(() => alvo.classList.remove('destaque'), 2600);
  });
}
