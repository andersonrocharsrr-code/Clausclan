// Companhia do Frio
// WHATSAPP: número com DDI + DDD, só dígitos. Ex.: (62) 99999-9999 → '5562999999999'.
// Número da Companhia do Frio: +55 62 9540-7352.
const WHATSAPP = '556295407352';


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
// e também quando a chamada final aparece (para não ter dois botões iguais juntos).
const barra = document.querySelector('.barra-zap');
const vigiar = [document.querySelector('.hero-acoes'), document.querySelector('.final')];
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
