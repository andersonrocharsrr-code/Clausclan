/* Salva Vídeo — Instagram: lê o link (Reels, post, IGTV) e a página pública do post e devolve o
   endereço do vídeo, no mesmo formato do tiktok.js (para o app baixar e fazer o MP3 do mesmo jeito).
   Sem login: só posts de perfis públicos. Primeiro tenta a página de "incorporar" do post
   (/p/CODIGO/embed/captioned/), que é pública; depois a própria página do post.
   Funciona no app (window.Instagram) e no Node (testes). */
(function (raiz) {
  'use strict';

  // Primeiro link do Instagram no texto (o Instagram compartilha "https://www.instagram.com/reel/XXXX/?igsh=…").
  function extrairLink(texto) {
    if (!texto) return null;
    const m = String(texto).match(/https?:\/\/(?:[\w-]+\.)*(?:instagram\.com|instagr\.am)\/[^\s"'<>]*/i);
    if (m) return m[0].replace(/[).,;!]+$/, '');
    const s = String(texto).match(/(?:^|\s)((?:www\.)?instagram\.com\/[^\s"'<>]*)/i);
    return s ? 'https://' + s[1].replace(/[).,;!]+$/, '') : null;
  }

  const ehLink = (url) => /(?:^|\/\/|\.)(?:instagram\.com|instagr\.am)\//i.test(String(url || ''));

  // Código do post: instagram.com/reel/ABC123/, /reels/ABC123/, /p/ABC123/, /tv/ABC123/.
  function codigo(url) {
    const m = String(url || '').match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]{5,})/);
    return m ? m[1] : null;
  }

  // Tira os escapes de JSON (às vezes duplos: o JSON vem dentro de um texto JSON).
  function limpar(s) {
    return String(s || '')
      .replace(/\\+u0026/g, '&')
      .replace(/\\+u003[dD]/g, '=')
      .replace(/\\+\//g, '/')
      .replace(/\\+"/g, '"')
      .replace(/&amp;/g, '&');
  }

  // Valor de uma chave JSON no meio do HTML, com ou sem escapes: "chave":"valor" ou \"chave\":\"valor\".
  function campo(html, chave) {
    const re = new RegExp('\\\\*"' + chave + '\\\\*"\\s*:\\s*\\\\*"((?:[^"\\\\]|\\\\(?!"))*)\\\\*"');
    const m = String(html).match(re);
    return m ? limpar(m[1]) : '';
  }

  // Lê a página do post (ou a de incorporar). Devolve null se não achar nada do post.
  function lerPagina(html, cod) {
    const s = String(html || '');
    let video = campo(s, 'video_url');
    if (!video) {
      // Formato novo: "video_versions":[{"type":101,"url":"https://…mp4…",…}]
      const m = s.match(/\\*"video_versions\\*"\s*:\s*\[\s*\{[\s\S]{0,400}?\\*"url\\*"\s*:\s*\\*"((?:[^"\\]|\\(?!"))*)\\*"/);
      if (m) video = limpar(m[1]);
    }
    if (!video) {
      const og = s.match(/<meta[^>]+property="og:video(?::secure_url)?"[^>]+content="([^"]+)"/i);
      if (og) video = limpar(og[1]);
    }
    let capa = campo(s, 'display_url') || campo(s, 'thumbnail_src');
    if (!capa) {
      const im = s.match(/class="EmbeddedMediaImage"[^>]*src="([^"]+)"/) || s.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
      if (im) capa = limpar(im[1]);
    }
    let autor = campo(s, 'username');
    if (!autor) {
      const u = s.match(/class="UsernameText"[^>]*>([^<]+)</);
      if (u) autor = u[1].trim();
    }
    if (!video && !capa) return null;
    // Post de foto: a foto em alta (maior tamanho do srcset da imagem do post).
    const srcset = (s.match(/class="EmbeddedMediaImage"[^>]*srcset="([^"]+)"/) || s.match(/srcset="([^"]+)"[^>]*class="EmbeddedMediaImage"/) || [])[1];
    const fotoGrande = video ? '' : (maiorDoSrcset(srcset) || capa);
    const altura = +((s.match(/\\*"dimensions\\*"\s*:\s*\{[^}]*?\\*"height\\*"\s*:\s*(\d+)/) || [])[1] || 0);
    const largura = +((s.match(/\\*"dimensions\\*"\s*:\s*\{[^}]*?\\*"width\\*"\s*:\s*(\d+)/) || [])[1] || 0);
    let desc = '';
    const leg = s.match(/class="Caption"[^>]*>([\s\S]*?)<div class="CaptionComments/);
    if (leg) desc = leg[1].replace(/<a[^>]*class="CaptionUsername"[^>]*>[\s\S]*?<\/a>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!desc) desc = campo(s, 'text').slice(0, 300);
    const dur = +((s.match(/\\*"video_duration\\*"\s*:\s*([\d.]+)/) || [])[1] || 0);
    return {
      fonte: 'instagram',
      rede: 'instagram',
      id: cod || '',
      autor: autor || '',
      nome: '',
      avatar: limpar(campo(s, 'profile_pic_url')),
      desc,
      capa,
      duracao: Math.round(dur),
      foto: !video,
      fotos: fotoGrande ? [{ urls: [fotoGrande], largura: 0, altura: 0 }] : [],
      versoes: video ? [{ urls: [video], altura, largura, bitrate: 0, codec: '', tamanho: 0, nome: 'instagram' }] : [],
      musica: null
    };
  }

  // Endereços para tentar, do mais provável ao menos provável.
  function paginas(cod) {
    return [
      'https://www.instagram.com/p/' + cod + '/embed/captioned/',
      'https://www.instagram.com/reel/' + cod + '/embed/captioned/',
      'https://www.instagram.com/p/' + cod + '/'
    ];
  }

  // Maior imagem de um srcset ("url 640w, url 1080w").
  function maiorDoSrcset(srcset) {
    let melhor = '', w = 0;
    String(srcset || '').split(',').forEach((p) => {
      const [u, tam] = p.trim().split(/\s+/);
      const n = parseInt(tam, 10) || 0;
      if (u && n >= w) { w = n; melhor = u; }
    });
    return melhor ? limpar(melhor) : '';
  }

  // Endereço de um pedaço (…?bytestart=0&byteend=999) → o arquivo inteiro.
  function tirarPedaco(u) {
    try { const x = new URL(u); x.searchParams.delete('bytestart'); x.searchParams.delete('byteend'); return x.toString(); } catch (e) { return u; }
  }

  // O que é cada endereço de vídeo que a página carregou. O Instagram põe no parâmetro "efg" (JSON em base64)
  // uma etiqueta como "dash_baseline_1_v1" (só imagem), "dash_ln_heaac_vbr3_audio" (só som) ou
  // "clips.c2.720.baseline" (vídeo inteiro). Endereços com "bytestart" são pedaços: sem ele, vem o arquivo todo.
  function etiqueta(u) {
    try {
      const efg = new URL(u).searchParams.get('efg');
      if (!efg) return '';
      const b64 = efg.replace(/-/g, '+').replace(/_/g, '/');
      const txt = (typeof atob === 'function' ? atob(b64 + '==='.slice((b64.length + 3) % 4)) : Buffer.from(b64, 'base64').toString('utf8'));
      const j = JSON.parse(txt);
      return String(j.vencode_tag || '') + (j.bitrate ? '|' + j.bitrate : '');
    } catch (e) { return ''; }
  }

  function classificar(midias) {
    const vistos = new Set();
    const r = { inteiros: [], videos: [], audios: [] };
    for (const bruto of midias || []) {
      const u0 = limpar(bruto);
      if (!/^https:\/\//.test(u0)) continue;
      const pedaco = /bytestart|byteend/.test(u0);
      const u = pedaco ? tirarPedaco(u0) : u0;
      let chave = u;
      try { chave = new URL(u).pathname; } catch (e) {}
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      const tag = etiqueta(u).toLowerCase();
      const qual = { url: u, tag, bitrate: +((tag.split('|')[1]) || 0), linhas: +((tag.match(/(\d{3,4})p/) || [])[1] || 0) };
      if (/audio/.test(tag)) r.audios.push(qual);
      else if (pedaco || /dash/.test(tag)) r.videos.push(qual);
      else r.inteiros.push(qual);
    }
    // Melhor primeiro: H.264 antes de VP9 (o celular junta H.264 em MP4), depois mais qualidade.
    const nota = (q) => (/vp9|av1/.test(q.tag) ? 0 : 1e12) + q.bitrate + q.linhas * 1000;
    r.videos.sort((a, b) => nota(b) - nota(a));
    r.audios.sort((a, b) => b.bitrate - a.bitrate);
    return r;
  }

  // Página do próprio post aberta no navegador escondido (capturarVideo). "anterior" é o que a página de
  // incorporar já mostrou. Usa, nesta ordem: os dados do vídeo na página; o vídeo inteiro que a página
  // carregou; a imagem + o som em partes separadas (o app junta as duas num MP4); e, se for mesmo post de
  // fotos (nenhuma imagem de vídeo), as fotos grandes da página e o som que ela tocou.
  function deCaptura(html, midias, cod, imagens, anterior) {
    const s = String(html || '');
    const i = lerPagina(s, cod);
    if (i && !i.foto) return i;
    const m = classificar(midias);
    const og = (p) => { const x = s.match(new RegExp('<meta[^>]+property="og:' + p + '"[^>]+content="([^"]*)"', 'i')); return x ? limpar(x[1]) : ''; };
    const titulo = og('title');
    const base = Object.assign({ fonte: 'instagram', rede: 'instagram', id: cod || '', nome: '', avatar: '', duracao: 0, musica: null, fotos: [] }, anterior || {});
    base.autor = base.autor || (i && i.autor) || ((titulo.match(/\(@([\w.]+)\)/) || [])[1]) || campo(s, 'username') || '';
    base.desc = base.desc || (i && i.desc) || og('description').replace(/^[^:]*:\s*/, '').slice(0, 300);
    base.capa = base.capa || (i && i.capa) || og('image');
    const som = m.audios[0] ? m.audios[0].url : '';
    // Vídeo inteiro (imagem + som no mesmo arquivo).
    if (m.inteiros.length) {
      return Object.assign(base, {
        foto: false, fotos: [], musica: null,
        versoes: [{ urls: m.inteiros.map((q) => q.url), altura: 0, largura: 0, bitrate: 0, codec: '', tamanho: 0, nome: 'instagram-captura' }]
      });
    }
    // Imagem e som separados (Reels tocado em partes): o app junta os dois.
    if (m.videos.length) {
      return Object.assign(base, {
        foto: false, fotos: [],
        musica: som ? { url: som, titulo: '', autor: '', converter: true } : null,
        versoes: [{ urls: [m.videos[0].url], dash: true, audio: som, altura: m.videos[0].linhas, largura: 0, bitrate: 0, codec: '', tamanho: 0, nome: 'instagram-partes' }]
      });
    }
    // Post de fotos de verdade: fotos grandes da página + o som que ela tocou.
    const fotos = (base.fotos || []).slice();
    for (const u of (imagens || []).map(limpar)) if (u && !fotos.some((f) => f.urls[0] === u)) fotos.push({ urls: [u], largura: 0, altura: 0 });
    if ((anterior && anterior.foto) || fotos.length) {
      return Object.assign(base, { foto: true, fotos, versoes: [], musica: som ? { url: som, titulo: '', autor: '', converter: true } : null });
    }
    return i || anterior || null;
  }

  // O Instagram mandou para a tela de login (perfil privado ou bloqueio para quem não está logado).
  const pediuLogin = (url) => /\/accounts\/login|\/challenge\//.test(String(url || ''));

  // A página de incorporar diz isso quando o dono desativou a incorporação (ou o post saiu do ar).
  const incorporarBloqueado = (html) => /may be broken, or the post may have been removed|pode estar quebrado|pode ter sido removid/i.test(String(html || ''));

  const API = { extrairLink, ehLink, codigo, lerPagina, paginas, limpar, deCaptura, classificar, pediuLogin, incorporarBloqueado };
  if (typeof module === 'object' && module.exports) module.exports = API;
  raiz.Instagram = API;
})(typeof window !== 'undefined' ? window : globalThis);
