/* Salva Vídeo: lê o link e a página do vídeo e devolve os endereços do arquivo SEM marca d'água.
   O TikTok guarda os dados do vídeo num JSON dentro da página (__UNIVERSAL_DATA_FOR_REHYDRATION__);
   a lista "bitrateInfo" traz as qualidades (540p, 720p, 1080p…) e o "playAddr" é o vídeo sem a marca.
   Se a página não vier (bloqueio, captcha), o app usa o serviço tikwm.com como reserva.
   Funciona no app (window.TikTok) e no Node (testes). */
(function (raiz) {
  'use strict';

  // Primeiro link do TikTok no texto (o TikTok compartilha "Veja este vídeo… https://vm.tiktok.com/XXXX/").
  function extrairLink(texto) {
    if (!texto) return null;
    const m = String(texto).match(/https?:\/\/(?:[\w-]+\.)*tiktok\.com\/[^\s"'<>]*/i);
    if (m) return m[0].replace(/[).,;!]+$/, '');
    // Colou sem o "https://".
    const s = String(texto).match(/(?:^|\s)((?:[\w-]+\.)*tiktok\.com\/[^\s"'<>]*)/i);
    return s ? 'https://' + s[1].replace(/[).,;!]+$/, '') : null;
  }

  // Número do vídeo no link completo (…/video/7312345678901234567 ou …/v/7312….html ou ?item_id=…).
  function idDoLink(url) {
    if (!url) return null;
    const m = String(url).match(/\/(?:video|photo|v)\/(\d{8,25})/) || String(url).match(/[?&](?:item_id|share_item_id|aweme_id)=(\d{8,25})/);
    return m ? m[1] : null;
  }

  function ehFoto(url) { return /\/photo\/\d/.test(String(url || '')); }

  function lerJsonDaPagina(html) {
    const m = String(html || '').match(/<script[^>]+id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  }

  function nomeCodec(c) {
    c = String(c || '').toLowerCase();
    if (c.includes('265') || c.includes('hev') || c.includes('bytevc1')) return 'h265';
    if (c.includes('264')) return 'h264';
    return c || '';
  }

  // Ordem das qualidades: a maior resolução primeiro; empatou, a de mais qualidade (bitrate).
  function ordenar(lista) {
    return lista.slice().sort((a, b) => (b.altura - a.altura) || (b.bitrate - a.bitrate));
  }

  // Dados do vídeo a partir do HTML da página do TikTok. Devolve null se a página não tiver o vídeo.
  function lerPagina(html) {
    const d = lerJsonDaPagina(html);
    const esc = d && d.__DEFAULT_SCOPE__;
    if (!esc) return null;
    const det = esc['webapp.video-detail'] || esc['webapp.reflow.video.detail'];
    const it = det && det.itemInfo && det.itemInfo.itemStruct;
    if (!it || !it.id) return null;
    return deItem(it);
  }

  function deItem(it) {
    const v = it.video || {};
    const versoes = [];
    for (const b of v.bitrateInfo || []) {
      const p = b.PlayAddr || {};
      const urls = (p.UrlList || []).filter(Boolean);
      if (!urls.length) continue;
      versoes.push({
        urls,
        altura: +p.Height || 0,
        largura: +p.Width || 0,
        bitrate: +b.Bitrate || 0,
        codec: nomeCodec(b.CodecType),
        tamanho: +p.DataSize || 0,
        nome: b.GearName || ''
      });
    }
    if (v.playAddr) {
      versoes.push({ urls: [v.playAddr], altura: +v.height || 0, largura: +v.width || 0, bitrate: 0, codec: '', tamanho: 0, nome: 'playAddr' });
    }
    const autor = it.author || {};
    const mus = it.music || {};
    const fotos = (it.imagePost && it.imagePost.images) || [];
    return {
      fonte: 'tiktok',
      id: String(it.id),
      autor: autor.uniqueId || '',
      nome: autor.nickname || '',
      avatar: autor.avatarThumb || autor.avatarMedium || autor.avatarLarger || '',
      desc: it.desc || '',
      capa: v.cover || v.originCover || v.dynamicCover || '',
      duracao: +v.duration || 0,
      // Volume medido pelo TikTok (o app dele aumenta o som com base nisto na hora de tocar).
      loudness: v.volumeInfo && Number.isFinite(+v.volumeInfo.Loudness) ? +v.volumeInfo.Loudness : null,
      foto: fotos.length > 0,
      // Fotos do post de fotos (carrossel), na resolução original.
      fotos: fotos.map((im) => ({
        urls: ((im.imageURL && im.imageURL.urlList) || []).filter(Boolean),
        largura: +im.imageWidth || 0,
        altura: +im.imageHeight || 0
      })).filter((f) => f.urls.length),
      // Post de fotos: o "vídeo" que o TikTok entrega é só a música (o celular diz "formato não compatível" se
      // salvar como .mp4). Sem versões de vídeo, o app monta o vídeo de verdade: fotos passando + música.
      versoes: fotos.length ? [] : ordenar(versoes),
      musica: mus.playUrl ? { url: mus.playUrl, titulo: mus.title || '', autor: mus.authorName || '' } : null
    };
  }

  // Resposta do tikwm.com (https://www.tikwm.com/api/?url=…&hd=1), usado quando a página não vem.
  function lerTikwm(json) {
    const r = typeof json === 'string' ? (() => { try { return JSON.parse(json); } catch (e) { return null; } })() : json;
    if (!r || r.code !== 0 || !r.data) return null;
    const d = r.data;
    const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : 'https://www.tikwm.com' + u);
    const versoes = [];
    if (d.hdplay) versoes.push({ urls: [abs(d.hdplay)], altura: 1, largura: 0, semMedida: true, bitrate: 2, codec: '', tamanho: +d.hd_size || 0, nome: 'hd' });
    if (d.play) versoes.push({ urls: [abs(d.play)], altura: 0, largura: 0, semMedida: true, bitrate: 1, codec: '', tamanho: +d.size || 0, nome: 'play' });
    const a = d.author || {};
    const mi = d.music_info || {};
    return {
      fonte: 'tikwm',
      id: String(d.id || ''),
      autor: a.unique_id || '',
      nome: a.nickname || '',
      avatar: abs(a.avatar),
      desc: d.title || '',
      capa: abs(d.origin_cover || d.cover),
      duracao: +d.duration || 0,
      foto: Array.isArray(d.images) && d.images.length > 0,
      fotos: (Array.isArray(d.images) ? d.images : []).filter(Boolean).map((u) => ({ urls: [abs(u)], largura: 0, altura: 0 })),
      versoes: Array.isArray(d.images) && d.images.length ? [] : ordenar(versoes), // post de fotos: "play" é só a música
      musica: d.music ? { url: abs(d.music), titulo: mi.title || '', autor: mi.author || '' } : null
    };
  }

  // Texto da qualidade para mostrar: "720p HD", "1080p Full HD", "540p".
  function qualidade(info) {
    const v = info && info.versoes && info.versoes[0];
    if (!v) return '';
    if (info.fonte === 'tikwm') return v.nome === 'hd' ? 'Alta qualidade' : 'HD';
    const lado = Math.min(v.altura || 0, v.largura || v.altura || 0) || v.altura;
    if (!lado) return '';
    if (lado >= 1080) return lado + 'p Full HD';
    if (lado >= 720) return lado + 'p HD';
    return lado + 'p';
  }

  // Todos os endereços para tentar, do melhor para o pior (se um falhar, o próximo).
  function enderecosVideo(info) {
    const vistos = new Set();
    const lista = [];
    for (const v of info.versoes) for (const u of v.urls) if (!vistos.has(u)) { vistos.add(u); lista.push(u); }
    return lista;
  }

  // Lado menor da versão (1080 num vídeo 1080x1920; serve para vídeo em pé ou deitado).
  // O tikwm não informa a resolução (altura 1/0 só servem para a ordem): lado desconhecido = 0.
  function lado(v) { if (v.semMedida) return 0; return Math.min(v.altura || 0, v.largura || v.altura || 0) || v.altura || 0; }

  // Melhor qualidade disponível (lado menor da melhor versão).
  function melhorLado(info) { return info.versoes.reduce((m, v) => Math.max(m, lado(v)), 0); }

  // Endereços só das versões até "maxLado" (ex.: 1079 = sem o Full HD), da melhor para a pior.
  function enderecosAte(info, maxLado) {
    const vistos = new Set();
    const lista = [];
    for (const v of info.versoes) if (lado(v) && lado(v) <= maxLado) for (const u of v.urls) if (!vistos.has(u)) { vistos.add(u); lista.push(u); }
    return lista;
  }

  // Endereços do botão HD (arquivo menor): no tikwm, o "play" normal; no TikTok, as versões até 720p.
  function enderecosHD(info) {
    if (info.fonte === 'tikwm') {
      const v = info.versoes.find((x) => x.nome === 'play');
      return v && info.versoes.length > 1 ? v.urls.slice() : [];
    }
    return melhorLado(info) >= 1080 ? enderecosAte(info, 1079) : [];
  }

  // Para o MP3: o som da melhor versão. As versões menores do TikTok vêm com o som em 33 kbps; as maiores
  // em 66 kbps (antes o app pegava a menor e o MP3 saía pior).
  function enderecosAudio(info) {
    return enderecosVideo(info);
  }

  // Nome de arquivo seguro: "tiktok_autor_7312….mp4".
  function nomeArquivo(info, ext) {
    const autor = String(info.autor || 'video').replace(/[^\w.-]+/g, '').slice(0, 30) || 'video';
    return (info.rede || 'tiktok') + '_' + autor + '_' + (info.id || Date.now()) + '.' + ext;
  }

  // Dados do perfil (página https://www.tiktok.com/@usuario): nome, foto e quantos vídeos tem.
  function lerPerfil(html) {
    const d = lerJsonDaPagina(html);
    const esc = d && d.__DEFAULT_SCOPE__;
    const ui = esc && esc['webapp.user-detail'] && esc['webapp.user-detail'].userInfo;
    const u = ui && ui.user;
    if (!u || !u.uniqueId) return null;
    const st = ui.stats || ui.statsV2 || {};
    return {
      autor: u.uniqueId,
      nome: u.nickname || '',
      avatar: u.avatarMedium || u.avatarThumb || u.avatarLarger || '',
      videos: +st.videoCount || 0,
      privado: !!u.privateAccount
    };
  }

  // Visualizações no jeito do TikTok: 624, 16,3 mil, 1,2 mi.
  function contagem(n) {
    n = +n || 0;
    const f = (v) => v.toFixed(v < 10 ? 1 : 0).replace('.', ',').replace(/,0$/, '');
    if (n >= 1e6) return f(n / 1e6) + ' mi';
    if (n >= 1e3) return f(n / 1e3) + ' mil';
    return String(n);
  }

  // Página de perfil incorporado (https://www.tiktok.com/embed/@usuario): é pública, vem pronta do servidor
  // e traz os vídeos mais recentes do perfil (uns 10), com capa e visualizações.
  function lerEmbedPerfil(html) {
    const m = String(html || '').match(/<script[^>]+id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return null;
    let d;
    try { d = JSON.parse(m[1]); } catch (e) { return null; }
    const dados = d && d.source && d.source.data;
    if (!dados) return null;
    const chave = Object.keys(dados).find((k) => /^\/embed\/@/.test(k) && dados[k] && dados[k].videoList);
    if (!chave) return null;
    const pg = dados[chave];
    const u = pg.userInfo || {};
    const autor = u.uniqueId || chave.replace(/^\/embed\/@/, '');
    return {
      perfil: { autor, nome: u.nickname || '', avatar: u.avatarThumbUrl || '' },
      videos: (pg.videoList || []).filter((v) => v && v.id).map((v) => ({
        id: String(v.id),
        url: 'https://www.tiktok.com/@' + (v.authorUniqueId || autor) + '/video/' + v.id,
        tipo: 'video',
        capa: v.coverUrl || v.originCoverUrl || '',
        views: v.playCount != null ? contagem(v.playCount) : '',
        desc: v.desc || '',
        qualidade: v.ratio || ''
      }))
    };
  }

  // Junta a lista de vídeos lida da página do perfil (sem repetir; guarda a capa quando ela aparece).
  function juntarVideosPerfil(lista, novos, usuario) {
    const porId = new Map(lista.map((v) => [v.id, v]));
    const dono = String(usuario || '').toLowerCase();
    for (const n of novos || []) {
      if (!n || !n.id) continue;
      if (dono && n.url && !String(n.url).toLowerCase().includes('/@' + dono + '/')) continue;
      const v = porId.get(n.id);
      if (n.views && /^\d+$/.test(String(n.views))) n.views = contagem(n.views); // número cru da lista do TikTok → "1,2 mi"
      if (v) { for (const k of ['capa', 'views', 'desc', 'qualidade']) if (n[k] && !v[k]) v[k] = n[k]; }
      else { const novo = { id: n.id, url: n.url, tipo: n.tipo || 'video', capa: n.capa || '', views: n.views || '', desc: n.desc || '', qualidade: n.qualidade || '' }; porId.set(n.id, novo); lista.push(novo); }
    }
    return lista;
  }

  // Página da lista de vídeos de um perfil no tikwm.com (/api/user/posts?unique_id=…&count=35&cursor=…).
  // Devolve { itens, cursor, mais } ou null. Usado junto com o navegador escondido, que o TikTok às vezes trava
  // (janela de "Entrar" ou verificação) depois dos primeiros vídeos.
  function lerTikwmPerfil(json, usuario) {
    const r = typeof json === 'string' ? (() => { try { return JSON.parse(json); } catch (e) { return null; } })() : json;
    if (!r || r.code !== 0 || !r.data) return null;
    const d = r.data;
    const abs = (u) => (!u ? '' : /^https?:/.test(u) ? u : 'https://www.tikwm.com' + u);
    const itens = (Array.isArray(d.videos) ? d.videos : []).map((v) => {
      const id = String(v.video_id || v.aweme_id || v.id || '');
      const foto = Array.isArray(v.images) && v.images.length > 0;
      const dono = (v.author && v.author.unique_id) || usuario;
      return id ? { id, url: 'https://www.tiktok.com/@' + dono + '/' + (foto ? 'photo' : 'video') + '/' + id, tipo: foto ? 'photo' : 'video',
        capa: abs(v.origin_cover || v.cover), views: v.play_count != null ? String(v.play_count) : '', desc: v.title || '' } : null;
    }).filter(Boolean);
    return { itens, cursor: d.cursor != null ? String(d.cursor) : '', mais: !!d.hasMore };
  }

  const API = { lerTikwmPerfil, lado, melhorLado, enderecosAte, enderecosHD, lerEmbedPerfil, contagem, lerPerfil, juntarVideosPerfil, extrairLink, idDoLink, ehFoto, lerPagina, lerTikwm, qualidade, enderecosVideo, enderecosAudio, nomeArquivo };
  if (typeof module === 'object' && module.exports) module.exports = API;
  raiz.TikTok = API;
})(typeof window !== 'undefined' ? window : globalThis);
