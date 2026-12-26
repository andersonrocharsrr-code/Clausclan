/* Salva Vídeo — tela do app. A parte de internet e de salvar na galeria é nativa (plugin "Baixador");
   aqui ficam: ler o link, mostrar o vídeo, baixar o vídeo HD e fazer o MP3 (som do vídeo convertido no celular). */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const Cap = window.Capacitor;
  const NATIVO = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugin = (n) => (NATIVO ? (Cap.Plugins && Cap.Plugins[n]) || (Cap.registerPlugin && Cap.registerPlugin(n)) || null : null);
  const nat = plugin('Baixador');
  const clip = plugin('Clipboard');
  const appCap = plugin('App');
  const T = window.TikTok;
  const IG = window.Instagram;
  // Link do TikTok ou do Instagram (o app reconhece sozinho de onde é).
  const linkDe = (t) => T.extrairLink(t) || (IG && IG.extrairLink(t)) || null;

  const HIST = 'baixar.historico';
  const CRIADORES = 'baixar.criadores'; // { autor: { nome, avatar } } — foto e nome de quem já teve vídeo baixado
  let info = null;          // vídeo mostrado agora
  let linkAtual = '';       // link (final) do vídeo mostrado
  let ocupado = false;      // baixando/convertendo
  let tarefaId = '';        // para cancelar
  let ultimoPronto = null;  // { uri, mime } para o botão "Abrir"
  // Último link já usado (fica guardado): ao entrar no app com o mesmo link copiado, não carrega de novo.
  const ULTIMO = 'baixar.ultimoLink';
  let ultimoColado = (() => { try { return localStorage.getItem(ULTIMO) || ''; } catch (e) { return ''; } })();
  function marcarColado(link) {
    ultimoColado = link;
    try { localStorage.setItem(ULTIMO, link); } catch (e) {}
  }
  let abaAtual = 'video';    // aba do Histórico: 'video', 'foto' ou 'audio'
  const redeDe = (it) => it.rede || 'tiktok';
  const tipoDe = (it) => (it.tipo === 'mp3' ? 'audio' : it.tipo === 'foto' ? 'foto' : 'video');

  // ---------- Mensagens ----------

  function estado(txt, tipo) {
    if (plAberto) plAviso(txt, tipo);
    const el = $('estado');
    if (!txt) { el.hidden = true; return; }
    el.hidden = false;
    el.textContent = txt;
    el.className = 'estado' + (tipo ? ' ' + tipo : '');
  }

  function mostrarProgresso(txt, pct) {
    if (plAberto) plProgresso(txt, pct);
    $('progresso').hidden = false;
    $('progTexto').textContent = txt;
    const barra = $('barra').parentElement;
    if (pct == null) barra.classList.add('indef');
    else { barra.classList.remove('indef'); $('barra').style.width = Math.max(2, Math.min(100, pct)) + '%'; }
  }

  // Post de fotos com música, e o celular sabe gravar vídeo: dá para montar o vídeo "fotos + música".
  const podeMontar = (i) => !!i && !i.versoes.length && (i.fotos || []).length > 0 && !!i.musica && !!window.MontarVideo && !!MontarVideo.formato();

  function travar(sim) {
    ocupado = sim;
    const espera = !info && !!escolhido;
    $('baixarVideo').disabled = sim || (!info && !espera) || (!!info && info.versoes.length === 0 && !podeMontar(info));
    $('baixarVideoHD').disabled = sim || !info;
    $('baixarAudio').disabled = sim || (!info && !espera) || (!!info && info.versoes.length === 0 && !info.musica);
    $('baixarFotos').disabled = sim;
    $('colar').disabled = sim;
    if (!sim) $('progresso').hidden = true;
    if (plAberto) plTravar(sim);
  }

  const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0).replace('.', ',') + ' MB';
  const tempo = (s) => Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');

  // ---------- Buscar o vídeo ----------

  async function buscar(texto) {
    if (ocupado) return;
    const link = linkDe(texto);
    if (!link) { estado('Isso não parece um link do TikTok nem do Instagram. Copie o link pelo botão Compartilhar.', 'erro'); return; }
    if (!nat) { estado('Abra pelo app no celular Android para baixar.', 'erro'); return; }
    porLink(link);
    escolhido = null;
    $('resultado').hidden = true;
    mostrarFundo('');
    $('pronto').hidden = true;
    info = null;
    travar(true);
    estado('Procurando o vídeo…', 'carregando');
    try {
      const r = await lerVideo(link);
      info = r.info;
      linkAtual = r.link;
      estado('');
      mostrarVideo(); // pode deixar um aviso (post de fotos, só a capa…)
    } catch (e) {
      estado(e.message || 'Não consegui abrir o vídeo.', 'erro');
    } finally {
      travar(false);
    }
  }

  // Abre a página do TikTok; se não vier o vídeo, tenta pelo número do vídeo e depois pelo tikwm.com.
  // Nunca espera mais de 35 s pelo TikTok (antes podia ficar "Procurando…" para sempre).
  function lerVideo(link) {
    return Promise.race([
      lerVideoSemLimite(link),
      new Promise((_, falha) => setTimeout(() => falha(new Error((IG && IG.ehLink(link) ? 'O Instagram' : 'O TikTok') + ' demorou para responder. Tente de novo.')), IG && IG.ehLink(link) ? 80000 : 35000))
    ]);
  }

  async function lerVideoSemLimite(link) {
    if (IG && IG.ehLink(link)) return lerInstagram(link);
    let final = link;
    let semRede = null;
    let achou = null;
    try {
      const r = await nat.pegar({ url: link });
      final = r.url || link;
      achou = T.lerPagina(r.texto);
      if (!achou) {
        const id = T.idDoLink(final) || T.idDoLink(link);
        if (id) { // também para post de fotos: a página /photo/ não traz as fotos nem a música
          const r2 = await nat.pegar({ url: 'https://www.tiktok.com/@i/video/' + id });
          achou = T.lerPagina(r2.texto);
        }
      }
    } catch (e) { semRede = e; }
    if (!achou) {
      try {
        const r = await nat.pegar({ url: 'https://www.tikwm.com/api/?hd=1&url=' + encodeURIComponent(final) });
        achou = T.lerTikwm(r.texto);
      } catch (e) { semRede = semRede || e; }
    }
    if (!achou) {
      if (semRede) throw new Error('Sem internet ou o TikTok não respondeu. Tente de novo.');
      throw new Error('Não achei o vídeo. Ele pode ser privado, ter sido apagado ou o link está incompleto.');
    }
    return { info: achou, link: final };
  }

  // Instagram: acha o código do post e lê a página pública de incorporar (sem login).
  async function lerInstagram(link) {
    let cod = IG.codigo(link);
    if (!cod) {
      // Link de compartilhar (instagram.com/share/…): abre para descobrir o post.
      try { const r = await nat.pegar({ url: link }); cod = IG.codigo(r.url) || IG.codigo(r.texto); } catch (e) {}
      if (!cod && nat.paginaNavegador) {
        try { const r = await nat.paginaNavegador({ url: link, limite: 15000 }); cod = IG.codigo(r.url) || IG.codigo(r.texto); } catch (e) {}
      }
    }
    if (!cod) throw new Error('Esse link do Instagram não é de um Reels ou post. Copie o link do vídeo.');
    let achou = null;
    let semRede = null;
    let login = false;
    // 1) Página de incorporar, aberta no navegador escondido (rápida, já traz o vídeo).
    try {
      const u = IG.paginas(cod)[0];
      const r = nat.paginaNavegador ? await nat.paginaNavegador({ url: u, limite: 15000 }) : await nat.pegar({ url: u });
      achou = IG.lerPagina(r.texto, cod);
    } catch (e) { semRede = e; }
    // 2) Muitos Reels têm a incorporação desativada pelo dono: abre a página do próprio post e pega o vídeo
    //    que ela carrega (tocando sem som, escondido).
    if ((!achou || achou.foto) && nat.capturarVideo) {
      for (const u of ['https://www.instagram.com/reel/' + cod + '/', 'https://www.instagram.com/p/' + cod + '/']) {
        try {
          const r = await nat.capturarVideo({ url: u, limite: 18000 });
          if (IG.pediuLogin(r.url)) { login = true; continue; }
          const i = IG.deCaptura(r.texto, r.midias, cod, r.imagens, achou);
          if (i && !i.foto) { achou = i; break; }
          if (i) achou = i;
          if (achou && achou.foto && achou.musica && achou.fotos.length) break; // post de fotos: já tem fotos e música
        } catch (e) { semRede = semRede || e; }
      }
    }
    if (!achou) {
      if (login) throw new Error(igLogado ? 'O Instagram pediu login de novo. Toque em "Entrar no Instagram" lá em cima e confira se a conta está conectada.' : 'O Instagram pediu login para mostrar este vídeo. Toque em "Entrar no Instagram" lá em cima, entre na sua conta uma vez e tente de novo.');
      if (semRede) throw new Error('Sem internet ou o Instagram não respondeu. Tente de novo.');
      throw new Error('O Instagram não mostrou este vídeo. Ele pode ser de perfil privado ou ter saído do ar.');
    }
    // Só achou a capa (pode ser um Reels que o Instagram só mostra para quem está logado): avisa, em vez de
    // baixar a foto calado.
    if (achou.foto && !achou.musica && (achou.fotos || []).length <= 1) {
      achou.aviso = login || !igLogado
        ? 'Só achei a capa deste post. Se for um Reels (vídeo), o Instagram só mostra para quem está logado: toque em "Entrar no Instagram" lá em cima, entre na sua conta uma vez e tente de novo.'
        : 'Só achei a capa deste post. Se for um vídeo, tente de novo daqui a pouco.';
    }
    return { info: achou, link: 'https://www.instagram.com/p/' + cod + '/' };
  }

  // Capa do vídeo, desfocada, no fundo do topo (só na tela principal).
  function mostrarFundo(capa) {
    if (capa) {
      $('fundoImg').onerror = () => document.body.classList.remove('com-fundo');
      $('fundoImg').src = capa;
      document.body.classList.add('com-fundo');
    }
    else document.body.classList.remove('com-fundo');
  }
  function mostrarRede(rede) {
    $('rede').textContent = rede === 'instagram' ? 'Instagram' : 'TikTok';
    $('rede').className = 'tag-rede' + (rede === 'instagram' ? ' ig' : '');
  }

  function mostrarVideo() {
    $('resultado').hidden = false;
    mostrarRede(info.rede);
    mostrarFundo(info.capa);
    $('capa').onerror = () => { $('capa').onerror = null; $('capa').src = 'icon.svg'; };
    $('capa').src = info.capa || 'icon.svg';
    $('autor').textContent = info.autor ? '@' + info.autor : (info.nome || 'TikTok');
    $('desc').textContent = info.desc || '';
    const q = T.qualidade(info);
    const partes = [];
    if (info.foto) partes.push('Post de fotos');
    else if (q) partes.push(q);
    if (info.duracao) partes.push(tempo(info.duracao));
    $('detalhes').textContent = partes.join(' · ');
    const nFotos = (info.fotos || []).length;
    // Post de fotos com música: o botão de vídeo monta o vídeo do jeito do post (fotos passando + música).
    const montavel = podeMontar(info);
    // Opções: Full HD (1080p, se o vídeo tiver) e HD (720p, arquivo menor); senão, uma só com a qualidade que houver.
    let melhor = T.melhorLado(info);
    if (melhor < 144) melhor = 0; // medida que não é resolução de verdade: trata como desconhecida
    const reserva = info.fonte === 'tikwm'; // veio pelo serviço reserva: sem resolução, mas com o arquivo original
    const altaReserva = reserva && info.versoes.some((v) => v.nome === 'hd');
    const temHD = T.enderecosHD(info).length > 0;
    let selo, rot, sub;
    if (montavel) { selo = 'VÍD'; rot = 'Vídeo'; sub = 'fotos + música'; }
    else if (altaReserva) { selo = 'FHD'; rot = 'Original'; sub = 'alta qualidade'; }
    else if (melhor >= 1080) { selo = 'FHD'; rot = 'Full HD'; sub = melhor + 'p'; }
    else if (melhor >= 720 || !melhor) { selo = 'HD'; rot = 'HD'; sub = melhor ? melhor + 'p' : 'sem marca'; }
    else { selo = 'SD'; rot = 'Vídeo'; sub = melhor + 'p'; }
    $('selo1').textContent = selo;
    $('rotVideo').textContent = rot;
    $('qualVideo').textContent = sub;
    $('baixarVideo').hidden = !info.versoes.length && !montavel;
    $('baixarVideoHD').hidden = !temHD;
    if (temHD) {
      const hd = info.versoes.filter((v) => T.lado(v) && T.lado(v) <= 1079).reduce((m, v) => Math.max(m, T.lado(v)), 0);
      $('qualVideoHD').textContent = hd ? hd + 'p' : 'arquivo menor';
    }
    $('baixarFotos').hidden = nFotos === 0;
    $('rotFotos').textContent = 'Baixar fotos';
    $('subFotos').textContent = nFotos === 1 ? '1 foto' : nFotos + ' fotos';
    $('subAudio').textContent = info.versoes.length ? 'MP3 320 kbps' : 'música MP3';
    $('baixarAudio').hidden = !info.versoes.length && !info.musica; // post sem música: some, em vez de ficar apagado
    if (info.foto && info.versoes.length === 0) {
      estado(montavel ? 'Post de fotos: baixe o vídeo com a música, as fotos ou só o MP3.'
        : info.musica ? 'Post de fotos: baixe as fotos ou a música (MP3).'
        : nFotos ? 'Post de fotos sem música: dá para baixar as fotos.' : 'Este post é de foto e o app não achou as fotos.');
    }
    if (info.aviso) estado(info.aviso, 'erro');
    travar(false);
    try { $('resultado').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
  }

  // ---------- Baixar ----------

  let ouvinte = null;
  async function ouvirProgresso(rotulo, peso, base) {
    if (ouvinte) { try { await ouvinte.remove(); } catch (e) {} }
    ouvinte = await nat.addListener('progresso', (p) => {
      if (p.id !== tarefaId) return;
      if (p.total > 0) mostrarProgresso(rotulo + ' ' + mb(p.feito) + ' de ' + mb(p.total), base + (p.feito / p.total) * peso);
      else mostrarProgresso(rotulo + ' ' + mb(p.feito), null);
    });
  }

  // Baixa para a pasta temporária. Se os endereços venceram, lê a página de novo e tenta outra vez.
  async function baixarTemp(enderecos, nome, rotulo, peso, base) {
    tarefaId = 't' + Date.now();
    await ouvirProgresso(rotulo, peso, base);
    mostrarProgresso(rotulo, null);
    try {
      return await nat.baixar({ urls: enderecos(info), nome, id: tarefaId });
    } catch (e) {
      if (eCancelado(e)) throw e;
      mostrarProgresso('Tentando de novo…', null);
      const novo = await lerVideo(linkAtual);
      info = novo.info;
      tarefaId = 't' + Date.now();
      return await nat.baixar({ urls: enderecos(info), nome, id: tarefaId });
    }
  }

  const eCancelado = (e) => e && (e.code === 'CANCELADO' || /cancelado/i.test(e.message || ''));

  // modo 'max' = a melhor qualidade (Full HD quando houver); 'hd' = até 720p (arquivo menor).
  async function baixarVideo(modo) {
    if (ocupado || (!info && !escolhido)) return;
    travar(true);
    $('pronto').hidden = true;
    estado('');
    if (!info && !(await esperarEscolhido())) { travar(false); return; }
    if (!info.versoes.length) { travar(false); return videoDasFotos(); }
    const nome = T.nomeArquivo(info, 'mp4');
    try {
      const v0 = info.versoes[0];
      let tmp;
      if (v0.dash) {
        // Instagram em duas partes (imagem e som): o celular baixa as duas e junta num MP4 só.
        tarefaId = 'd' + Date.now();
        await ouvirProgresso('Baixando vídeo e som…', 90, 0);
        mostrarProgresso('Baixando vídeo e som…', null);
        tmp = await nat.juntarDash({ video: v0.urls[0], audio: v0.audio || '', nome, id: tarefaId });
      } else {
        const enderecos = modo === 'hd' ? (i) => { const l = T.enderecosHD(i); return l.length ? l : T.enderecosVideo(i); } : T.enderecosVideo;
        tmp = await baixarTemp(enderecos, nome, 'Baixando vídeo…', 100, 0);
      }
      tmp = await volumeDoApp(tmp, nome);
      mostrarProgresso('Salvando na galeria…', 100);
      const r = await nat.publicar({ caminho: tmp.caminho, pasta: 'video', nome, mime: 'video/mp4' });
      concluir('mp4', r, 'video/mp4', tmp.tamanho, 0, tmp.caminho);
    } catch (e) {
      if (eCancelado(e)) estado('Download cancelado.');
      else estado('Não consegui baixar o vídeo: ' + (e.message || e), 'erro');
    } finally {
      travar(false);
    }
  }

  async function baixarAudio() {
    if (ocupado || (!info && !escolhido)) return;
    travar(true);
    $('pronto').hidden = true;
    estado('');
    if (!info && !(await esperarEscolhido())) { travar(false); return; }
    const nome = T.nomeArquivo(info, 'mp3');
    let caminho = null;
    try {
      if (info.versoes.length && !info.versoes[0].dash) { // em duas partes: o som já vem separado (música)
        try {
          caminho = await mp3DoVideo(nome);
        } catch (e) {
          if (eCancelado(e)) throw e;
          console.warn('MP3 pelo vídeo falhou, usando o som do TikTok', e);
          caminho = null;
        }
      }
      if (!caminho && info.musica && info.musica.converter) {
        caminho = await mp3DoVideo(nome, () => [info.musica.url]);
      }
      if (!caminho) {
        if (!info.musica) throw new Error('não achei o som deste post');
        tarefaId = 'm' + Date.now();
        await ouvirProgresso('Baixando áudio…', 100, 0);
        mostrarProgresso('Baixando áudio…', null);
        const tmp = await nat.baixar({ urls: [info.musica.url], nome, id: tarefaId });
        caminho = tmp.caminho;
      }
      mostrarProgresso('Salvando na galeria…', 100);
      const r = await nat.publicar({ caminho, pasta: 'audio', nome, mime: 'audio/mpeg' });
      concluir('mp3', r, 'audio/mpeg');
    } catch (e) {
      if (eCancelado(e)) estado('Download cancelado.');
      else estado('Não consegui fazer o MP3: ' + (e.message || e), 'erro');
    } finally {
      travar(false);
    }
  }

  // Post de fotos + música: monta um vídeo (fotos passando com a música) e salva na galeria (Filmes).
  async function videoDasFotos() {
    if (ocupado || !info || !(info.fotos || []).length || !info.musica) return;
    travar(true);
    $('pronto').hidden = true;
    estado('');
    const controle = {};
    cancelarAtual = () => controle.cancelar && controle.cancelar();
    try {
      const fotos = info.fotos.slice(0, 35);
      const imagens = [];
      for (let n = 0; n < fotos.length; n++) {
        mostrarProgresso('Baixando foto ' + (n + 1) + ' de ' + fotos.length + '…', (n / fotos.length) * 25);
        tarefaId = 'v' + Date.now() + n;
        try {
          const tmp = await nat.baixar({ urls: fotos[n].urls, nome: 'foto_' + (info.id || 'x') + '_' + n + '.jpg', id: tarefaId });
          const blob = await (await fetch(Cap.convertFileSrc(tmp.caminho))).blob();
          imagens.push(await createImageBitmap(blob));
        } catch (e) {
          if (eCancelado(e)) throw e;
        }
      }
      if (!imagens.length) throw new Error('as fotos não foram liberadas');
      mostrarProgresso('Baixando a música…', 28);
      tarefaId = 'a' + Date.now();
      const som = await nat.baixar({ urls: [info.musica.url], nome: 'musica_' + (info.id || 'x') + (info.musica.converter ? '.mp4' : '.mp3'), id: tarefaId });
      const dados = await (await fetch(Cap.convertFileSrc(som.caminho))).arrayBuffer();
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctxA = new Ctx();
      let audio;
      try { audio = await new Promise((ok, falha) => ctxA.decodeAudioData(dados, ok, falha)); } finally { try { ctxA.close(); } catch (e) {} }
      const duracao = MontarVideo.duracaoDoVideo(imagens.length, audio.duration);
      const r = await MontarVideo.montar({
        imagens, audio, duracao, controle,
        aoProgresso: (p) => mostrarProgresso('Montando o vídeo… ' + Math.round(p * 100) + '% de ' + tempo(duracao) + ' (deixe o app aberto)', 30 + p * 62)
      });
      mostrarProgresso('Salvando na galeria…', 95);
      const nome = T.nomeArquivo(info, r.ext);
      const bytes = new Uint8Array(await r.blob.arrayBuffer());
      const PEDACO = 768 * 1024;
      let caminho = null;
      for (let i = 0; i < bytes.length; i += PEDACO) {
        const g = await nat.gravarCache({ nome, base64: emBase64(bytes.subarray(i, i + PEDACO)), anexar: i > 0 });
        caminho = g.caminho;
      }
      const pub = await nat.publicar({ caminho, pasta: 'video', nome, mime: r.tipo });
      concluir('mp4', pub, r.tipo, bytes.length, 0, caminho);
    } catch (e) {
      if (eCancelado(e)) estado('Cancelado.');
      else estado('Não consegui montar o vídeo: ' + (e.message || e), 'erro');
    } finally {
      cancelarAtual = null;
      travar(false);
    }
  }

  // Post de fotos: baixa todas as fotos para a galeria (Imagens › Salva Vídeo).
  async function baixarFotos() {
    if (ocupado || !info || !(info.fotos || []).length) return;
    travar(true);
    $('pronto').hidden = true;
    estado('');
    const fotos = info.fotos;
    let primeira = null;
    let primeiraLocal = '';
    let ok = 0;
    try {
      for (let n = 0; n < fotos.length; n++) {
        const rotulo = 'Baixando foto ' + (n + 1) + ' de ' + fotos.length + '…';
        mostrarProgresso(rotulo, (n / fotos.length) * 100);
        tarefaId = 'f' + Date.now() + n;
        const nome = T.nomeArquivo(info, 'jpg').replace(/\.jpg$/, '_' + String(n + 1).padStart(2, '0') + '.jpg');
        try {
          const tmp = await nat.baixar({ urls: fotos[n].urls, nome, id: tarefaId });
          const r = await nat.publicar({ caminho: tmp.caminho, pasta: 'foto', nome, mime: 'image/jpeg' });
          if (!primeira) { primeira = r; primeiraLocal = tmp.caminho; }
          ok++;
        } catch (e) {
          if (eCancelado(e)) throw e;
        }
      }
      if (!ok) throw new Error('as fotos não foram liberadas');
      concluir('foto', primeira, 'image/jpeg', 0, ok, primeiraLocal);
      if (ok < fotos.length) estado('Salvei ' + ok + ' de ' + fotos.length + ' fotos; as outras o TikTok não liberou.');
    } catch (e) {
      if (eCancelado(e)) estado('Download cancelado.');
      else estado('Não consegui baixar as fotos: ' + (e.message || e), 'erro');
    } finally {
      travar(false);
    }
  }

  // Volume igual ao do app: o TikTok/Instagram aumentam o som na hora de tocar; o arquivo vem mais baixo.
  // Mede o som e, se precisar, regrava só o som mais alto (sem distorcer; a imagem fica como veio).
  // Se não der (celular sem o recurso), salva o arquivo como veio.
  async function volumeDoApp(tmp, nome) {
    try {
      // Sem aviso na tela: o ajuste do volume é feito em silêncio (fica só o progresso do download).
      const blob = await (await fetch(Cap.convertFileSrc(tmp.caminho))).blob();
      const vol = await import('./volume.js');
      const m = await vol.medir(await blob.arrayBuffer());
      const g = vol.ganhoDb(m, info.loudness);
      if (!g) return tmp;
      const novo = await vol.aplicarGanho(blob, g);
      const bytes = new Uint8Array(await novo.arrayBuffer());
      const PEDACO = 768 * 1024;
      let caminho = null;
      for (let i = 0; i < bytes.length; i += PEDACO) {
        const r = await nat.gravarCache({ nome: 'vol_' + nome, base64: emBase64(bytes.subarray(i, i + PEDACO)), anexar: i > 0 });
        caminho = r.caminho;
      }
      return caminho ? { caminho, tamanho: bytes.length } : tmp;
    } catch (e) {
      console.warn('Volume não ajustado; salvo como veio', e);
      return tmp;
    }
  }

  // Baixa o vídeo de melhor som, tira o som e converte em MP3 320 kbps (a maior qualidade do MP3) aqui no celular.
  async function mp3DoVideo(nome, enderecos) {
    const tmp = await baixarTemp(enderecos || T.enderecosAudio, 'som_' + (info.id || 'video') + '.mp4', 'Baixando…', 50, 0);
    mostrarProgresso('Separando o som…', 52);
    const resp = await fetch(Cap.convertFileSrc(tmp.caminho));
    const dados = await resp.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    let audio;
    try {
      audio = await new Promise((ok, falha) => ctx.decodeAudioData(dados, ok, falha));
    } finally {
      try { ctx.close(); } catch (e) {}
    }
    const canais = [];
    for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) canais.push(audio.getChannelData(c));
    // Mesmo volume do app (sem distorcer).
    try {
      const vol = await import('./volume.js');
      const g = vol.ganhoDb(vol.medirCanais(canais), info.loudness);
      if (g) vol.criarLimitador(audio.sampleRate)(canais, Math.pow(10, g / 20));
    } catch (e) { console.warn('Volume do MP3 não ajustado', e); }
    const partes = await new Promise((ok, falha) => {
      const w = new Worker('mp3-worker.js');
      const parar = () => { w.terminate(); falha(Object.assign(new Error('cancelado'), { code: 'CANCELADO' })); };
      cancelarAtual = parar;
      w.onmessage = (ev) => {
        const m = ev.data;
        if (m.progresso != null) mostrarProgresso('Convertendo em MP3… ' + m.progresso + '%', 55 + m.progresso * 0.4);
        else if (m.pronto) { w.terminate(); ok(m.pronto); }
        else if (m.erro) { w.terminate(); falha(new Error(m.erro)); }
      };
      w.onerror = (e) => { w.terminate(); falha(new Error(e.message || 'erro na conversão')); };
      w.postMessage({ canais, taxa: audio.sampleRate, kbps: 320 });
    }).finally(() => { cancelarAtual = null; });

    // Grava o MP3 em pedaços (o caminho até a parte nativa é por texto).
    mostrarProgresso('Gravando o MP3…', 96);
    const tudo = juntar(partes);
    const PEDACO = 768 * 1024;
    let caminho = null;
    for (let i = 0; i < tudo.length; i += PEDACO) {
      const r = await nat.gravarCache({ nome, base64: emBase64(tudo.subarray(i, i + PEDACO)), anexar: i > 0 });
      caminho = r.caminho;
    }
    if (!caminho) throw new Error('MP3 vazio');
    return caminho;
  }

  let cancelarAtual = null;

  function juntar(partes) {
    let n = 0;
    for (const p of partes) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of partes) { out.set(p, o); o += p.length; }
    return out;
  }

  function emBase64(bytes) {
    let s = '';
    const B = 0x8000;
    for (let i = 0; i < bytes.length; i += B) s += String.fromCharCode.apply(null, bytes.subarray(i, i + B));
    return btoa(s);
  }

  // Capas do histórico ficam no banco do aparelho (IndexedDB): com boa qualidade são grandes demais para o localStorage.
  let bdCapas = null;
  function abrirCapas() {
    if (!bdCapas) bdCapas = new Promise((ok, falha) => {
      try {
        const r = indexedDB.open('baixar-capas', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('capas');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => falha(r.error);
      } catch (e) { falha(e); }
    });
    return bdCapas;
  }
  async function capaBD(modo, chave, valor) {
    try {
      const bd = await abrirCapas();
      return await new Promise((ok) => {
        const t = bd.transaction('capas', modo === 'ler' ? 'readonly' : 'readwrite');
        const st = t.objectStore('capas');
        const r = modo === 'ler' ? st.get(chave) : modo === 'gravar' ? st.put(valor, chave) : modo === 'chaves' ? st.getAllKeys() : modo === 'limpar' ? st.clear() : st.delete(chave);
        r.onsuccess = () => ok(r.result);
        r.onerror = () => ok(null);
      });
    } catch (e) { return null; }
  }
  // Apaga capas de itens que saíram da lista.
  async function podarCapas() {
    const vivas = new Set(lerHistorico().map((x) => String(x.quando)));
    const chaves = (await capaBD('chaves')) || [];
    for (const k of chaves) if (!vivas.has(String(k))) await capaBD('apagar', k);
  }
  // Coloca a capa guardada no aparelho na <img> (as antigas ficaram no próprio item).
  function porCapa(img, it) {
    if (!it.temCapa) return;
    capaBD('ler', String(it.quando)).then((d) => { if (d) img.src = d; });
  }

  // Capa do histórico (a do TikTok vence em dias): tirada do arquivo baixado, 540x720 JPEG com boa qualidade.
  async function miniatura(local, tipo) {
    if (!local || !Cap || !Cap.convertFileSrc) return '';
    const src = Cap.convertFileSrc(local);
    const L = 540, A = 720;
    const desenhar = (fonte, w, h) => {
      const c = document.createElement('canvas'); c.width = L; c.height = A;
      const g = c.getContext('2d');
      const esc = Math.max(L / w, A / h); // preenche o quadro (corta as sobras)
      g.imageSmoothingQuality = 'high';
      g.drawImage(fonte, (L - w * esc) / 2, (A - h * esc) / 2, w * esc, h * esc);
      return c.toDataURL('image/jpeg', 0.86);
    };
    const comLimite = (p) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(''), 8000))]);
    try {
      if (tipo === 'foto') {
        return await comLimite(new Promise((ok) => { const im = new Image(); im.onload = () => { try { ok(desenhar(im, im.naturalWidth, im.naturalHeight)); } catch (e) { ok(''); } }; im.onerror = () => ok(''); im.src = src; }));
      }
      return await comLimite(new Promise((ok) => {
        const v = document.createElement('video');
        v.muted = true; v.playsInline = true; v.preload = 'auto';
        v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
        v.onseeked = () => { try { ok(v.videoWidth ? desenhar(v, v.videoWidth, v.videoHeight) : ''); } catch (e) { ok(''); } v.removeAttribute('src'); v.load(); };
        v.onerror = () => ok('');
        v.src = src;
      }));
    } catch (e) { return ''; }
  }

  function concluir(tipo, r, mime, tamanho, qtd, local) {
    ultimoPronto = { uri: r.uri, mime };
    const pasta = tipo === 'mp4' ? 'Filmes › Salva Vídeo' : tipo === 'foto' ? 'Imagens › Salva Vídeo' : 'Música › Salva Vídeo';
    $('prontoTexto').textContent = '✓ Salvo em ' + pasta;
    $('pronto').hidden = false;
    if (plAberto) plSalvo('✓ Salvo em ' + pasta);
    if (!document.body.classList.contains('em-downloads')) $('navNovo').hidden = false;
    abaAtual = tipo === 'mp3' ? 'audio' : tipo === 'foto' ? 'foto' : 'video';
    if (info.autor && (info.rede || 'tiktok') === 'tiktok') guardarCriador(info.autor, { nome: info.nome, avatar: info.avatar });
    const quando = Date.now();
    guardarHistorico({
      tipo, uri: r.uri, mime, rede: info.rede || 'tiktok',
      id: info.id, autor: info.autor, nome: info.nome || '', desc: info.desc,
      quando, tamanho: tamanho || 0, qtd: qtd || 0, capa: info.capa || '', avatar: info.avatar || ''
    });
    const capa = info.capa || '';
    const id = info.id || 'x';
    (async () => {
      let mini = tipo !== 'mp3' ? await miniatura(local, tipo) : '';
      if (!mini && capa && nat) { // áudio, ou vídeo que o celular não conseguiu ler: usa a capa do post
        try { const c = await nat.baixar({ urls: [capa], nome: 'capa_' + id + '.jpg', id: 'c' + quando }); mini = await miniatura(c.caminho, 'foto'); } catch (e) {}
      }
      return mini;
    })().then(async (mini) => {
      if (!mini) return;
      await capaBD('gravar', String(quando), mini);
      const h = lerHistorico();
      const it = h.find((x) => x.quando === quando && x.uri === r.uri);
      if (!it) return;
      it.temCapa = true;
      try { localStorage.setItem(HIST, JSON.stringify(h)); } catch (e) {}
      desenharHistorico();
    });
  }

  async function abrir(uri, mime) {
    try { await nat.abrir({ uri, mime }); }
    catch (e) { estado('Não consegui abrir. Procure na galeria, pasta "Salva Vídeo".', 'erro'); }
  }

  // ---------- Histórico ----------

  function lerHistorico() {
    try { return JSON.parse(localStorage.getItem(HIST)) || []; } catch (e) { return []; }
  }

  function guardarHistorico(item) {
    const h = lerHistorico();
    h.unshift(item);
    try { localStorage.setItem(HIST, JSON.stringify(h.slice(0, 60))); } catch (e) {}
    if (h.length > 60) podarCapas();
    desenharHistorico();
    desenharCriadores();
  }

  // Fonte do celular (Samsung One UI), a mesma dos menus do Android: usa o arquivo já instalado no aparelho.
  // Peso pelo nome do arquivo (Light/Regular/Medium/Bold… ou 300/400/700); fonte variável (VF) cobre todos.
  async function usarFonteDoCelular() {
    if (!nat || !nat.fontesSistema || !Cap || !Cap.convertFileSrc) return;
    let arquivos = [];
    try { arquivos = (await nat.fontesSistema()).arquivos || []; } catch (e) { return; }
    // Prefere a "One UI" (a dos menus do Android, mais estreita) à "SamsungOne" antiga (mais larga) e à SECRoboto.
    const familia = (a) => { const n = a.split('/').pop().toLowerCase(); return /oneui/.test(n) ? 0 : /samsungone/.test(n) ? 1 : 2; };
    const melhor = Math.min(...arquivos.map(familia));
    arquivos = arquivos.filter((a) => familia(a) === melhor);
    if (!arquivos.length) return;
    const pesos = [['thin', 100], ['extralight', 200], ['light', 300], ['regular', 400], ['medium', 500], ['semibold', 600], ['extrabold', 800], ['bold', 700], ['black', 900], ['heavy', 900]];
    const regras = [];
    for (const a of arquivos) {
      const nome = a.split('/').pop().toLowerCase();
      if (/italic|condensed|mono|num|emoji|symbol/.test(nome)) continue;
      let peso = null;
      const n = nome.match(/(?:^|[^0-9])([1-9]00)(?:[^0-9]|$)/);
      if (n) peso = n[1];
      else if (/vf|variable/.test(nome)) peso = '100 900';
      else { const p = pesos.find(([k]) => nome.replace(/[-_ ]/g, '').includes(k)); peso = p ? String(p[1]) : '400'; }
      regras.push('@font-face{font-family:"FonteCelular";src:url("' + Cap.convertFileSrc(a) + '");font-weight:' + peso + ';font-display:swap}');
    }
    if (!regras.length) return;
    const st = document.createElement('style');
    st.textContent = regras.join('\n') + '\nbody,button,input{font-family:"FonteCelular",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}';
    document.head.appendChild(st);
  }

  // Vídeos salvos pelo "Baixar rápido" do Compartilhar (sem abrir o app): entram no Histórico, com a capa do post.
  async function puxarRapidos() {
    if (!nat || !nat.rapidos) return;
    let lista = [];
    try { lista = (await nat.rapidos()).lista || []; } catch (e) { return; }
    lista.sort((a, b) => a.quando - b.quando);
    for (const it of lista) {
      if (!it || !it.uri) continue;
      if (it.autor) guardarCriador(it.autor, { nome: it.nome, avatar: it.avatar });
      guardarHistorico({
        tipo: 'mp4', uri: it.uri, mime: 'video/mp4', rede: 'tiktok', id: it.id, autor: it.autor || '', nome: it.nome || '',
        desc: it.desc || '', quando: it.quando, tamanho: it.tamanho || 0, qtd: 0, capa: it.capa || '', avatar: it.avatar || ''
      });
    }
    for (const it of lista) {
      if (!it || !it.uri || !it.capa) continue;
      try {
        const c = await nat.baixar({ urls: [it.capa], nome: 'capa_' + (it.id || 'x') + '.jpg', id: 'c' + it.quando });
        const mini = await miniatura(c.caminho, 'foto');
        if (!mini) continue;
        await capaBD('gravar', String(it.quando), mini);
        const h = lerHistorico();
        const x = h.find((y) => y.quando === it.quando && y.uri === it.uri);
        if (!x) continue;
        x.temCapa = true;
        try { localStorage.setItem(HIST, JSON.stringify(h)); } catch (e) {}
        desenharHistorico();
      } catch (e) {}
    }
  }

  // ---------- Barra de baixo: Início / Downloads ----------
  function irPara(tela) {
    const dl = tela === 'downloads';
    document.body.classList.toggle('em-downloads', dl);
    $('telaDownloads').hidden = !dl;
    $('navInicio').classList.toggle('barra__bt--on', !dl);
    $('navDownloads').classList.toggle('barra__bt--on', dl);
    if (dl) { $('navInicio').removeAttribute('aria-current'); $('navDownloads').setAttribute('aria-current', 'page'); $('navNovo').hidden = true; desenharHistorico(); }
    else { $('navDownloads').removeAttribute('aria-current'); $('navInicio').setAttribute('aria-current', 'page'); }
    desenharMini();
    window.scrollTo(0, 0);
  }

  // Símbolos de cada tipo: vídeo (tela com play), foto (moldura com montanha) e música (clave de sol).
  const SIMBOLO = {
    video: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 9.2v5.6l4.6-2.8z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>',
    foto: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="9" cy="10" r="1.8" fill="currentColor"/><path d="M4.5 17.5l5-5 3.5 3.5 2.5-2.5 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>',
    audio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10.5v3M6.5 7.5v9M10 4.5v15M13.5 8v8M17 6v12M20.5 10v4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>'
  };

  // Quadradinho do histórico (vídeos e fotos): capa, símbolo do tipo, de onde veio; tocar abre no celular.
  function quadroHistorico(it) {
    const li = document.createElement('li');
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'quadro';
    const t = tipoDe(it);
    bt.setAttribute('aria-label', (t === 'foto' ? 'Abrir fotos de ' : 'Abrir vídeo de ') + (it.autor ? '@' + it.autor : ''));
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    const sem = () => { img.remove(); bt.classList.add('quadro--sem'); };
    if (it.mini || it.capa || it.temCapa) { if (it.mini || it.capa) img.src = it.mini || it.capa; img.onerror = sem; porCapa(img, it); bt.append(img); } else bt.classList.add('quadro--sem');
    const simb = document.createElement('span');
    simb.className = 'quadro__tipo';
    simb.innerHTML = SIMBOLO[t];
    const base = document.createElement('span');
    base.className = 'quadro__base';
    const rede = redeDe(it) === 'instagram' ? 'Instagram' : 'TikTok';
    base.innerHTML = '<i class="ponto ' + (rede === 'Instagram' ? 'ig' : 'tt') + '"></i>';
    base.append(document.createTextNode(t === 'foto' ? (it.qtd > 1 ? it.qtd + ' fotos' : '1 foto') : (it.tamanho ? mb(it.tamanho) : rede)));
    const play = document.createElement('span');
    play.className = 'quadro__play';
    play.innerHTML = t === 'foto' ? '' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
    bt.append(simb, play, base);
    bt.addEventListener('click', () => abrir(it.uri, it.mime));
    li.className = 'item-hist';
    li.append(bt, perfilDoItem(it));
    return li;
  }

  // Foto e @ de quem postou, colado embaixo do item. TikTok: abre a tela com todos os vídeos da pessoa.
  function perfilDoItem(it) {
    const tiktok = redeDe(it) !== 'instagram';
    const bt = document.createElement('button');
    bt.type = 'button';
    bt.className = 'perfil-item' + (tiktok ? '' : ' perfil-item--ig');
    const foto = document.createElement('span');
    foto.className = 'perfil-item__foto';
    fotoCriador(foto, it.autor || '?', (lerCriadores()[it.autor] || {}).avatar || it.avatar);
    const nome = document.createElement('span');
    nome.className = 'perfil-item__nome';
    nome.textContent = it.autor ? '@' + it.autor : (tiktok ? 'TikTok' : 'Instagram');
    bt.append(foto, nome);
    if (tiktok && it.autor) {
      bt.setAttribute('aria-label', 'Ver todos os vídeos de @' + it.autor);
      const seta = document.createElement('span');
      seta.className = 'perfil-item__seta';
      seta.textContent = '›';
      bt.append(seta);
      bt.addEventListener('click', () => { irPara('inicio'); abrirPerfil(it.autor); });
    } else bt.disabled = true;
    return bt;
  }

  // Ondinha decorativa do cartão de áudio (alturas tiradas do número do vídeo: cada áudio tem a sua).
  function ondaDoAudio(semente) {
    let x = 0;
    for (const c of String(semente || 'audio')) x = (x * 31 + c.charCodeAt(0)) >>> 0;
    let barras = '';
    for (let i = 0; i < 32; i++) {
      x = (x * 1103515245 + 12345) >>> 0;
      const h = 4 + ((x >>> 16) % 17) * (0.55 + 0.45 * Math.sin(i / 4));
      barras += '<rect x="' + (i * 5) + '" y="' + (12 - h / 2).toFixed(1) + '" width="3" height="' + Math.max(3, h).toFixed(1) + '" rx="1.5"/>';
    }
    return '<svg viewBox="0 0 158 24" preserveAspectRatio="none" aria-hidden="true">' + barras + '</svg>';
  }

  // ---------- Tocador de áudio do histórico ----------
  // No celular usa o tocador nativo (plugin "Tocador"): segue tocando com o app fechado e aparece na notificação e
  // na tela de bloqueio com capa, nome, voltar, pausar e próximo (como Spotify). No navegador (testes): <audio>.
  // A fila são os áudios do histórico, na ordem da lista.
  const tocNat = plugin('Tocador');
  const audioWeb = tocNat ? null : new Audio();
  const som = { q: 0, tocando: false, pos: 0, dur: 0 };
  const ICONE_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>';
  const ICONE_PAUSA = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"/></svg>';
  const audiosDoHistorico = () => lerHistorico().filter((it) => tipoDe(it) === 'audio' && it.uri);
  const tituloDoAudio = (it) => (it.desc ? it.desc : 'Som do vídeo' + (it.autor ? ' de @' + it.autor : ''));
  const minSeg = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');

  function marcarAudio() {
    document.querySelectorAll('.audio-item').forEach((li) => {
      const meu = Number(li.dataset.q) === som.q;
      const tocando = meu && som.tocando;
      li.classList.toggle('audio-item--tocando', tocando);
      li.classList.toggle('audio-item--ativo', meu);
      const bt = li.querySelector('.audio-cartao__play');
      bt.innerHTML = tocando ? ICONE_PAUSA : ICONE_PLAY;
      bt.setAttribute('aria-label', tocando ? 'Pausar' : 'Tocar aqui no app');
      const p = meu && som.dur ? (som.pos / som.dur) * 100 : 0;
      li.style.setProperty('--prog', p.toFixed(2) + '%');
      const tempo = li.querySelector('.audio-cartao__tempo');
      if (tempo) tempo.textContent = meu && som.dur ? minSeg(som.pos) + ' / ' + minSeg(som.dur) : '';
    });
  }

  // Barra flutuante (embaixo, acima da barra de telas): aparece fora da lista de áudios quando o áudio está tocando.
  // Pausado continua aparecendo só se foi pausado fora da lista (na própria barra, em Vídeo/Foto/Início);
  // se foi pausado na lista de áudios, a barra não aparece nas outras telas.
  let miniQ = -1;
  let eraTocando = false;
  let pausaNaLista = false;
  const listaDeAudiosNaTela = () => !$('telaDownloads').hidden && abaAtual === 'audio';
  function desenharMini() {
    const bar = $('miniSom');
    if (!bar) return;
    const listaNaTela = listaDeAudiosNaTela();
    if (som.tocando) pausaNaLista = false;
    else if (eraTocando) pausaNaLista = listaNaTela;
    eraTocando = som.tocando;
    const it = som.q ? audiosDoHistorico().find((x) => x.quando === som.q) : null;
    const mostrar = !!it && !listaNaTela && (som.tocando || !pausaNaLista);
    bar.classList.toggle('mini-som--on', mostrar);
    document.body.classList.toggle('com-mini', mostrar);
    if (!it) { miniQ = -1; return; }
    if (miniQ !== it.quando) {
      miniQ = it.quando;
      $('miniTitulo').textContent = tituloDoAudio(it);
      $('miniAutor').textContent = it.autor ? '@' + it.autor : 'Salva Vídeo';
      const img = $('miniCapa');
      img.hidden = !(it.mini || it.capa || it.temCapa);
      img.removeAttribute('src');
      if (it.mini || it.capa) img.src = it.mini || it.capa;
      porCapa(img, it);
    }
    $('miniPlay').innerHTML = som.tocando ? ICONE_PAUSA : ICONE_PLAY;
    $('miniPlay').setAttribute('aria-label', som.tocando ? 'Pausar' : 'Tocar');
    bar.style.setProperty('--prog', (som.dur ? (som.pos / som.dur) * 100 : 0).toFixed(2) + '%');
  }

  function somMudou() { marcarAudio(); desenharMini(); }

  // Capa pequena (data URL) para a notificação: a do histórico fica guardada no aparelho (IndexedDB).
  function capaParaNotificacao(it) {
    return new Promise((ok) => {
      if (!(it.mini || it.capa || it.temCapa)) { ok(''); return; }
      const img = new Image();
      let feito = false;
      const fim = (v) => { if (!feito) { feito = true; ok(v); } };
      img.onload = () => {
        try {
          // Inteira e em boa resolução: o tocador do celular usa a capa de fundo do cartão.
          const e = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * e); c.height = Math.round(img.naturalHeight * e);
          const g = c.getContext('2d');
          g.imageSmoothingQuality = 'high';
          g.drawImage(img, 0, 0, c.width, c.height);
          fim(c.toDataURL('image/jpeg', 0.88));
        } catch (x) { fim(/^https?:/.test(img.src) ? img.src : ''); }
      };
      img.onerror = () => { if (!it.temCapa) fim(''); };
      if (it.mini || it.capa) img.src = it.mini || it.capa;
      porCapa(img, it);
      setTimeout(() => fim(''), 1500);
    });
  }

  async function tocarAudio(it) {
    if (som.q === it.quando) { alternarAudio(); return; }
    const fila = audiosDoHistorico();
    const ind = Math.max(0, fila.findIndex((x) => x.quando === it.quando));
    som.q = it.quando; som.tocando = true; som.pos = 0; som.dur = 0;
    somMudou();
    if (tocNat) {
      try {
        const capas = await Promise.all(fila.map(capaParaNotificacao));
        await tocNat.tocar({ indice: ind, lista: fila.map((x, k) => ({ id: String(x.quando), uri: x.uri, titulo: tituloDoAudio(x), autor: x.autor ? '@' + x.autor : 'Salva Vídeo', capa: capas[k] })) });
      } catch (e) { estado('Não consegui tocar aqui. Toque no meio do cartão para abrir no celular.', 'erro'); som.q = 0; somMudou(); }
    } else {
      audioWeb.src = Cap && Cap.convertFileSrc ? Cap.convertFileSrc(it.uri) : it.uri;
      audioWeb.play().catch(() => {});
    }
  }

  function alternarAudio() {
    if (!som.q) return;
    if (tocNat) { som.tocando = !som.tocando; somMudou(); tocNat.alternar().catch(() => {}); return; }
    if (audioWeb.paused) audioWeb.play().catch(() => {}); else audioWeb.pause();
  }
  function pularAudio(passo) {
    if (!som.q) return;
    if (tocNat) { (passo > 0 ? tocNat.proximo() : tocNat.anterior()).catch(() => {}); return; }
    if (passo < 0 && audioWeb.currentTime > 3) { audioWeb.currentTime = 0; return; }
    const fila = audiosDoHistorico();
    const k = fila.findIndex((x) => x.quando === som.q) + passo;
    if (k >= 0 && k < fila.length) { som.q = 0; tocarAudio(fila[k]); } else if (passo < 0) audioWeb.currentTime = 0;
  }
  function pararAudio() {
    if (tocNat) tocNat.parar().catch(() => {}); else { audioWeb.pause(); audioWeb.removeAttribute('src'); }
    som.q = 0; som.tocando = false; som.pos = som.dur = 0;
    somMudou();
  }

  if (tocNat) {
    const doNativo = (e) => {
      if (!e || !e.ativo) { som.q = 0; som.tocando = false; som.pos = som.dur = 0; }
      else { som.q = Number(e.id) || 0; som.tocando = !!e.tocando && !e.fim; som.pos = e.posicao || 0; som.dur = e.duracao || 0; }
      somMudou();
    };
    tocNat.addListener('estado', doNativo);
    // Ao abrir o app de novo: pode estar tocando (pela notificação) desde antes.
    tocNat.estado().then(doNativo).catch(() => {});
    if (appCap && appCap.addListener) appCap.addListener('resume', () => tocNat.estado().then(doNativo).catch(() => {}));
  } else {
    const doWeb = () => { som.tocando = !audioWeb.paused; som.pos = audioWeb.currentTime || 0; som.dur = audioWeb.duration || 0; somMudou(); };
    ['play', 'pause', 'timeupdate', 'loadedmetadata'].forEach((e) => audioWeb.addEventListener(e, doWeb));
    audioWeb.addEventListener('ended', () => {
      const fila = audiosDoHistorico();
      const k = fila.findIndex((x) => x.quando === som.q) + 1;
      if (k > 0 && k < fila.length) { som.q = 0; tocarAudio(fila[k]); } else { audioWeb.currentTime = 0; doWeb(); }
    });
    audioWeb.addEventListener('error', () => { if (som.q && audioWeb.getAttribute('src')) estado('Não consegui tocar aqui. Toque no meio do cartão para abrir no celular.', 'erro'); som.q = 0; somMudou(); });
  }

  // Cartão do áudio: capa, título, ondinha (enche conforme toca), informações. Meio abre no celular; play toca aqui.
  function cartaoAudio(it) {
    const li = document.createElement('li');
    li.className = 'item-hist audio-item';
    li.dataset.q = it.quando;
    const cartao = document.createElement('div');
    cartao.className = 'audio-cartao';
    cartao.setAttribute('role', 'button');
    cartao.tabIndex = 0;
    cartao.setAttribute('aria-label', 'Abrir áudio de ' + (it.autor ? '@' + it.autor : '') + ' no celular');
    const arte = document.createElement('span');
    arte.className = 'audio-cartao__arte';
    if (it.mini || it.capa || it.temCapa) {
      const img = document.createElement('img');
      img.alt = '';
      img.onerror = () => img.remove();
      if (it.mini || it.capa) img.src = it.mini || it.capa;
      porCapa(img, it);
      arte.append(img);
    }
    const selo = document.createElement('span');
    selo.className = 'audio-cartao__selo';
    selo.innerHTML = SIMBOLO.audio;
    arte.append(selo);
    const meio = document.createElement('span');
    meio.className = 'audio-cartao__meio';
    const titulo = document.createElement('b');
    titulo.textContent = it.desc ? it.desc : 'Som do vídeo' + (it.autor ? ' de @' + it.autor : '');
    const onda = document.createElement('span');
    onda.className = 'audio-cartao__onda';
    const desenho = ondaDoAudio(it.id || it.quando);
    onda.innerHTML = desenho + '<span class="audio-cartao__cheia">' + desenho + '</span>';
    const info = document.createElement('small');
    const d = new Date(it.quando);
    info.textContent = 'MP3' + (it.tamanho ? ' · ' + mb(it.tamanho) : '') + ' · ';
    const data = document.createElement('span');
    data.className = 'audio-cartao__data';
    data.textContent = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    info.append(data);
    const tempo = document.createElement('em');
    tempo.className = 'audio-cartao__tempo';
    info.append(tempo);
    meio.append(titulo, onda, info);
    const play = document.createElement('button');
    play.type = 'button';
    play.className = 'audio-cartao__play';
    play.innerHTML = ICONE_PLAY;
    play.setAttribute('aria-label', 'Tocar aqui no app');
    play.addEventListener('click', (e) => { e.stopPropagation(); tocarAudio(it); });
    cartao.append(arte, meio, play);
    cartao.addEventListener('click', () => { pararAudio(); abrir(it.uri, it.mime); });
    cartao.addEventListener('keydown', (e) => { if (e.key === 'Enter') cartao.click(); });
    li.append(cartao, perfilDoItem(it));
    return li;
  }


  function desenharHistorico() {
    desenharMini();
    const todos = lerHistorico();
    const h = todos.filter((it) => tipoDe(it) === abaAtual);
    for (const [aba, id, n] of [['video', 'abaVideos', 'nVideos'], ['foto', 'abaFotos', 'nFotos'], ['audio', 'abaAudios', 'nAudios']]) {
      $(n).textContent = todos.filter((it) => tipoDe(it) === aba).length;
      $(id).classList.toggle('aba--on', abaAtual === aba);
      $(id).setAttribute('aria-selected', String(abaAtual === aba));
    }
    const ul = $('lista');
    ul.textContent = '';
    const emGrade = abaAtual !== 'audio';
    ul.classList.toggle('lista--grade', emGrade);
    $('vazio').textContent = abaAtual === 'audio' ? 'Nenhum áudio baixado ainda.' : abaAtual === 'foto' ? 'Nenhuma foto baixada ainda.' : 'Nenhum vídeo baixado ainda.';
    $('vazio').hidden = h.length > 0;
    $('limparHist').hidden = todos.length === 0;
    if (emGrade) { h.forEach((it) => ul.append(quadroHistorico(it))); return; }
    h.forEach((it) => ul.append(cartaoAudio(it)));
    marcarAudio();
    return;
    h.forEach((it) => {
      const li = document.createElement('li');
      const tipo = document.createElement('span');
      tipo.className = 'tipo ' + it.tipo;
      tipo.innerHTML = SIMBOLO[tipoDe(it)];
      const txt = document.createElement('div');
      txt.className = 'txt';
      const b = document.createElement('b');
      b.textContent = (it.autor ? '@' + it.autor : 'TikTok') + (it.desc ? ' — ' + it.desc : '');
      const s = document.createElement('span');
      const d = new Date(it.quando);
      s.textContent = (it.tipo === 'mp3' ? 'MP3' : it.tipo === 'foto' ? (it.qtd > 1 ? it.qtd + ' fotos' : 'Foto') : 'Vídeo') + ' · ' +
        d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) +
        (it.tamanho ? ' · ' + mb(it.tamanho) : '');
      // De onde veio (TikTok ou Instagram), já que as abas agora são por tipo.
      const rede = document.createElement('span');
      rede.className = 'rede-mini ' + (redeDe(it) === 'instagram' ? 'ig' : 'tt');
      rede.textContent = (redeDe(it) === 'instagram' ? 'Instagram' : 'TikTok') + ' · ';
      s.prepend(rede);
      txt.append(b, s);
      const bt = document.createElement('button');
      bt.className = 'btn btn--sec btn--peq';
      bt.type = 'button';
      bt.textContent = '▶ Abrir';
      bt.addEventListener('click', () => abrir(it.uri, it.mime));
      li.append(tipo, txt, bt);
      ul.append(li);
    });
  }

  // ---------- Criadores recentes ----------

  function lerCriadores() {
    try { return JSON.parse(localStorage.getItem(CRIADORES)) || {}; } catch (e) { return {}; }
  }

  function guardarCriador(autor, dados) {
    const c = lerCriadores();
    const atual = c[autor] || {};
    c[autor] = { nome: dados.nome || atual.nome || '', avatar: dados.avatar || atual.avatar || '' };
    try { localStorage.setItem(CRIADORES, JSON.stringify(c)); } catch (e) {}
  }

  // Foto redonda do criador; sem foto (ou se a foto venceu), mostra a primeira letra.
  function fotoCriador(el, autor, avatar) {
    el.textContent = '';
    const letra = () => { el.textContent = (autor || '?').replace(/^[^a-z0-9]+/i, '').charAt(0).toUpperCase() || '?'; };
    if (!avatar) { letra(); return; }
    const img = document.createElement('img');
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.style.cssText = 'width:100%;height:100%;border-radius:50%;object-fit:cover';
    img.onerror = () => { img.remove(); letra(); };
    img.src = avatar;
    el.append(img);
  }

  function desenharCriadores() {
    const c = lerCriadores();
    const vistos = new Set();
    const autores = [];
    for (const it of lerHistorico()) {
      if (redeDe(it) !== 'tiktok') continue;
      if (it.autor && !vistos.has(it.autor)) { vistos.add(it.autor); autores.push(it.autor); }
    }
    const box = $('listaCriadores');
    box.textContent = '';
    $('criadores').hidden = autores.length === 0;
    autores.slice(0, 20).forEach((autor) => {
      const d = c[autor] || {};
      const bt = document.createElement('button');
      bt.type = 'button';
      bt.className = 'criador';
      const foto = document.createElement('span');
      foto.className = 'criador__foto';
      fotoCriador(foto, autor, d.avatar);
      const nome = document.createElement('span');
      nome.className = 'criador__nome';
      nome.textContent = d.nome || '@' + autor;
      bt.append(foto, nome);
      bt.addEventListener('click', () => abrirPerfil(autor));
      box.append(bt);
    });
  }

  // ---------- Perfil: todos os vídeos do criador ----------

  let perfilAtual = '';
  let perfilLista = [];
  let perfilMax = 60;
  let perfilPedido = '';
  let ouvintePerfil = null;
  const itensGrade = new Map();

  function estadoPerfil(txt, carregando) {
    $('perfilEstado').textContent = txt || '';
    $('perfilEstado').className = 'perfil__estado' + (carregando ? ' carregando' : '');
    rodaFimGrade();
  }
  // Bolinha girando no fim da grade enquanto ainda há vídeos para aparecer ou a busca continua.
  function rodaFimGrade() {
    const temMais = perfilMostrar < perfilLista.length || $('perfilEstado').classList.contains('carregando');
    $('gradeFim').classList.toggle('grade__fim--roda', temMais && perfilLista.length > 0);
  }

  let perfilTotal = 0;      // quantos vídeos o TikTok diz que o perfil tem (0 = não sabe)
  let perfilConferir = null; // avisa a busca em andamento quando o total chega
  async function abrirPerfil(autor) {
    if (!nat) return;
    perfilAtual = autor;
    perfilTotal = 0;
    perfilLista = [];
    perfilDiag = {};
    reservaDiag = '';
    $('verificarTT').hidden = true;
    $('avisoVerificar').hidden = true;
    perfilMostrar = PASSO_GRADE;
    perfilMax = 5000; // todos os vídeos do perfil (o navegador escondido vai rolando até o fim)
    itensGrade.clear();
    $('grade').textContent = '';
    const d = lerCriadores()[autor] || {};
    $('perfilUsuario').textContent = '@' + autor;
    $('perfilNome').textContent = d.nome || '';
    fotoCriador($('perfilFoto'), autor, d.avatar);
    $('perfil').hidden = false;
    $('perfil').scrollTop = 0;
    document.body.classList.add('travado');
    // Nome, foto e quantidade de vídeos atualizados (a foto do TikTok vence depois de uns dias).
    nat.pegar({ url: 'https://www.tiktok.com/@' + autor }).then((r) => {
      const p = T.lerPerfil(r.texto);
      if (!p || perfilAtual !== autor) return;
      guardarCriador(autor, p);
      $('perfilNome').textContent = p.nome; // a quantidade de vídeos da página não é confiável sem login
      fotoCriador($('perfilFoto'), autor, p.avatar);
      desenharCriadores();
      if (p.privado) estadoPerfil('Este perfil é privado: o TikTok não mostra os vídeos.');
    }).catch(() => {});
    await carregarRecentes(autor);
    if (perfilAtual === autor) carregarVideosPerfil();
  }

  // Vídeos mais recentes pela página de perfil incorporado (rápida e sem depender do navegador escondido).
  async function carregarRecentes(autor) {
    estadoPerfil('Carregando os vídeos…', true);
    try {
      const r = await nat.pegar({ url: 'https://www.tiktok.com/embed/@' + autor });
      const e = T.lerEmbedPerfil(r.texto);
      if (!e || perfilAtual !== autor) return;
      if (e.perfil.nome && !$('perfilNome').textContent) $('perfilNome').textContent = e.perfil.nome;
      if (e.perfil.avatar && !lerCriadores()[autor]?.avatar) {
        guardarCriador(autor, e.perfil);
        fotoCriador($('perfilFoto'), autor, e.perfil.avatar);
        desenharCriadores();
      }
      T.juntarVideosPerfil(perfilLista, e.videos, autor);
      desenharGrade();
      prepararGrade(); // deixa os vídeos prontos para baixar na hora
    } catch (e) {}
  }

  // Segunda fonte da lista do perfil: tikwm.com, de 35 em 35 (o TikTok às vezes trava o navegador escondido
  // depois dos primeiros vídeos). Devolve true se chegou ao fim do perfil.
  async function perfilPeloTikwm(autor, pedido, aoAchar, parou) {
    let cursor = '0';
    let erros = 0;
    for (let pag = 0; pag < 200; pag++) {
      if (perfilPedido !== pedido || parou()) return false;
      try {
        const r = await nat.pegar({ url: 'https://www.tikwm.com/api/user/posts?unique_id=' + encodeURIComponent(autor) + '&count=35&cursor=' + encodeURIComponent(cursor) });
        const p = T.lerTikwmPerfil(r.texto, autor);
        if (!p) { reservaDiag = 'erro ' + (r.status || '') + (/Just a moment|challenge/i.test(r.texto || '') ? ' (bloqueou)' : ''); mostrarDiag(); throw new Error('sem lista'); }
        reservaDiag = 'ok +' + p.itens.length;
        mostrarDiag();
        erros = 0;
        if (p.itens.length) aoAchar(p.itens);
        if (!p.mais || !p.cursor || p.cursor === cursor) return !p.mais;
        cursor = p.cursor;
      } catch (e) {
        if (++erros >= 3) return false; // tikwm fora do ar ou limitando: fica com o que o navegador achar
        await new Promise((ok) => setTimeout(ok, 2500));
        continue;
      }
      await new Promise((ok) => setTimeout(ok, 1100)); // o tikwm aceita ~1 pedido por segundo
    }
    return false;
  }

  // Linha pequena com o que aconteceu na busca (para o Anderson mandar print quando não carregar tudo).
  let perfilDiag = {};
  let reservaDiag = '';
  // O TikTok pediu verificação ao navegador escondido: só a pessoa resolve (arrastar a peça).
  function pedirVerificacao() {
    $('verificarTT').hidden = false;
    $('avisoVerificar').hidden = false;
  }
  // O que aconteceu na busca fica só por dentro: serve para mostrar o aviso da verificação quando o TikTok pede.
  function mostrarDiag(d) {
    if (d) perfilDiag = d;
    if (d && d.verificacao && !(d.respostas > 0)) pedirVerificacao();
  }


  async function carregarVideosPerfil() {
    const autor = perfilAtual;
    const pedido = 'p' + Date.now();
    perfilPedido = pedido;
    $('maisVideos').hidden = true;
    if (!perfilLista.length) await carregarRecentes(autor);
    if (perfilPedido !== pedido) return;
    const antes = perfilLista.length;
    estadoPerfil(antes ? antes + ' vídeos — procurando mais…' : 'Carregando os vídeos…', true);
    if (ouvintePerfil) { try { await ouvintePerfil.remove(); } catch (e) {} }
    let pronto = false; // terminou (o navegador achou o fim, ou já mostrou o resultado)
    // Já tem todos os vídeos que o TikTok diz que o perfil tem: termina na hora (sem esperar o navegador).
    let acabarJa = null;
    const atalho = new Promise((ok) => { acabarJa = ok; });
    const completo = () => false; // o TikTok sem login informa menos vídeos do que o perfil tem: não dá para parar pelo número
    const conferir = () => {
      if (pronto || perfilPedido !== pedido || !completo()) return;
      try { nat.pararPerfil(); } catch (e) {}
      acabarJa({ itens: [], fim: true });
    };
    perfilConferir = conferir;
    const procurando = () => estadoPerfil(perfilLista.length + (perfilTotal ? ' de ' + perfilTotal : '') + ' vídeos — procurando mais…', true);
    ouvintePerfil = await nat.addListener('perfilItens', (p) => {
      if (p.id !== pedido || perfilPedido !== pedido || pronto) return;
      mostrarDiag(p.diag);
      T.juntarVideosPerfil(perfilLista, p.itens, autor);
      desenharGrade();
      if (perfilLista.length) procurando();
      conferir();
    });
    conferir();
    // As duas fontes ao mesmo tempo; se o tikwm trouxer o perfil inteiro, fecha o navegador escondido.
    let tikwmFim = false;
    const tikwm = perfilPeloTikwm(autor, pedido, (itens) => {
      if (perfilPedido !== pedido || pronto) return;
      T.juntarVideosPerfil(perfilLista, itens, autor);
      desenharGrade();
      procurando();
      conferir();
    }, () => pronto).then((fim) => {
      tikwmFim = fim;
      if (fim && perfilPedido === pedido) { try { nat.pararPerfil(); } catch (e) {} }
      return fim;
    }, () => false);
    try {
      // Limite de 4 min e 20 s: se o navegador escondido travar, a tela não fica carregando para sempre.
      let r = await Promise.race([
        nat.perfilVideos({ usuario: autor, max: perfilMax, id: pedido }).catch((e) => { if (tikwmFim || completo()) return { itens: [], fim: completo() }; throw e; }),
        atalho,
        new Promise((ok) => setTimeout(() => ok({ itens: [] }), 260000))
      ]);
      if (perfilPedido !== pedido) return;
      if (r.fim) pronto = true;
      else await tikwm; // o navegador parou antes do fim: espera o tikwm terminar
      if (perfilPedido !== pedido) return;
      pronto = true;
      if (r.diag) mostrarDiag(r.diag);
      r = { itens: r.itens || [], fim: !!r.fim || tikwmFim || completo() };
      T.juntarVideosPerfil(perfilLista, r.itens, autor);
      desenharGrade();
      const faltam = perfilTotal > 0 && perfilLista.length < perfilTotal;
      if (perfilLista.length && faltam) {
        // O TikTok diz quantos vídeos o perfil tem: mostra quantos vieram e deixa procurar o resto.
        estadoPerfil(perfilLista.length + ' de ' + perfilTotal + ' vídeos — o TikTok não mostrou os outros agora. Toque num vídeo para baixar.');
        $('maisVideos').textContent = 'Procurar os que faltam';
        $('maisVideos').hidden = false;
      } else if (perfilLista.length && perfilLista.length === antes && !r.fim) {
        // Só vieram os recentes: mostra e deixa procurar os mais antigos de novo.
        estadoPerfil('Os ' + perfilLista.length + ' vídeos mais recentes. Toque num vídeo para baixar.');
        $('maisVideos').textContent = 'Procurar vídeos mais antigos';
        $('maisVideos').hidden = false;
      } else if (perfilLista.length) {
        // r.fim = o TikTok respondeu que não tem mais vídeos (ou já veio a quantidade do perfil).
        estadoPerfil(perfilLista.length + ' vídeos' + (r.fim ? ' — são todos do perfil.' : '.') + ' Toque num vídeo para baixar.');
        $('maisVideos').textContent = 'Procurar mais vídeos';
        $('maisVideos').hidden = !!r.fim;
      } else {
        estadoPerfil('O TikTok não mostrou os vídeos agora. Tente de novo daqui a pouco.');
        $('maisVideos').textContent = 'Tentar de novo';
        $('maisVideos').hidden = false;
      }
    } catch (e) {
      if (perfilPedido !== pedido || eCancelado(e)) return;
      if (perfilLista.length) {
        estadoPerfil('Os ' + perfilLista.length + ' vídeos mais recentes. Toque num vídeo para baixar.');
        $('maisVideos').textContent = 'Procurar vídeos mais antigos';
        $('maisVideos').hidden = false;
        return;
      }
      estadoPerfil('Não consegui abrir o perfil. Confira a internet e tente de novo.');
      $('maisVideos').textContent = 'Tentar de novo';
      $('maisVideos').hidden = false;
    }
  }

  // A grade mostra só o que cabe na tela e vai mostrando mais conforme desce (a lista inteira carrega por trás).
  const PASSO_GRADE = 18;
  let perfilMostrar = PASSO_GRADE;
  let obsGrade = null;
  function vigiarFimDaGrade() {
    if (obsGrade) return;
    const fim = $('gradeFim');
    obsGrade = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting) || perfilMostrar >= perfilLista.length) return;
      perfilMostrar += PASSO_GRADE;
      desenharGrade();
    }, { root: $('perfil'), rootMargin: '0px 0px 900px 0px' });
    obsGrade.observe(fim);
  }
  // Observar de novo faz o vigia olhar na hora: se o fim da grade ainda está perto da tela, mostra mais.
  function conferirFimDaGrade() {
    if (!obsGrade || perfilMostrar >= perfilLista.length) return;
    const fim = $('gradeFim');
    obsGrade.unobserve(fim);
    requestAnimationFrame(() => obsGrade.observe(fim));
  }

  function desenharGrade() {
    const grade = $('grade');
    vigiarFimDaGrade();
    if (plAberto) perfilLista.forEach((v) => { if (!plSlides.has(v.id)) plNovoSlide(v); });
    perfilLista.slice(0, perfilMostrar).forEach((v) => {
      let bt = itensGrade.get(v.id);
      if (!bt) {
        bt = document.createElement('button');
        bt.type = 'button';
        bt.className = 'grade__item';
        bt.setAttribute('aria-label', 'Vídeo ' + (itensGrade.size + 1));
        bt.addEventListener('click', () => abrirPlayer(v));
        if (v.tipo === 'photo') {
          const f = document.createElement('span');
          f.className = 'foto';
          f.textContent = 'Fotos';
          bt.append(f);
        }
        itensGrade.set(v.id, bt);
        grade.append(bt);
      }
      if (v.capa && !bt.querySelector('img')) {
        const img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.onerror = () => img.remove();
        img.src = v.capa;
        bt.prepend(img);
      }
      if (v.views && !bt.querySelector('.views')) {
        const s = document.createElement('span');
        s.className = 'views';
        s.textContent = '▶ ' + v.views;
        bt.append(s);
      }
    });
    conferirFimDaGrade();
    rodaFimGrade();
  }

  function fecharPerfil() {
    fecharPlayer();
    fecharFolha();
    $('perfil').hidden = true;
    document.body.classList.remove('travado');
    perfilPedido = '';
    perfilAtual = '';
    try { nat && nat.pararPerfil(); } catch (e) {}
  }

  // Folha que sobe de baixo com o vídeo escolhido e os botões Vídeo HD / Áudio MP3.
  // ---------- Vídeo escolhido no perfil: janela na hora, dados preparados por trás ----------

  const preparados = new Map(); // id → Promise<{ info, link }>
  let escolhido = null;         // { v, promessa } do vídeo aberto na janela

  function preparar(v) {
    let p = preparados.get(v.id);
    if (!p) {
      p = lerVideo(v.url);
      preparados.set(v.id, p);
      p.catch(() => preparados.delete(v.id)); // se falhar, tenta de novo da próxima vez
    }
    return p;
  }

  // Prepara os vídeos da grade por trás (3 de cada vez), enquanto o perfil está aberto.
  let filaPreparo = 0;
  async function prepararGrade() {
    const minha = ++filaPreparo;
    const fila = perfilLista.slice(0, 15).filter((v) => v.tipo !== 'photo');
    const trabalhador = async () => {
      while (fila.length) {
        if (minha !== filaPreparo || $('perfil').hidden) return;
        try { await preparar(fila.shift()); } catch (e) {}
      }
    };
    await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  }

  function abrirFolha(v) {
    $('folhaCorpo').append($('estado'), $('resultado'));
    $('folha').hidden = false;
    if (ocupado) return; // um download ainda está em andamento: mostra ele
    estado('');
    $('pronto').hidden = true;
    info = null;
    escolhido = { v, promessa: preparar(v) };
    // Mostra na hora com o que a grade já sabe.
    $('resultado').hidden = false;
    $('capa').src = v.capa || 'icon.svg';
    $('autor').textContent = '@' + perfilAtual;
    mostrarRede('tiktok');
    $('desc').textContent = v.desc || '';
    const q = v.qualidade ? v.qualidade.replace(/^(\d+)p$/, (m, n) => (+n >= 1080 ? n + 'p Full HD' : +n >= 720 ? n + 'p HD' : m)) : 'HD';
    $('detalhes').textContent = q + (v.views ? ' · ▶ ' + v.views : '');
    const fhd = /^(\d+)p$/.test(v.qualidade || '') && +v.qualidade.slice(0, -1) >= 1080;
    $('selo1').textContent = fhd ? 'FHD' : 'HD';
    $('rotVideo').textContent = fhd ? 'Full HD' : 'HD';
    $('qualVideo').textContent = v.qualidade || 'sem marca';
    $('baixarVideo').hidden = v.tipo === 'photo';
    $('baixarVideoHD').hidden = true;
    $('baixarFotos').hidden = true;
    travar(false);
    const meu = escolhido;
    meu.promessa.then((r) => {
      if (escolhido !== meu || ocupado) return;
      info = r.info;
      linkAtual = r.link;
      mostrarVideo();
    }).catch(() => {});
  }

  // Chamado pelos botões quando o vídeo ainda está sendo preparado.
  async function esperarEscolhido() {
    const meu = escolhido;
    if (!meu) return false;
    mostrarProgresso('Preparando o vídeo…', null);
    try {
      const r = await new Promise((ok, falha) => {
        cancelarAtual = () => falha(Object.assign(new Error('cancelado'), { code: 'CANCELADO' }));
        meu.promessa.then(ok, falha);
      }).finally(() => { cancelarAtual = null; });
      if (escolhido !== meu) return false;
      info = r.info;
      linkAtual = r.link;
      return true;
    } catch (e) {
      if (eCancelado(e)) { estado('Cancelado.'); return false; }
      preparados.delete(meu.v.id);
      meu.promessa = preparar(meu.v); // na próxima vez que apertar, tenta de novo
      estado((e && e.message) || 'Não consegui abrir o vídeo. Tente de novo.', 'erro');
      return false;
    }
  }

  function fecharFolha() {
    if ($('folha').hidden) return;
    if (!ocupado) escolhido = null;
    $('folha').hidden = true;
    $('lugarEstado').after($('estado'));
    $('lugarResultado').after($('resultado'));
  }

  // ---------- Player do perfil: assiste em tela cheia, desliza para o próximo, baixa pelos botões do lado ----------

  let plAberto = false;
  let plIndice = -1;
  let plObs = null;
  let plBaixando = '';             // botão que está baixando agora (anel de progresso)
  let plTimerAviso = 0;
  const plSlides = new Map();      // id → <div> do vídeo na lista
  const plFontes = new Map();      // id → Promise<caminho do arquivo para assistir>

  // Arquivo para assistir: o TikTok só entrega o vídeo para o celular (não toca direto na tela), então baixa
  // para a pasta temporária a versão mais leve (a de baixar é outra, na qualidade escolhida).
  function plFonte(v) {
    let p = plFontes.get(v.id);
    if (!p) {
      p = preparar(v).then((r) => {
        const hd = T.enderecosHD(r.info);
        const urls = hd.length ? hd : T.enderecosVideo(r.info);
        if (!urls.length) throw new Error('sem vídeo');
        return nat.baixar({ urls, nome: 'ver_' + v.id + '.mp4', id: 'ver' + v.id });
      }).then((x) => x.caminho);
      plFontes.set(v.id, p);
      p.catch(() => plFontes.delete(v.id));
    }
    return p;
  }

  function plNovoSlide(v) {
    const d = document.createElement('div');
    d.className = 'pl-slide';
    d.dataset.id = v.id;
    if (v.capa) {
      const img = document.createElement('img');
      img.className = 'pl-slide__capa';
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.onerror = () => img.remove();
      img.src = v.capa;
      d.append(img);
    }
    d.addEventListener('click', () => {
      const vid = d.querySelector('video');
      if (!vid) return;
      if (vid.paused) vid.play().catch(() => {}); else vid.pause();
    });
    plSlides.set(v.id, d);
    $('plFeed').append(d);
    if (plObs) plObs.observe(d);
    plConta();
    return d;
  }

  function abrirPlayer(v) {
    fecharFolha();
    const feed = $('plFeed');
    feed.textContent = '';
    plSlides.clear();
    $('player').hidden = false;
    plAberto = true;
    plIndice = -1;
    plAviso('');
    if (plObs) plObs.disconnect();
    plObs = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) {
        const i = perfilLista.findIndex((x) => x.id === e.target.dataset.id);
        if (i >= 0 && i !== plIndice) plAtivar(i);
      }
    }, { root: feed, threshold: 0.6 });
    perfilLista.forEach(plNovoSlide);
    const i = Math.max(0, perfilLista.indexOf(v));
    feed.scrollTop = i * feed.clientHeight;
    plAtivar(i);
  }

  function fecharPlayer() {
    if (!plAberto) return;
    plAberto = false;
    if (plObs) { plObs.disconnect(); plObs = null; }
    $('plFeed').querySelectorAll('video').forEach((x) => { x.pause(); x.removeAttribute('src'); x.load(); x.remove(); });
    $('player').hidden = true;
    if (!ocupado) escolhido = null;
  }

  function plConta() {
    $('plConta').textContent = plIndice >= 0 ? (plIndice + 1) + ' de ' + perfilLista.length : '';
  }

  function plAtivar(i) {
    plIndice = i;
    const v = perfilLista[i];
    if (!v) return;
    plConta();
    $('plAutor').textContent = '@' + perfilAtual;
    $('plDesc').textContent = v.desc || '';
    const d = lerCriadores()[perfilAtual] || {};
    fotoCriador($('plFoto'), perfilAtual, d.avatar);
    $('plTempo').style.width = '0';
    // Só o vídeo da tela fica carregado (economiza memória); os outros voltam para a capa.
    plSlides.forEach((s, id) => {
      if (id === v.id) return;
      const x = s.querySelector('video');
      if (x) { x.pause(); x.removeAttribute('src'); x.load(); x.remove(); }
      const c = s.querySelector('.pl-slide__carregando');
      if (c) c.remove();
    });
    // Escolhe este vídeo para os botões de baixar (se nada estiver baixando).
    if (!ocupado) {
      info = null;
      escolhido = { v, promessa: preparar(v) };
      const meu = escolhido;
      meu.promessa.then((r) => {
        if (escolhido !== meu || ocupado) return;
        info = r.info;
        linkAtual = r.link;
        plBotoes();
      }).catch(() => {});
    }
    plBotoes();
    if (v.tipo === 'photo') return;
    const s = plSlides.get(v.id);
    if (!s || s.querySelector('video')) { const x = s && s.querySelector('video'); if (x) x.play().catch(() => {}); return; }
    const gira = document.createElement('span');
    gira.className = 'pl-slide__carregando';
    s.append(gira);
    plFonte(v).then((caminho) => {
      gira.remove();
      if (!plAberto || perfilLista[plIndice] !== v || s.querySelector('video')) return;
      const x = document.createElement('video');
      x.playsInline = true;
      x.loop = true;
      x.preload = 'auto';
      // O Android mostra um quadro cinza com um "play" antes do primeiro quadro: imagem vazia no lugar dele,
      // e o vídeo só aparece (por cima da capa) quando começa a tocar de verdade.
      x.poster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
      x.className = 'pl-video';
      x.addEventListener('playing', () => x.classList.add('pl-video--pronto'), { once: true });
      x.src = Cap.convertFileSrc(caminho);
      x.addEventListener('timeupdate', () => { if (x.duration) $('plTempo').style.width = (x.currentTime / x.duration * 100) + '%'; });
      const pausa = document.createElement('span');
      pausa.className = 'pl-slide__pausa';
      pausa.hidden = true;
      pausa.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="#fff"/></svg>';
      x.addEventListener('pause', () => { pausa.hidden = false; });
      x.addEventListener('play', () => { pausa.hidden = true; });
      s.append(x, pausa);
      x.play().catch(() => {});
      const prox = perfilLista[plIndice + 1];
      if (prox && prox.tipo !== 'photo') plFonte(prox).catch(() => {}); // já deixa o próximo pronto
    }).catch(() => {
      gira.remove();
      if (perfilLista[plIndice] === v) plAviso('Não consegui carregar este vídeo agora. Deslize para o próximo ou tente de novo.', 'erro');
    });
  }

  // Botões do lado conforme o vídeo da tela: selo FHD/HD/SD como no cartão de baixar.
  function plBotoes() {
    const v = perfilLista[plIndice];
    if (!v) return;
    const meuInfo = info && escolhido && escolhido.v === v ? info : null;
    const foto = v.tipo === 'photo' || (meuInfo && !meuInfo.versoes.length);
    $('plVideo').hidden = foto;
    $('plFotos').hidden = !foto;
    $('plHD').hidden = foto || !meuInfo || !T.enderecosHD(meuInfo).length;
    $('plAudio').hidden = !!meuInfo && !meuInfo.versoes.length && !meuInfo.musica;
    let selo = 'HD', rot = 'HD';
    if (meuInfo) {
      let lado = T.melhorLado(meuInfo);
      if (lado < 144) lado = 0;
      if (meuInfo.fonte === 'tikwm') { selo = 'FHD'; rot = 'Original'; }
      else if (lado >= 1080) { selo = 'FHD'; rot = 'Full HD'; }
      else if (lado >= 720) { selo = 'HD'; rot = 'HD'; }
      else if (lado) { selo = 'SD'; rot = 'Vídeo'; }
    } else if (/^(\d+)p$/.test(v.qualidade || '')) {
      const n = +v.qualidade.slice(0, -1);
      selo = n >= 1080 ? 'FHD' : n >= 720 ? 'HD' : 'SD';
      rot = n >= 1080 ? 'Full HD' : n >= 720 ? 'HD' : 'Vídeo';
    }
    $('plSelo').textContent = selo;
    $('plRotVideo').textContent = rot;
    plTravar(ocupado);
  }

  function plTravar(sim) {
    ['plVideo', 'plHD', 'plFotos', 'plAudio'].forEach((k) => {
      const b = $(k);
      b.disabled = sim ? k !== plBaixando : (k === 'plFotos' && !info);
      b.classList.toggle('baixando', sim && k === plBaixando);
    });
    if (!sim) {
      plBaixando = '';
      $('plCancelar').hidden = true;
      if (escolhido && perfilLista[plIndice] && escolhido.v !== perfilLista[plIndice]) plAtivar(plIndice); // deslizou durante o download
    }
  }

  function plAviso(txt, tipo) {
    clearTimeout(plTimerAviso);
    const a = $('plAviso');
    if (!txt) { a.hidden = true; return; }
    a.hidden = false;
    a.className = 'player__aviso' + (tipo ? ' ' + tipo : '');
    $('plAvisoTexto').textContent = txt;
    $('plAbrir').hidden = true;
    $('plCancelar').hidden = true;
    if (tipo === 'erro') plTimerAviso = setTimeout(() => { a.hidden = true; }, 6000);
  }

  function plProgresso(txt, pct) {
    plAviso(txt + (pct != null ? ' · ' + Math.round(pct) + '%' : ''));
    $('plCancelar').hidden = false;
    const b = plBaixando && $(plBaixando);
    if (b) b.querySelector('i').style.setProperty('--p', (pct == null ? 25 : Math.max(3, Math.min(100, pct))) + '%');
  }

  function plSalvo(txt) {
    plAviso(txt);
    $('plAbrir').hidden = false;
    plTimerAviso = setTimeout(() => { $('plAviso').hidden = true; }, 7000);
  }

  function plBaixar(botao, acao) {
    if (ocupado) return;
    plBaixando = botao;
    acao();
  }

  // ---------- Abrir o TikTok ----------

  // Abre o app do TikTok (para escolher o vídeo e copiar o link); sem o app, abre o site.
  async function abrirTikTok() {
    try {
      if (nat) { await nat.abrirTikTok(); return; }
    } catch (e) {}
    window.open('https://www.tiktok.com/', '_blank');
  }

  async function abrirInstagram() {
    try {
      if (nat) { await nat.abrirInstagram(); return; }
    } catch (e) {}
    window.open('https://www.instagram.com/', '_blank');
  }

  // ---------- Menu ☰ ----------

  // O menu desliza para dentro e para fora (as classes ligam a transição do CSS).
  let menuSaida = null;
  function abrirMenu() {
    const m = $('menu');
    clearTimeout(menuSaida);
    m.classList.remove('menu--saindo');
    m.hidden = false;
    document.body.classList.add('travado');
    void m.offsetWidth; // começa da posição fechada antes de deslizar
    m.classList.add('menu--aberto');
  }
  function fecharMenu() {
    const m = $('menu');
    if (m.hidden || !m.classList.contains('menu--aberto')) return;
    m.classList.add('menu--saindo');
    m.classList.remove('menu--aberto');
    clearTimeout(menuSaida);
    menuSaida = setTimeout(() => {
      m.hidden = true;
      m.classList.remove('menu--saindo');
      if ($('perfil').hidden && $('tutorial').hidden) document.body.classList.remove('travado');
    }, 280);
  }

  // Tutorial "Como baixar" (abas TikTok / Instagram).
  function abrirTutorial() { $('tutorial').hidden = false; $('tutorial').scrollTop = 0; document.body.classList.add('travado'); }
  function fecharTutorial() { $('tutorial').hidden = true; if ($('perfil').hidden) document.body.classList.remove('travado'); }
  function abaTutorial(rede) {
    $('tutoTT').classList.toggle('on', rede === 'tt');
    $('tutoIG').classList.toggle('on', rede === 'ig');
    $('tutoRapido').classList.toggle('on', rede === 'rapido');
    $('tutoPassosTT').hidden = rede !== 'tt';
    $('tutoPassosIG').hidden = rede !== 'ig';
    $('tutoPassosRapido').hidden = rede !== 'rapido';
    if (rede === 'rapido') mostrarBotaoRapido();
    $('tutorial').scrollTop = 0;
  }

  // Botão do tutorial "⚡ Rápido": liga a chave do menu (ou mostra que já está ligada).
  function mostrarBotaoRapido() {
    const lig = $('chaveRapido').checked;
    $('tutoLigarRapido').disabled = lig;
    $('tutoLigarRapido').textContent = lig ? '✓ Download rápido ligado' : '⚡ Ligar o Download rápido';
    $('tutoLigarRapido').hidden = !nat || !nat.rapidoLigado;
  }

  // ---------- Conta do Instagram ----------

  let igLogado = false;
  function mostrarContaIG(logado) {
    igLogado = logado;
    $('igChip').hidden = false;
    $('igChip').textContent = logado ? 'Instagram conectado' : 'Entrar no Instagram';
    $('igChip').classList.toggle('fora', !logado);
  }

  // ---------- Colar / compartilhar ----------

  async function lerAreaTransferencia() {
    try {
      if (clip) { const r = await clip.read(); return (r && r.value) || ''; }
      if (navigator.clipboard && navigator.clipboard.readText) return await navigator.clipboard.readText();
    } catch (e) {}
    return '';
  }

  function porLink(texto) {
    $('link').value = texto;
    $('limpar').hidden = !texto;
  }

  // Ao voltar para o app com um link do TikTok copiado, cola e busca sozinho.
  async function colarAutomatico() {
    if (ocupado || !$('perfil').hidden) return;
    const t = await lerAreaTransferencia();
    const link = linkDe(t);
    if (!link || link === ultimoColado) return;
    marcarColado(link);
    if (linkDe($('link').value) === link && info) return;
    porLink(link);
    buscar(link);
  }

  async function iniciar() {
    $('soNoApp').hidden = NATIVO;
    desenharHistorico();
    desenharCriadores();
    travar(false);

    $('link').addEventListener('input', () => {
      $('limpar').hidden = !$('link').value;
      // Colou o link direto na caixa (teclado): já procura o vídeo.
      const l = linkDe($('link').value);
      if (l && l !== ultimoColado && /(tiktok|instagram)\.com\/\S{3,}/.test(l)) { marcarColado(l); buscar(l); }
    });
    $('link').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); buscar($('link').value); } });
    $('limpar').addEventListener('click', () => { porLink(''); $('link').focus(); });
    $('abrirTikTok').addEventListener('click', abrirTikTok);
    $('abrirMenu').addEventListener('click', abrirMenu);
    $('itemComoBaixar').addEventListener('click', () => { fecharMenu(); abrirTutorial(); if (!$('tutoPassosRapido').hidden) abaTutorial('tt'); });
    $('itemTutoRapido').addEventListener('click', () => { fecharMenu(); abrirTutorial(); abaTutorial('rapido'); });
    $('voltarTutorial').addEventListener('click', fecharTutorial);
    $('tutoTT').addEventListener('click', () => abaTutorial('tt'));
    $('tutoIG').addEventListener('click', () => abaTutorial('ig'));
    $('tutoRapido').addEventListener('click', () => abaTutorial('rapido'));
    $('tutoLigarRapido').addEventListener('click', () => {
      if ($('chaveRapido').checked) return;
      $('chaveRapido').checked = true;
      $('chaveRapido').dispatchEvent(new Event('change'));
      mostrarBotaoRapido();
    });
    $('tutoAbrirTT').addEventListener('click', abrirTikTok);
    $('tutoAbrirIG').addEventListener('click', abrirInstagram);
    $('fecharMenu').addEventListener('click', fecharMenu);
    $('menuFundo').addEventListener('click', fecharMenu);
    $('voltarPerfil').addEventListener('click', fecharPerfil);
    $('verificarTT').addEventListener('click', () => {
      if (!perfilAtual) return;
      try { nat.pararPerfil(); } catch (e) {}
      nat.verificarTikTok({ usuario: perfilAtual });
    });
    $('maisVideos').addEventListener('click', () => {
      if (perfilLista.length >= perfilMax) perfilMax += 60;
      carregarVideosPerfil();
    });
    $('fecharFolha').addEventListener('click', fecharFolha);
    $('folhaFundo').addEventListener('click', fecharFolha);
    $('navInicio').addEventListener('click', () => irPara('inicio'));
    $('navDownloads').addEventListener('click', () => irPara('downloads'));
    $('abaVideos').addEventListener('click', () => { abaAtual = 'video'; desenharHistorico(); });
    $('abaFotos').addEventListener('click', () => { abaAtual = 'foto'; desenharHistorico(); });
    $('abaAudios').addEventListener('click', () => { abaAtual = 'audio'; desenharHistorico(); });
    $('abrirInstagram').addEventListener('click', abrirInstagram);
    // Botão "Baixar": pega o link copiado (ou o que já está na caixa) e procura o vídeo.
    $('colar').addEventListener('click', async () => {
      const t = linkDe(await lerAreaTransferencia()) || linkDe($('link').value);
      if (!t) { estado('Nenhum link copiado. No TikTok, toque em Compartilhar → Copiar link.', 'erro'); return; }
      const link = t;
      marcarColado(link);
      porLink(link);
      buscar(link);
    });
    $('baixarVideo').addEventListener('click', () => baixarVideo('max'));
    $('baixarVideoHD').addEventListener('click', () => baixarVideo('hd'));
    $('baixarAudio').addEventListener('click', baixarAudio);
    $('baixarFotos').addEventListener('click', baixarFotos);
    $('plVoltar').addEventListener('click', fecharPlayer);
    $('plPerfil').addEventListener('click', fecharPlayer);
    $('plVideo').addEventListener('click', () => plBaixar('plVideo', () => baixarVideo('max')));
    $('plHD').addEventListener('click', () => plBaixar('plHD', () => baixarVideo('hd')));
    $('plAudio').addEventListener('click', () => plBaixar('plAudio', baixarAudio));
    $('plFotos').addEventListener('click', () => plBaixar('plFotos', baixarFotos));
    $('plCancelar').addEventListener('click', () => $('cancelar').click());
    $('plAbrir').addEventListener('click', () => { if (ultimoPronto) abrir(ultimoPronto.uri, ultimoPronto.mime); });
    $('cancelar').addEventListener('click', () => {
      if (cancelarAtual) cancelarAtual();
      if (nat && tarefaId) nat.cancelar({ id: tarefaId });
    });
    $('abrirPronto').addEventListener('click', () => ultimoPronto && abrir(ultimoPronto.uri, ultimoPronto.mime));
    // Barra flutuante do áudio: tocar no meio leva para a lista de áudios.
    $('miniPlay').addEventListener('click', alternarAudio);
    $('miniAnt').addEventListener('click', () => pularAudio(-1));
    $('miniProx').addEventListener('click', () => pularAudio(1));
    $('miniFechar').addEventListener('click', pararAudio);
    $('miniInfo').addEventListener('click', () => { abaAtual = 'audio'; irPara('downloads'); });
    $('limparHist').addEventListener('click', () => {
      if (!confirm('Limpar a lista? Os arquivos continuam na galeria.')) return;
      try { localStorage.removeItem(HIST); } catch (e) {}
      pararAudio();
      capaBD('limpar');
      desenharHistorico();
      desenharCriadores();
    });

    if (!nat) { $('chaveRapido').closest('label').hidden = true; return; }
    // Conta do Instagram (para Reels que só abrem com login).
    $('igChip').addEventListener('click', () => { if (igLogado) { if (confirm('Sair da conta do Instagram neste app?')) nat.sairInstagram(); } else nat.entrarInstagram(); });
    nat.addListener('instagram', (r) => mostrarContaIG(!!(r && r.logado)));
    // Fechou a tela da verificação do TikTok: busca os vídeos do perfil de novo.
    nat.addListener('verificacao', () => {
      if ($('perfil').hidden || !perfilAtual) return;
      $('verificarTT').hidden = true;
      $('avisoVerificar').hidden = true;
      carregarVideosPerfil();
    });
    if (nat.statusInstagram) nat.statusInstagram().then((r) => mostrarContaIG(!!(r && r.logado))).catch(() => {});
    // Número da versão no rodapé (para saber se o APK novo já foi instalado).
    if (appCap && appCap.getInfo) appCap.getInfo().then((i) => { $('versao').textContent = 'Salva Vídeo · versão ' + (i.build || i.version); $('menuVersao').textContent = 'Versão ' + (i.build || i.version); }).catch(() => {});
    try { nat.limparCache(); } catch (e) {}
    usarFonteDoCelular();
    puxarRapidos();
    // Download rápido (menu): ligado, o Compartilhar do TikTok baixa direto, sem abrir o app.
    if (nat.rapidoLigado) {
      nat.rapidoLigado().then((r) => { $('chaveRapido').checked = !!(r && r.ligado); }).catch(() => {});
      $('chaveRapido').addEventListener('change', (e) => {
        nat.ligarRapido({ ligado: e.target.checked }).catch(() => {});
        // Primeira vez que liga pelo menu: abre o tutorial de como usar.
        if (e.target.checked && $('tutorial').hidden && !localStorage.getItem('baixar.tutoRapidoVisto')) {
          try { localStorage.setItem('baixar.tutoRapidoVisto', '1'); } catch (err) {}
          fecharMenu(); abrirTutorial(); abaTutorial('rapido');
        }
      });
    } else {
      $('chaveRapido').closest('label').hidden = true;
    }
    // Link que veio pelo "Compartilhar" do TikTok.
    nat.addListener('link', (r) => { if (r && r.texto) { const l = linkDe(r.texto) || r.texto; marcarColado(l); porLink(l); buscar(l); } });
    let veio = null;
    try { veio = (await nat.linkCompartilhado()).texto; } catch (e) {}
    if (veio) {
      const l = linkDe(veio) || veio;
      porLink(l);
      // Mesmo link de antes (ex.: app reaberto): só mostra na caixa, sem procurar de novo.
      if (l !== ultimoColado) { marcarColado(l); buscar(l); }
    } else {
      colarAutomatico();
    }
    if (appCap) {
      appCap.addListener('resume', () => { setTimeout(colarAutomatico, 300); puxarRapidos(); });
      // Botão voltar do Android: fecha a folha, depois o perfil; na tela principal, sai do app.
      appCap.addListener('backButton', async () => {
        // Tela de login do Instagram aberta: o voltar fecha ela primeiro.
        try { const r = await nat.fecharLogin(); if (r && r.fechou) return; } catch (e) {}
        if (!$('menu').hidden) fecharMenu();
        else if (!$('tutorial').hidden) fecharTutorial();
        else if (plAberto) fecharPlayer();
        else if (!$('folha').hidden) fecharFolha();
        else if (!$('perfil').hidden) fecharPerfil();
        else if (document.body.classList.contains('em-downloads')) irPara('inicio');
        else appCap.exitApp();
      });
    }
  }

  iniciar();
})();
