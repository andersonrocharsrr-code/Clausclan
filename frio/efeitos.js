// Companhia do Frio: animações ao rolar a página, feitas com GSAP + ScrollTrigger + SplitText
// (vendor/gsap, versão 3.13.0, guardada no site por causa da regra de segurança CSP).
//
// Roda antes do main.js. Os elementos que o GSAP anima perdem a classe "revela" (a animação
// simples do CSS), para não animarem duas vezes. Se o GSAP não carregar, ou se o celular
// estiver com "reduzir movimento", nada muda: o site usa a animação simples de antes.
(() => {
  const { gsap, ScrollTrigger, SplitText, ScrollToPlugin } = window;
  if (!gsap || !ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  if (SplitText) gsap.registerPlugin(SplitText);
  if (ScrollToPlugin) gsap.registerPlugin(ScrollToPlugin);

  const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
  const solta = (els) => els.forEach((el) => el.classList.remove('revela'));
  const mm = gsap.matchMedia();

  mm.add('(prefers-reduced-motion: no-preference)', () => {
    document.documentElement.classList.add('gsap-on');
    gsap.defaults({ ease: 'power3.out', duration: 0.8 });

    // 1. Títulos das seções: as palavras sobem de dentro de uma "máscara", uma depois da outra.
    $$('.secao h2.revela, .marcas h2.revela').forEach((h2) => {
      solta([h2]);
      if (!SplitText) {
        gsap.from(h2, { y: 24, autoAlpha: 0, scrollTrigger: { trigger: h2, start: 'top 88%', once: true } });
        return;
      }
      const partes = SplitText.create(h2, { type: 'words', mask: 'words' });
      gsap.from(partes.words, {
        yPercent: 110, duration: 0.7, stagger: 0.06,
        scrollTrigger: { trigger: h2, start: 'top 88%', once: true },
      });
    });

    // 2. Textos de apoio: sobem e aparecem.
    $$('.secao-sub.revela, .marcas-nota.revela').forEach((el) => {
      solta([el]);
      gsap.from(el, { y: 16, autoAlpha: 0, delay: 0.15, scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
    });

    // 3. Faixa de vantagens: cada item "salta" na sequência.
    const vant = document.querySelector('.vantagens.revela');
    if (vant) {
      solta([vant]);
      gsap.from(vant, { autoAlpha: 0, y: 20, duration: 0.6, scrollTrigger: { trigger: vant, start: 'top 92%', once: true } });
      gsap.from($$('.vantagens-lista li', vant), {
        autoAlpha: 0, y: 14, scale: 0.92, stagger: 0.08, duration: 0.55, ease: 'back.out(1.7)',
        scrollTrigger: { trigger: vant, start: 'top 92%', once: true },
      });
    }

    // 4. Faixa de marcas: aparece suave.
    $$('.marcas-faixa.revela').forEach((el) => {
      solta([el]);
      gsap.from(el, { autoAlpha: 0, y: 24, scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
    });

    // 5. Cartões de serviço: entram em grupo (os que aparecem juntos, um depois do outro)…
    const cels = $$('.bento .cel.revela');
    solta(cels);
    // (sem a transição do CSS durante a entrada, senão o movimento fica "arrastado")
    gsap.set(cels, { autoAlpha: 0, y: 40, scale: 0.96, transition: 'none' });
    ScrollTrigger.batch(cels, {
      start: 'top 90%', once: true,
      onEnter: (lote) => gsap.to(lote, { autoAlpha: 1, y: 0, scale: 1, stagger: 0.1, duration: 0.7, overwrite: true, clearProps: 'transform,transition' }),
    });
    // …e a foto de fundo se move um pouco mais devagar que a página (efeito de profundidade).
    $$('.bento .cel-fundo').forEach((img) => {
      gsap.fromTo(img, { yPercent: -6, scale: 1.14 }, {
        yPercent: 6, scale: 1.14, ease: 'none',
        scrollTrigger: { trigger: img.closest('.cel'), start: 'top bottom', end: 'bottom top', scrub: true },
      });
    });

    // 6. Trabalhos feitos: as fotos "abrem" de baixo para cima e o texto entra em seguida.
    $$('.trabalho.revela').forEach((art) => {
      solta([art]);
      const tl = gsap.timeline({ scrollTrigger: { trigger: art, start: 'top 85%', once: true } });
      tl.from(art, { autoAlpha: 0, y: 30, duration: 0.6 })
        .from($$('.trabalho-foto, .trabalho-fotos > img', art), {
          clipPath: 'inset(100% 0% 0% 0% round 16px)', duration: 0.9, stagger: 0.15, ease: 'power2.inOut',
        }, '-=0.3')
        .from($$('.trabalho-info > *', art), { autoAlpha: 0, y: 14, stagger: 0.08, duration: 0.5 }, '-=0.5');
    });

    // 7. Depoimentos: um entra pela esquerda e o outro pela direita.
    $$('.depo.revela').forEach((d, i) => {
      solta([d]);
      gsap.from(d, { autoAlpha: 0, x: i % 2 ? 50 : -50, duration: 0.9, scrollTrigger: { trigger: d, start: 'top 88%', once: true } });
    });

    // 8. Como funciona: os passos entram em sequência e o número "estala".
    const passos = $$('.passos li.revela');
    if (passos.length) {
      solta(passos);
      const tl = gsap.timeline({ scrollTrigger: { trigger: '.passos', start: 'top 85%', once: true } });
      tl.from(passos, { autoAlpha: 0, y: 26, stagger: 0.18, duration: 0.6 })
        .from($$('.passos .num'), { scale: 0.3, autoAlpha: 0, stagger: 0.18, duration: 0.6, ease: 'back.out(2.2)' }, 0.1);
    }

    // 9. Perguntas frequentes: entram uma depois da outra.
    $$('.faq.revela').forEach((faq) => {
      solta([faq]);
      gsap.from($$('.faq-item', faq), { autoAlpha: 0, y: 18, stagger: 0.07, duration: 0.5, scrollTrigger: { trigger: faq, start: 'top 88%', once: true } });
    });

    // 10. Chamada final: o card cresce um pouco e o floco de neve gira enquanto rola.
    const fim = document.querySelector('.final.revela');
    if (fim) {
      solta([fim]);
      gsap.from(fim, { autoAlpha: 0, y: 40, scale: 0.95, duration: 0.9, scrollTrigger: { trigger: fim, start: 'top 88%', once: true } });
      const floco = fim.querySelector('.floco');
      if (floco) gsap.to(floco, { rotation: 120, ease: 'none', scrollTrigger: { trigger: fim, start: 'top bottom', end: 'bottom top', scrub: 1 } });
    }

    // Fotos e fontes mudam a altura da página quando terminam de carregar: recalcula as posições.
    addEventListener('load', () => ScrollTrigger.refresh());
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => ScrollTrigger.refresh());

    // Links do menu e "Ver serviços": a rolagem automática do navegador é interrompida pelos
    // efeitos acima, então a rolagem até o título é feita pelo GSAP (para logo abaixo do topo).
    if (ScrollToPlugin) {
      const aoClicar = (e) => {
        const a = e.target.closest('a[href^="#t-"]');
        if (!a) return;
        const alvo = document.querySelector(a.getAttribute('href'));
        if (!alvo) return;
        e.preventDefault();
        gsap.to(window, { scrollTo: { y: alvo, offsetY: 84, autoKill: false }, duration: 0.9, ease: 'power2.inOut', overwrite: true });
        history.replaceState(null, '', a.getAttribute('href'));
      };
      document.addEventListener('click', aoClicar);
      // ao sair do modo (ex.: liga "reduzir movimento"), volta ao normal
      return () => document.removeEventListener('click', aoClicar);
    }

  });
})();
