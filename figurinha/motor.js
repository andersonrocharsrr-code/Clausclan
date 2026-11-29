/* Figurinha com Som — motor: lê o vídeo/GIF/foto, desenha cada quadro (enquadramento, fundo, texto de meme),
   mistura o som (do vídeo, voz gravada ou áudio do celular) e grava um MP4 quadrado 512×512 com o WebCodecs
   do aparelho (via mediabunny). O WhatsApp transforma esse vídeo em figurinha com som no editor dele. */
import {
  Input, ALL_FORMATS, BlobSource, CanvasSink, AudioBufferSink,
  Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource,
  canEncodeVideo, canEncodeAudio
} from 'mediabunny';

export const S = 512;        // tamanho da figurinha (o WhatsApp usa 512×512)
export const FPS = 30;
export const MAX_DUR = 10;   // segundos
export const MIN_DUR = 0.5;

export const novoVisual = () => ({
  encaixe: 'cobrir',   // 'cobrir' (enche o quadrado) ou 'caber' (imagem inteira, sobra fundo)
  zoom: 1, x: 0, y: 0, // posição relativa ao quadrado
  fundo: '#ffffff',
  textoCima: '', textoBaixo: '',
  cor: '#ffffff', tam: 0.13
});

// ---------- Leitura do arquivo ----------

function tipoDoArquivo(file) {
  const t = (file.type || '').toLowerCase();
  const n = (file.name || '').toLowerCase();
  if (t.startsWith('video/') || /\.(mp4|mov|webm|mkv|3gp|m4v)$/.test(n)) return 'video';
  if (t === 'image/gif' || n.endsWith('.gif')) return 'gif';
  if (t === 'image/webp' || n.endsWith('.webp')) return 'webp';
  if (t.startsWith('image/') || /\.(jpe?g|png|heic|avif|bmp)$/.test(n)) return 'foto';
  return 'video';
}

async function bitmapReduzido(fonte, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h));
  return createImageBitmap(fonte, { resizeWidth: Math.max(1, Math.round(w * k)), resizeHeight: Math.max(1, Math.round(h * k)), resizeQuality: 'high' });
}

/** Quadros de um GIF/WebP animado (ImageDecoder). Devolve null se não for animado. */
async function lerAnimacao(file, tipo) {
  if (!('ImageDecoder' in window)) return null;
  const mime = tipo === 'gif' ? 'image/gif' : 'image/webp';
  const dec = new ImageDecoder({ data: await file.arrayBuffer(), type: mime });
  try {
    await dec.tracks.ready;
    const tr = dec.tracks.selectedTrack;
    await dec.completed;
    const n = Math.min(tr ? tr.frameCount : 1, 400);
    if (n <= 1) return null;
    const quadros = [];
    let t = 0;
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      let d = (image.duration || 0) / 1e6;
      if (!(d > 0.015)) d = 0.1; // GIFs com 0 ms: navegadores usam 100 ms
      const bmp = await bitmapReduzido(image, image.displayWidth, image.displayHeight, 640);
      image.close();
      quadros.push({ img: bmp, t, d });
      t += d;
      if (t > 30) break;
    }
    return { quadros, dur: t, w: quadros[0].img.width, h: quadros[0].img.height };
  } finally {
    dec.close();
  }
}

/**
 * Lê o arquivo escolhido.
 * Devolve { tipo: 'video'|'gif'|'foto', blob, nome, dur, w, h, temAudio, quadros?, img? }.
 */
export async function carregarMidia(file) {
  let tipo = tipoDoArquivo(file);
  const base = { blob: file, nome: file.name || 'arquivo' };
  if (tipo === 'gif' || tipo === 'webp') {
    const a = await lerAnimacao(file, tipo).catch(() => null);
    if (a) return { ...base, tipo: 'gif', temAudio: false, ...a };
    tipo = 'foto';
  }
  if (tipo === 'foto') {
    const b = await createImageBitmap(file);
    const img = await bitmapReduzido(b, b.width, b.height, 1024);
    b.close();
    return { ...base, tipo: 'foto', img, w: img.width, h: img.height, dur: MAX_DUR, temAudio: false };
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('Esse arquivo não tem imagem. Escolha um vídeo, GIF ou foto.');
    if (!(await vt.canDecode())) throw new Error('Este celular não consegue ler esse vídeo.');
    const dur = await input.computeDuration();
    const at = await input.getPrimaryAudioTrack();
    const temAudio = !!at && (await at.canDecode());
    return { ...base, tipo: 'video', dur, w: vt.displayWidth, h: vt.displayHeight, temAudio };
  } finally {
    input.dispose && input.dispose();
  }
}

/** Duração de um áudio (ou do som de um vídeo) escolhido para a figurinha. */
export async function duracaoAudio(blob) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const at = await input.getPrimaryAudioTrack();
    if (at && (await at.canDecode())) return await input.computeDuration();
  } catch (e) { /* tenta pelo navegador */ } finally {
    input.dispose && input.dispose();
  }
  const b = await decodificarTudo(blob);
  return b ? b.duration : 0;
}

async function decodificarTudo(blob) {
  try {
    const ctx = new OfflineAudioContext(2, 48000, 48000);
    return await ctx.decodeAudioData(await blob.arrayBuffer());
  } catch (e) {
    return null;
  }
}

/** Quadro do GIF no tempo t (o GIF repete se a figurinha for mais longa). */
export function quadroGif(m, t) {
  const q = m.quadros;
  let tt = t % m.dur;
  if (tt < 0) tt += m.dur;
  let lo = 0, hi = q.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (q[mid].t <= tt) lo = mid; else hi = mid - 1;
  }
  return q[lo].img;
}

// ---------- Desenho ----------

/** Desenha um quadro da figurinha. fonte = { img, w, h } ou null. */
export function desenhar(ctx, tam, fonte, v) {
  ctx.save();
  ctx.fillStyle = v.fundo;
  ctx.fillRect(0, 0, tam, tam);
  if (fonte && fonte.w && fonte.h) {
    const base = v.encaixe === 'caber' ? Math.min(tam / fonte.w, tam / fonte.h) : Math.max(tam / fonte.w, tam / fonte.h);
    const k = base * v.zoom;
    const dw = fonte.w * k, dh = fonte.h * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fonte.img, (tam - dw) / 2 + v.x * tam, (tam - dh) / 2 + v.y * tam, dw, dh);
  }
  textoMeme(ctx, tam, v.textoCima, 'cima', v);
  textoMeme(ctx, tam, v.textoBaixo, 'baixo', v);
  ctx.restore();
}

function quebrarLinhas(ctx, texto, largura) {
  const linhas = [];
  for (const par of texto.split('\n')) {
    let atual = '';
    for (const p of par.split(/\s+/).filter(Boolean)) {
      const tenta = atual ? atual + ' ' + p : p;
      if (ctx.measureText(tenta).width <= largura || !atual) atual = tenta;
      else { linhas.push(atual); atual = p; }
    }
    if (atual) linhas.push(atual);
  }
  return linhas;
}

function textoMeme(ctx, tam, texto, onde, v) {
  texto = (texto || '').trim().toUpperCase();
  if (!texto) return;
  let px = Math.round(tam * v.tam);
  const larg = tam * 0.92;
  let linhas;
  // Diminui a letra até caber em no máximo 3 linhas.
  for (;;) {
    ctx.font = `900 ${px}px "Arial Black", Impact, "Roboto Condensed", system-ui, sans-serif`;
    linhas = quebrarLinhas(ctx, texto, larg);
    const larga = Math.max(...linhas.map((l) => ctx.measureText(l).width));
    if ((linhas.length <= 3 && larga <= larg) || px <= 14) break;
    px = Math.round(px * 0.9);
  }
  const alt = px * 1.08;
  const margem = tam * 0.04;
  let y = onde === 'cima' ? margem + px * 0.9 : tam - margem - (linhas.length - 1) * alt - px * 0.18;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const escuro = /^#(0|1|2|3)/i.test(v.cor);
  for (const l of linhas) {
    ctx.lineWidth = Math.max(3, px * 0.2);
    ctx.strokeStyle = escuro ? '#ffffff' : '#000000';
    ctx.strokeText(l, tam / 2, y);
    ctx.fillStyle = v.cor;
    ctx.fillText(l, tam / 2, y);
    y += alt;
  }
}

// ---------- Som ----------

/** Lê o som de um trecho de um arquivo (mediabunny). Devolve { buffer, inicio } ou null. */
async function lerTrecho(blob, ini, fim, ctxAudio) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  try {
    const at = await input.getPrimaryAudioTrack();
    if (!at || !(await at.canDecode())) return null;
    const sink = new AudioBufferSink(at);
    const partes = [];
    let taxa = 0, canais = 0, total = 0, inicio = null;
    for await (const { buffer, timestamp } of sink.buffers(ini, fim)) {
      if (inicio == null) inicio = timestamp;
      taxa = buffer.sampleRate; canais = Math.max(canais, buffer.numberOfChannels);
      partes.push({ buffer, timestamp });
      total = Math.max(total, Math.round((timestamp - inicio) * taxa) + buffer.length);
    }
    if (!partes.length) return null;
    const out = ctxAudio.createBuffer(Math.min(2, canais), total, taxa);
    for (const { buffer, timestamp } of partes) {
      const off = Math.round((timestamp - inicio) * taxa);
      for (let ch = 0; ch < out.numberOfChannels; ch++) {
        const src = buffer.getChannelData(Math.min(ch, buffer.numberOfChannels - 1));
        out.getChannelData(ch).set(src.subarray(0, Math.min(src.length, total - off)), off);
      }
    }
    return { buffer: out, inicio };
  } catch (e) {
    return null;
  } finally {
    input.dispose && input.dispose();
  }
}

/**
 * Mistura o som da figurinha num AudioBuffer (ou null se ficar sem som).
 * som: { modo: 'original'|'voz'|'arquivo'|'nenhum', blob, ini, vol }
 */
export async function mixarSom(m, corte, som) {
  if (!som || som.modo === 'nenhum') return null;
  const taxa = 48000;
  const dur = corte.dur;
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * taxa), taxa);
  let blob, ini;
  if (som.modo === 'original') {
    if (m.tipo !== 'video' || !m.temAudio) return null;
    blob = m.blob; ini = corte.ini;
  } else {
    if (!som.blob) return null;
    blob = som.blob; ini = som.ini || 0;
  }
  let a = await lerTrecho(blob, ini, ini + dur, ctx);
  if (!a) {
    // Gravação do microfone (WebM) e formatos que o mediabunny não lê: decodifica pelo navegador.
    const tudo = await decodificarTudo(blob);
    if (!tudo) return null;
    a = { buffer: tudo, inicio: 0 };
  }
  const vol = som.vol == null ? 1 : som.vol;
  const g = ctx.createGain();
  // Entra e sai suave (sem estalo no começo e no fim da repetição).
  g.gain.setValueAtTime(0, 0);
  g.gain.linearRampToValueAtTime(vol, Math.min(0.03, dur / 4));
  g.gain.setValueAtTime(vol, Math.max(0, dur - 0.05));
  g.gain.linearRampToValueAtTime(0, dur);
  g.connect(ctx.destination);
  const src = ctx.createBufferSource();
  src.buffer = a.buffer;
  src.connect(g);
  const atraso = Math.max(0, a.inicio - ini);
  src.start(atraso, Math.max(0, ini - a.inicio));
  return await ctx.startRendering();
}

// ---------- Gravar o MP4 ----------

export class Cancelado extends Error {
  constructor() { super('Cancelado'); this.cancelado = true; }
}

/**
 * Grava a figurinha como MP4 quadrado com som.
 * Devolve { mp4: Blob, thumb: Blob, codecAudio }.
 */
export async function exportar(m, corte, visual, som, op = {}) {
  const prog = op.aoProgresso || (() => {});
  const cancelado = op.cancelado || (() => false);
  const W = S, H = S;
  const bitrate = 3_000_000;
  if (!(await canEncodeVideo('avc', { width: W, height: H, bitrate }))) {
    throw new Error('Este celular não consegue gravar vídeo pelo app. Atualize o "Android System WebView" na Play Store.');
  }
  prog(0, 'Preparando o som…');
  const audio = await mixarSom(m, corte, som);
  if (cancelado()) throw new Cancelado();

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let input = null;
  try {
    const quadro = new OffscreenCanvas(W, H);
    const ctx = quadro.getContext('2d', { alpha: false });
    const videoSrc = new CanvasSource(quadro, { codec: 'avc', bitrate, keyFrameInterval: 1 });
    output.addVideoTrack(videoSrc, { frameRate: FPS });
    let audioSrc = null, codecAudio = null;
    if (audio) {
      codecAudio = (await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: 48000, bitrate: 128000 })) ? 'aac' : 'opus';
      audioSrc = new AudioBufferSource({ codec: codecAudio, bitrate: 128000 });
      output.addAudioTrack(audioSrc);
    }
    await output.start();
    if (audioSrc) { await audioSrc.add(audio); audioSrc.close(); }

    const nq = Math.max(1, Math.round(corte.dur * FPS));
    let leitor = null;
    if (m.tipo === 'video') {
      input = new Input({ source: new BlobSource(m.blob), formats: ALL_FORMATS });
      const vt = await input.getPrimaryVideoTrack();
      const k = Math.min(1, (S * 2) / Math.min(vt.displayWidth, vt.displayHeight));
      const sink = new CanvasSink(vt, {
        width: Math.max(2, Math.round(vt.displayWidth * k)), height: Math.max(2, Math.round(vt.displayHeight * k)),
        fit: 'fill', poolSize: 2
      });
      const tempos = [];
      for (let i = 0; i < nq; i++) tempos.push(Math.min(m.dur - 0.001, corte.ini + i / FPS));
      leitor = sink.canvasesAtTimestamps(tempos)[Symbol.asyncIterator]();
    }
    let ultimo = null;
    let thumb = null;
    const meio = Math.floor(nq / 2);
    for (let i = 0; i < nq; i++) {
      if (cancelado()) throw new Cancelado();
      const t = i / FPS;
      let fonte = null;
      if (leitor) {
        const r = await leitor.next();
        const wc = r.done ? null : r.value;
        if (wc) ultimo = { img: wc.canvas, w: wc.canvas.width, h: wc.canvas.height };
        fonte = ultimo;
      } else if (m.tipo === 'gif') {
        const img = quadroGif(m, t);
        fonte = { img, w: img.width, h: img.height };
      } else {
        fonte = { img: m.img, w: m.w, h: m.h };
      }
      desenhar(ctx, S, fonte, visual);
      if (i === meio) thumb = await miniatura(quadro);
      await videoSrc.add(t, 1 / FPS);
      if (i % 3 === 0) prog(0.05 + (i / nq) * 0.93, `Gravando ${Math.round((i / nq) * 100)}%`);
    }
    if (leitor && leitor.return) await leitor.return();
    videoSrc.close();
    prog(0.99, 'Finalizando…');
    await output.finalize();
    return { mp4: new Blob([target.buffer], { type: 'video/mp4' }), thumb, codecAudio };
  } catch (e) {
    try { if (output.state !== 'finalized') await output.cancel(); } catch (x) { /* nada */ }
    throw e;
  } finally {
    input && input.dispose && input.dispose();
  }
}

async function miniatura(quadro) {
  const c = new OffscreenCanvas(256, 256);
  c.getContext('2d').drawImage(quadro, 0, 0, 256, 256);
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
}

export function tempoTexto(s) {
  s = Math.max(0, s || 0);
  return s < 10 ? s.toFixed(1).replace('.', ',') + ' s' : Math.round(s) + ' s';
}

export function nomeArquivo() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `figurinha_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.mp4`;
}
