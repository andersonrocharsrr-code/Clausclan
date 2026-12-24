/* Salva Vídeo — monta um vídeo a partir de um post de fotos: as fotos passam uma de cada vez (com fundo
   desfocado da própria foto, como no TikTok/Instagram) e a música toca por baixo.
   Jeito principal: converte direto para MP4 (WebCodecs + mediabunny), com cada quadro marcado no tempo certo,
   do começo ao fim da música — o vídeo tem exatamente a duração da música e fica pronto mais rápido.
   Reserva (celular sem WebCodecs): desenha num <canvas> e grava com o MediaRecorder em tempo real. */
(function (raiz) {
  'use strict';

  // Formato que o celular sabe gravar: MP4 (preferido) ou WebM.
  function formato() {
    const opcoes = [
      ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'mp4'],
      ['video/mp4;codecs=avc1,mp4a', 'mp4'],
      ['video/mp4', 'mp4'],
      ['video/webm;codecs=vp8,opus', 'webm'],
      ['video/webm', 'webm']
    ];
    if (typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined') return { tipo: 'video/mp4', ext: 'mp4' };
    if (typeof MediaRecorder === 'undefined') return null;
    for (const [tipo, ext] of opcoes) if (MediaRecorder.isTypeSupported(tipo)) return { tipo, ext };
    return null;
  }

  // O vídeo tem a mesma duração da postagem: a música inteira do post (até 10 min, por segurança).
  // Sem música, ~3,5 s por foto.
  const SEG_POR_FOTO = 3.5;
  function duracaoDoVideo(nFotos, duracaoMusica) {
    if (duracaoMusica > 0) return Math.min(duracaoMusica, 600);
    return Math.max(3, nFotos * SEG_POR_FOTO);
  }

  function desenhar(ctx, img, L, A) {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, L, A);
    if (!img) return;
    const iw = img.width, ih = img.height;
    // Fundo: a própria foto cobrindo a tela, desfocada e escurecida.
    const cobre = Math.max(L / iw, A / ih);
    try { ctx.filter = 'blur(28px) brightness(0.55)'; } catch (e) {}
    ctx.drawImage(img, (L - iw * cobre) / 2, (A - ih * cobre) / 2, iw * cobre, ih * cobre);
    try { ctx.filter = 'none'; } catch (e) {}
    // Frente: a foto inteira, sem cortar.
    const cabe = Math.min(L / iw, A / ih);
    ctx.drawImage(img, (L - iw * cabe) / 2, (A - ih * cabe) / 2, iw * cabe, ih * cabe);
  }

  /**
   * imagens: lista de ImageBitmap/HTMLImageElement (já carregadas, da mesma origem do app);
   * audio: AudioBuffer da música; duracao: segundos; aoProgresso(0..1); devolve { blob, ext, tipo }.
   * cancelar(): o objeto devolvido em "controle" permite parar no meio.
   */
  // Converte para MP4 quadro a quadro. Antes a gravação era da tela de montagem em tempo real, e o Android
  // parava de gravar quadros quando a foto não mudava: a galeria mostrava 3 s e a música seguia tocando.
  const FPS = 15;
  async function montarMp4({ imagens, audio, duracao, largura, altura, aoProgresso, controle }) {
    const mb = await import('./vendor/mediabunny.min.mjs');
    const bitrate = 2500000;
    if (!(await mb.canEncodeVideo('avc', { width: largura, height: altura, bitrate }))) throw new Error('sem codificador de vídeo');
    let codecAudio = null;
    if (audio) {
      const op = { numberOfChannels: Math.min(2, audio.numberOfChannels), sampleRate: audio.sampleRate, bitrate: 160000 };
      codecAudio = (await mb.canEncodeAudio('aac', op)) ? 'aac' : (await mb.canEncodeAudio('opus', op)) ? 'opus' : null;
      if (!codecAudio) throw new Error('sem codificador de som');
    }
    let parar = false;
    if (controle) controle.cancelar = () => { parar = true; };
    const cancelado = () => Object.assign(new Error('cancelado'), { code: 'CANCELADO' });
    const canvas = document.createElement('canvas');
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext('2d', { alpha: false });
    const alvo = new mb.BufferTarget();
    const saida = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: alvo });
    try {
      const video = new mb.CanvasSource(canvas, { codec: 'avc', bitrate, keyFrameInterval: 2 });
      saida.addVideoTrack(video, { frameRate: FPS });
      let som = null;
      if (codecAudio) { som = new mb.AudioBufferSource({ codec: codecAudio, bitrate: 160000 }); saida.addAudioTrack(som); }
      await saida.start();
      if (som) { await som.add(audio); som.close(); }
      const nq = Math.max(1, Math.round(duracao * FPS));
      let ultima = -1;
      for (let k = 0; k < nq; k++) {
        if (parar) throw cancelado();
        const t = k / FPS;
        // Cada foto fica 3,5 s e a sequência recomeça até a música acabar (como o post passa no app).
        const i = Math.floor(t / SEG_POR_FOTO) % imagens.length;
        if (i !== ultima) { desenhar(ctx, imagens[i], largura, altura); ultima = i; }
        await video.add(t, 1 / FPS);
        if (aoProgresso && k % 15 === 0) aoProgresso(k / nq);
      }
      video.close();
      await saida.finalize();
      if (aoProgresso) aoProgresso(1);
      return { blob: new Blob([alvo.buffer], { type: 'video/mp4' }), ext: 'mp4', tipo: 'video/mp4' };
    } catch (e) {
      try { if (saida.state !== 'finalized' && saida.state !== 'canceled') await saida.cancel(); } catch (x) {}
      throw e;
    }
  }

  async function montar(op) {
    const o = Object.assign({ largura: 720, altura: 1280 }, op);
    if (!o.imagens || !o.imagens.length) throw new Error('post sem fotos');
    if (typeof VideoEncoder !== 'undefined') {
      try { return await montarMp4(o); } catch (e) {
        if (e && e.code === 'CANCELADO') throw e;
        // Sem WebCodecs que funcione: cai na gravação em tempo real.
      }
    }
    return gravarTempoReal(o);
  }

  function gravarTempoReal({ imagens, audio, duracao, largura = 720, altura = 1280, aoProgresso, controle }) {
    const fmt = formato();
    if (!fmt || typeof MediaRecorder === 'undefined') return Promise.reject(new Error('este celular não grava vídeo pelo app'));
    if (!imagens || !imagens.length) return Promise.reject(new Error('post sem fotos'));
    const canvas = document.createElement('canvas');
    canvas.width = largura;
    canvas.height = altura;
    const ctx = canvas.getContext('2d');
    desenhar(ctx, imagens[0], largura, altura);
    const fluxo = canvas.captureStream(30);
    let ac = null;
    let fonte = null;
    if (audio) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      ac = new Ctx();
      fonte = ac.createBufferSource();
      fonte.buffer = audio;
      const destino = ac.createMediaStreamDestination(); // a música vai só para a gravação, não para o alto-falante
      fonte.connect(destino);
      destino.stream.getAudioTracks().forEach((t) => fluxo.addTrack(t));
    }
    const gravador = new MediaRecorder(fluxo, { mimeType: fmt.tipo, videoBitsPerSecond: 4000000, audioBitsPerSecond: 160000 });
    const partes = [];
    gravador.ondataavailable = (e) => { if (e.data && e.data.size) partes.push(e.data); };
    return new Promise((ok, falha) => {
      let relogio = null;
      let acabou = false;
      const fim = (erro) => {
        if (acabou) return;
        acabou = true;
        clearInterval(relogio);
        try { if (fonte) fonte.stop(); } catch (e) {}
        if (gravador.state !== 'inactive') {
          gravador.onstop = () => {
            try { if (ac) ac.close(); } catch (e) {}
            fluxo.getTracks().forEach((t) => t.stop());
            if (erro) falha(erro);
            else ok({ blob: new Blob(partes, { type: fmt.tipo.split(';')[0] }), ext: fmt.ext, tipo: fmt.tipo.split(';')[0] });
          };
          gravador.stop();
        } else if (erro) falha(erro);
      };
      if (controle) controle.cancelar = () => fim(Object.assign(new Error('cancelado'), { code: 'CANCELADO' }));
      gravador.onerror = (e) => fim(new Error((e && e.error && e.error.message) || 'erro ao gravar'));
      const inicio = performance.now();
      gravador.start(1000);
      if (fonte) fonte.start();
      relogio = setInterval(() => {
        const t = (performance.now() - inicio) / 1000;
        // Cada foto fica 3,5 s e a sequência recomeça até a música acabar (como o post passa no app).
        const i = Math.floor(t / SEG_POR_FOTO) % imagens.length;
        desenhar(ctx, imagens[i], largura, altura);
        // Um ponto que muda a cada quadro: sem isso o Android para de gravar quadros quando a foto não muda.
        ctx.fillStyle = (Math.floor(t * 30) % 2) ? '#010101' : '#000';
        ctx.fillRect(0, altura - 1, 1, 1);
        if (aoProgresso) aoProgresso(Math.min(1, t / duracao));
        if (t >= duracao) fim();
      }, 1000 / 30);
    });
  }

  raiz.MontarVideo = { formato, duracaoDoVideo, montar };
})(window);
