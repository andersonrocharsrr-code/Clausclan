/* Figurinha com Som — motor: lê o vídeo/GIF/foto, desenha cada quadro (enquadramento, forma, borda, texto de meme)
   e grava:
   - a figurinha animada (WebP 512×512, até 500 KB, formato do pacote de figurinhas do WhatsApp);
   - o vídeo com som (MP4 512×512; som do vídeo, voz gravada ou áudio do celular), que o editor de figurinhas
     do WhatsApp transforma em figurinha com som. */
import {
  Input, ALL_FORMATS, BlobSource, CanvasSink, AudioBufferSink,
  Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource,
  canEncodeVideo, canEncodeAudio
} from 'mediabunny';
import { dadosDoQuadro, montarWebpAnimado } from './webp.js';

export const S = 512;        // tamanho da figurinha (o WhatsApp usa 512×512)
export const FPS = 30;
export const MAX_DUR = 10;   // segundos
export const MIN_DUR = 0.5;

export const LIMITE_WEBP = 495 * 1024; // o WhatsApp aceita figurinha animada de até 500 KB

export const novoVisual = () => ({
  encaixe: 'cobrir',     // 'cobrir' (enche a forma) ou 'caber' (imagem inteira, sobra fundo)
  zoom: 1, x: 0, y: 0,   // posição relativa ao quadrado
  forma: 'redondo',      // 'quadrado' | 'redondo' | 'circulo'
  borda: true,           // contorno branco de figurinha
  fundo: 'transparente', // ou uma cor '#rrggbb'
  textoCima: '', textoBaixo: '',
  cor: '#ffffff', tam: 0.14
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

function caminhoForma(ctx, forma, x, y, l) {
  ctx.beginPath();
  if (forma === 'circulo') ctx.arc(x + l / 2, y + l / 2, l / 2, 0, Math.PI * 2);
  else if (forma === 'redondo') ctx.roundRect(x, y, l, l, l * 0.16);
  else ctx.rect(x, y, l, l);
}

/**
 * Desenha um quadro da figurinha. fonte = { img, w, h } ou null.
 * transparente: fora da forma fica transparente (figurinha); senão fica branco (vídeo).
 */
export function desenhar(ctx, tam, fonte, v, transparente = false) {
  ctx.save();
  ctx.clearRect(0, 0, tam, tam);
  if (!transparente) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, tam, tam); }
  const temForma = v.forma !== 'quadrado' || v.borda;
  const bordaPx = v.borda ? Math.round(tam * 0.028) : 0;
  const margem = temForma ? Math.round(tam * 0.035) : 0; // o WhatsApp recomenda uma margem em volta
  const x0 = margem + bordaPx / 2, l = tam - 2 * x0;
  ctx.save();
  if (temForma) { caminhoForma(ctx, v.forma, x0, x0, l); ctx.clip(); }
  if (v.fundo && v.fundo !== 'transparente') { ctx.fillStyle = v.fundo; ctx.fillRect(0, 0, tam, tam); }
  if (fonte && fonte.w && fonte.h) {
    const base = v.encaixe === 'caber' ? Math.min(l / fonte.w, l / fonte.h) : Math.max(l / fonte.w, l / fonte.h);
    const k = base * v.zoom;
    const dw = fonte.w * k, dh = fonte.h * k;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(fonte.img, (tam - dw) / 2 + v.x * tam, (tam - dh) / 2 + v.y * tam, dw, dh);
  }
  ctx.restore();
  if (v.borda) {
    caminhoForma(ctx, v.forma, x0, x0, l);
    ctx.lineWidth = bordaPx;
    ctx.strokeStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.35)';
    ctx.shadowBlur = tam * 0.012;
    ctx.stroke();
    ctx.shadowColor = 'transparent';
  }
  textoMeme(ctx, tam, v.textoCima, 'cima', v, x0);
  textoMeme(ctx, tam, v.textoBaixo, 'baixo', v, x0);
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

function textoMeme(ctx, tam, texto, onde, v, borda) {
  texto = (texto || '').trim().toUpperCase();
  if (!texto) return;
  let px = Math.round(tam * v.tam);
  const larg = tam - 2 * borda - tam * 0.08;
  let linhas;
  // Diminui a letra até caber em no máximo 3 linhas.
  for (;;) {
    ctx.font = `${px}px Anton, Impact, "Arial Black", sans-serif`;
    linhas = quebrarLinhas(ctx, texto, larg);
    const larga = Math.max(...linhas.map((l) => ctx.measureText(l).width));
    if ((linhas.length <= 3 && larga <= larg) || px <= 14) break;
    px = Math.round(px * 0.9);
  }
  const alt = px * 1.12;
  const margem = borda + tam * 0.035;
  let y = onde === 'cima' ? margem + px * 0.95 : tam - margem - (linhas.length - 1) * alt - px * 0.12;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  const escuro = /^#(0|1|2|3)/i.test(v.cor);
  for (const l of linhas) {
    ctx.lineWidth = Math.max(4, px * 0.22);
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

// ---------- Quadros (vídeo, GIF ou foto) ----------

/** Percorre os quadros da figurinha em `fps` quadros por segundo: { i, t, fonte }. */
async function* percorrerQuadros(m, corte, fps) {
  const nq = Math.max(1, Math.round(corte.dur * fps));
  if (m.tipo === 'video') {
    const input = new Input({ source: new BlobSource(m.blob), formats: ALL_FORMATS });
    let it = null;
    try {
      const vt = await input.getPrimaryVideoTrack();
      const k = Math.min(1, (S * 2) / Math.min(vt.displayWidth, vt.displayHeight));
      const sink = new CanvasSink(vt, {
        width: Math.max(2, Math.round(vt.displayWidth * k)), height: Math.max(2, Math.round(vt.displayHeight * k)),
        fit: 'fill', poolSize: 2
      });
      const tempos = [];
      for (let i = 0; i < nq; i++) tempos.push(Math.min(m.dur - 0.001, corte.ini + i / fps));
      it = sink.canvasesAtTimestamps(tempos)[Symbol.asyncIterator]();
      let ultimo = null;
      for (let i = 0; i < nq; i++) {
        const r = await it.next();
        const wc = r.done ? null : r.value;
        if (wc) ultimo = { img: wc.canvas, w: wc.canvas.width, h: wc.canvas.height };
        yield { i, n: nq, t: i / fps, fonte: ultimo };
      }
    } finally {
      if (it && it.return) await it.return();
      input.dispose && input.dispose();
    }
    return;
  }
  for (let i = 0; i < nq; i++) {
    const t = i / fps;
    const img = m.tipo === 'gif' ? quadroGif(m, t) : m.img;
    yield { i, n: nq, t, fonte: { img, w: img.width, h: img.height } };
  }
}

export class Cancelado extends Error {
  constructor() { super('Cancelado'); this.cancelado = true; }
}

// ---------- Figurinha animada (WebP) ----------

// Tentativas de quadros por segundo × qualidade, da melhor para a mais leve, até caber em 500 KB.
// Prefere manter o movimento (quadros por segundo) e baixar a qualidade antes.
const TENTATIVAS = [[15, 0.8], [12, 0.62], [12, 0.48], [10, 0.4], [10, 0.3], [10, 0.2], [8, 0.16], [8, 0.08], [6, 0.06], [5, 0.04], [4, 0.02]];

/**
 * Cria a figurinha animada (WebP 512×512 com fundo transparente, até 500 KB).
 * Devolve { webp: Blob, tray: Blob (PNG 96×96), capa: Blob (PNG 512×512 do meio) }.
 */
export async function criarFigurinha(m, corte, visual, op = {}) {
  const prog = op.aoProgresso || (() => {});
  const cancelado = op.cancelado || (() => false);
  const tela = new OffscreenCanvas(S, S);
  const ctx = tela.getContext('2d', { alpha: true });
  const estatica = m.tipo === 'foto';
  let tray = null, capa = null, melhor = null;
  for (let k = 0; k < TENTATIVAS.length; k++) {
    const [fpsMax, q] = TENTATIVAS[k];
    // Foto parada: 2 quadros (o WhatsApp só aceita figurinha animada no pacote animado).
    const fps = estatica ? 2 / corte.dur : Math.min(fpsMax, Math.floor(120 / corte.dur) || 1);
    const quadros = [];
    let anterior = null, tam = 0;
    for await (const { i, n, fonte } of percorrerQuadros(m, corte, fps)) {
      if (cancelado()) throw new Cancelado();
      desenhar(ctx, S, fonte, visual, true);
      if (!capa && i === Math.floor(n / 2)) {
        capa = await tela.convertToBlob({ type: 'image/png' });
        const t = new OffscreenCanvas(96, 96);
        t.getContext('2d').drawImage(tela, 0, 0, 96, 96);
        tray = await t.convertToBlob({ type: 'image/png' });
      }
      const blob = await tela.convertToBlob({ type: 'image/webp', quality: q });
      if (blob.type !== 'image/webp') throw new Error('Este aparelho não consegue criar figurinha (WebP). Atualize o "Android System WebView".');
      const dados = await dadosDoQuadro(blob);
      const ms = Math.round(((i + 1) * 1000) / fps) - Math.round((i * 1000) / fps);
      // Quadro igual ao anterior (GIF parado, foto): só aumenta o tempo do anterior.
      if (anterior && !estatica && iguais(anterior.dados, dados)) anterior.ms += ms;
      else { anterior = { dados, ms }; quadros.push(anterior); tam += dados.length + 32; }
      if (i % 2 === 0) prog(Math.min(0.97, (k + (i + 1) / n) / (k + 1.6)), 'Criando a figurinha…');
      if (tam > LIMITE_WEBP * 1.02) break; // já passou do limite: tenta mais leve
    }
    if (quadros.length === 1) quadros.push({ dados: quadros[0].dados, ms: (quadros[0].ms = Math.max(8, quadros[0].ms / 2)) });
    const webp = montarWebpAnimado(quadros, S, S);
    melhor = webp;
    if (webp.size <= LIMITE_WEBP) return { webp, tray, capa, qualidade: q, fps };
    // Muito acima do limite: pula tentativas.
    if (webp.size > LIMITE_WEBP * 2.2 && k + 2 < TENTATIVAS.length) k++;
  }
  if (melhor && melhor.size <= 500 * 1024) return { webp: melhor, tray, capa };
  throw new Error('A figurinha ficou pesada demais. Diminua a duração e tente de novo.');
}

function iguais(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 7) if (a[i] !== b[i]) return false;
  return true;
}

// ---------- Vídeo com som (MP4) ----------

/**
 * Grava o vídeo da figurinha com som (MP4 512×512), para o editor de figurinhas do WhatsApp pôr o som.
 * Devolve { mp4: Blob, codecAudio }.
 */
export async function criarVideo(m, corte, visual, som, op = {}) {
  const prog = op.aoProgresso || (() => {});
  const cancelado = op.cancelado || (() => false);
  const bitrate = 3_000_000;
  if (!(await canEncodeVideo('avc', { width: S, height: S, bitrate }))) {
    throw new Error('Este celular não consegue gravar vídeo pelo app. Atualize o "Android System WebView" na Play Store.');
  }
  prog(0, 'Preparando o som…');
  const audio = await mixarSom(m, corte, som);
  if (cancelado()) throw new Cancelado();

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  try {
    const quadro = new OffscreenCanvas(S, S);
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
    for await (const { i, n, t, fonte } of percorrerQuadros(m, corte, FPS)) {
      if (cancelado()) throw new Cancelado();
      desenhar(ctx, S, fonte, visual, false);
      await videoSrc.add(t, 1 / FPS);
      if (i % 3 === 0) prog(0.05 + (i / n) * 0.93, `Gravando o vídeo com som ${Math.round((i / n) * 100)}%`);
    }
    videoSrc.close();
    prog(0.99, 'Finalizando…');
    await output.finalize();
    return { mp4: new Blob([target.buffer], { type: 'video/mp4' }), codecAudio };
  } catch (e) {
    try { if (output.state !== 'finalized') await output.cancel(); } catch (x) { /* nada */ }
    throw e;
  }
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
