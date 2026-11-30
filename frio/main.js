// Companhia do Frio
// WHATSAPP: número com DDI + DDD, só dígitos. Ex.: Acre (68) 99999-9999 → '5568999999999'.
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
