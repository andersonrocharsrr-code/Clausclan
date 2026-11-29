/* Figurinha com Som — telas: minhas figurinhas, editor (cortar, som, texto, ajustar) e "pronta". */
import {
  S, MAX_DUR, MIN_DUR, novoVisual, carregarMidia, duracaoAudio, quadroGif, desenhar, exportar,
  tempoTexto, nomeArquivo
} from './motor.js';
import { guardarFig, lerFig, apagarFig, listarFigs } from './armazem.js';

const $ = (id) => document.getElementById(id);
const Cap = window.Capacitor;
const NATIVO = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const plugin = (n) => (NATIVO ? (Cap.Plugins && Cap.Plugins[n]) || (Cap.registerPlugin && Cap.registerPlugin(n)) || null : null);
const galeria = plugin('Galeria');
const appCap = plugin('App');
const haptics = plugin('Haptics');
const vibrar = () => { try { haptics && haptics.impact({ style: 'LIGHT' }); } catch (e) { /* nada */ } };

// ---------- Estado do editor ----------

let midia = null;               // arquivo aberto (ver carregarMidia)
let visual = novoVisual();
let corte = { ini: 0, dur: 3 };
let som = { modo: 'original', blob: null, nome: '', ini: 0, durArq: 0, vol: 1 };
let editandoId = null;          // figurinha que está sendo editada de novo
let aba = 'cortar';
let mudou = false;

const tela = $('tela');
const ctx = tela.getContext('2d');
const video = document.createElement('video');
video.playsInline = true; video.preload = 'auto'; video.muted = true;
const audio = new Audio();
let urlVideo = null, urlAudio = null;

// ---------- Avisos ----------

let tAviso = 0;
function aviso(txt, ms = 2600) {
  const a = $('aviso');
  a.textContent = txt;
  a.hidden = false;
  clearTimeout(tAviso);
  tAviso = setTimeout(() => { a.hidden = true; }, ms);
}

// ---------- Início ----------

async function mostrarInicio() {
  pararPrevia();
  $('pgEditor').hidden = true;
  $('pgInicio').hidden = false;
  const figs = await listarFigs().catch(() => []);
  const g = $('grade');
  g.querySelectorAll('img').forEach((i) => URL.revokeObjectURL(i.src));
  g.innerHTML = '';
  $('vazio').hidden = figs.length > 0;
  for (const f of figs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fig';
    b.setAttribute('aria-label', 'Figurinha de ' + tempoTexto(f.dur));
    const img = document.createElement('img');
    img.alt = '';
    if (f.thumb) img.src = URL.createObjectURL(f.thumb);
    const selo = document.createElement('span');
    selo.className = 'selo';
    selo.textContent = (f.comSom ? '🔊 ' : '🔇 ') + tempoTexto(f.dur);
    b.append(img, selo);
    b.addEventListener('click', () => abrirFig(f.id));
    g.append(b);
  }
}

$('nova').addEventListener('click', () => { $('arqMidia').value = ''; $('arqMidia').click(); });
$('arqMidia').addEventListener('change', async () => {
  const f = $('arqMidia').files[0];
  if (!f) return;
  await abrirEditor(f, null);
});
$('ajuda').addEventListener('click', () => mostrarFolha(htmlAjuda(), () => ligarAcoesAjuda()));

// ---------- Editor ----------

async function abrirEditor(arquivo, fig) {
  mostrarCarregando('Abrindo…');
  try {
    const m = await carregarMidia(arquivo);
    limparMidia();
    midia = m;
    editandoId = fig ? fig.id : null;
    if (fig && fig.proj) {
      visual = { ...novoVisual(), ...fig.proj.visual };
      corte = { ...fig.proj.corte };
      som = { ...fig.proj.som, blob: fig.extra || null };
    } else {
      visual = novoVisual();
      // Vídeo: os primeiros 5 s; GIF: uma volta (repete até ~2 s se for bem curto); foto: 3 s.
      const durGif = m.tipo === 'gif' ? (m.dur < 1 ? Math.ceil(2 / m.dur) * m.dur : m.dur) : 0;
      corte = { ini: 0, dur: m.tipo === 'video' ? Math.min(m.dur, 5) : m.tipo === 'gif' ? Math.min(MAX_DUR, durGif) : 3 };
      som = { modo: m.temAudio ? 'original' : 'voz', blob: null, nome: '', ini: 0, durArq: 0, vol: 1 };
    }
    corte.dur = Math.max(MIN_DUR, Math.min(corte.dur, MAX_DUR));
    if (m.tipo === 'video') {
      urlVideo = URL.createObjectURL(m.blob);
      video.src = urlVideo;
      await new Promise((ok) => {
        const fim = () => { video.removeEventListener('loadeddata', fim); video.removeEventListener('error', fim); ok(); };
        video.addEventListener('loadeddata', fim);
        video.addEventListener('error', fim);
        setTimeout(fim, 4000);
      });
    }
    if (som.blob) carregarAudioPrevia();
    mudou = !fig;
    $('edTitulo').textContent = fig ? 'Editar figurinha' : 'Nova figurinha';
    $('pgInicio').hidden = true;
    $('pgEditor').hidden = false;
    trocarAba('cortar');
    atualizarControles();
    await irPara(corte.ini);
  } catch (e) {
    console.error(e);
    aviso(e.message || 'Não consegui abrir esse arquivo.', 4000);
  } finally {
    esconderCarregando();
  }
}

function limparMidia() {
  pararPrevia();
  if (midia) {
    if (midia.quadros) midia.quadros.forEach((q) => q.img.close && q.img.close());
    if (midia.img && midia.img.close) midia.img.close();
  }
  midia = null;
  if (urlVideo) { URL.revokeObjectURL(urlVideo); urlVideo = null; video.removeAttribute('src'); video.load(); }
  if (urlAudio) { URL.revokeObjectURL(urlAudio); urlAudio = null; audio.removeAttribute('src'); }
}

function carregarAudioPrevia() {
  if (urlAudio) URL.revokeObjectURL(urlAudio);
  urlAudio = som.blob ? URL.createObjectURL(som.blob) : null;
  if (urlAudio) audio.src = urlAudio; else audio.removeAttribute('src');
}

function trocarAba(a) {
  aba = a;
  document.querySelectorAll('.abas button').forEach((b) => b.classList.toggle('ativa', b.dataset.aba === a));
  document.querySelectorAll('[data-painel]').forEach((p) => { p.hidden = p.dataset.painel !== a; });
}
document.querySelectorAll('.abas button').forEach((b) => b.addEventListener('click', () => trocarAba(b.dataset.aba)));

const fmt = (s) => tempoTexto(s);

function maxDur() {
  if (!midia) return MAX_DUR;
  if (midia.tipo === 'video') return Math.max(MIN_DUR, Math.min(MAX_DUR, midia.dur - corte.ini));
  return MAX_DUR;
}

function atualizarControles() {
  if (!midia) return;
  const video_ = midia.tipo === 'video';
  // Cortar
  $('campoIni').hidden = !video_;
  $('linhaCorte').hidden = !video_;
  $('ini').max = video_ ? Math.max(0, midia.dur - MIN_DUR).toFixed(2) : 0;
  $('ini').value = corte.ini;
  $('iniTxt').textContent = fmt(corte.ini);
  $('dur').max = maxDur().toFixed(2);
  $('dur').value = corte.dur;
  $('durTxt').textContent = fmt(corte.dur);
  if (video_) {
    $('faixaCorte').style.left = (corte.ini / midia.dur) * 100 + '%';
    $('faixaCorte').style.width = Math.max(1, (corte.dur / midia.dur) * 100) + '%';
  }
  document.querySelectorAll('#chipsDur button').forEach((b) => {
    const d = Number(b.dataset.dur);
    b.hidden = d > maxDur() + 0.01;
    b.classList.toggle('ativa', Math.abs(d - corte.dur) < 0.05);
  });
  // Som
  const btOrig = document.querySelector('#modosSom [data-modo="original"]');
  btOrig.disabled = !(video_ && midia.temAudio);
  if (som.modo === 'original' && btOrig.disabled) som.modo = som.blob ? 'arquivo' : 'nenhum';
  document.querySelectorAll('#modosSom button').forEach((b) => b.classList.toggle('ativa', b.dataset.modo === som.modo));
  $('somVoz').hidden = som.modo !== 'voz';
  $('somArquivo').hidden = som.modo !== 'arquivo';
  const extra = (som.modo === 'voz' || som.modo === 'arquivo') && som.blob && som.origem === som.modo;
  $('campoSomIni').hidden = !(extra && som.durArq > 0.6);
  $('somIni').max = Math.max(0, som.durArq - 0.3).toFixed(2);
  $('somIni').value = som.ini;
  $('somIniTxt').textContent = fmt(som.ini);
  $('campoVol').hidden = som.modo === 'nenhum';
  $('vol').value = som.vol;
  $('volTxt').textContent = Math.round(som.vol * 100) + '%';
  $('gravarTxt').textContent = gravando ? 'Parar' : som.origem === 'voz' && som.blob ? `Gravar de novo (${fmt(som.durArq)})` : 'Toque para gravar';
  $('audioNome').textContent = som.origem === 'arquivo' && som.blob ? '🎵 ' + som.nome : 'Áudio de meme, música ou o som de outro vídeo.';
  $('escolherAudio').textContent = som.origem === 'arquivo' && som.blob ? 'Trocar o áudio…' : 'Escolher áudio ou vídeo…';
  // Texto
  if (document.activeElement !== $('textoCima')) $('textoCima').value = visual.textoCima;
  if (document.activeElement !== $('textoBaixo')) $('textoBaixo').value = visual.textoBaixo;
  $('tamTexto').value = visual.tam;
  document.querySelectorAll('#coresTexto button').forEach((b) => b.classList.toggle('ativa', b.dataset.cor === visual.cor));
  // Ajustar
  document.querySelectorAll('#encaixe button').forEach((b) => b.classList.toggle('ativa', b.dataset.enc === visual.encaixe));
  $('zoom').value = visual.zoom;
  document.querySelectorAll('#coresFundo button').forEach((b) => b.classList.toggle('ativa', b.dataset.cor === visual.fundo));
}

// Cortar
$('ini').addEventListener('input', () => {
  corte.ini = Number($('ini').value);
  corte.dur = Math.min(corte.dur, maxDur());
  mudou = true;
  atualizarControles();
  irPara(corte.ini);
});
$('dur').addEventListener('input', () => {
  corte.dur = Math.max(MIN_DUR, Math.min(Number($('dur').value), maxDur()));
  mudou = true;
  atualizarControles();
  if (midia && midia.tipo === 'video' && !tocando) irPara(corte.ini + corte.dur - 0.05);
});
$('dur').addEventListener('change', () => { if (!tocando) irPara(corte.ini); });
document.querySelectorAll('#chipsDur button').forEach((b) => b.addEventListener('click', () => {
  corte.dur = Math.min(Number(b.dataset.dur), maxDur());
  mudou = true;
  atualizarControles();
  reiniciarSeTocando();
}));

// Som
document.querySelectorAll('#modosSom button').forEach((b) => b.addEventListener('click', () => {
  const modo = b.dataset.modo;
  if (gravando) pararGravacao();
  som.modo = modo;
  if ((modo === 'voz' || modo === 'arquivo') && som.origem !== modo) { som.blob = null; som.ini = 0; som.durArq = 0; carregarAudioPrevia(); }
  if (modo === 'arquivo' && !som.blob) { $('arqAudio').value = ''; $('arqAudio').click(); }
  mudou = true;
  atualizarControles();
  reiniciarSeTocando();
}));
$('escolherAudio').addEventListener('click', () => { $('arqAudio').value = ''; $('arqAudio').click(); });
$('arqAudio').addEventListener('change', async () => {
  const f = $('arqAudio').files[0];
  if (!f) return;
  mostrarCarregando('Lendo o áudio…');
  try {
    const d = await duracaoAudio(f);
    if (!(d > 0)) throw new Error('Não consegui ler o som desse arquivo.');
    som = { ...som, modo: 'arquivo', origem: 'arquivo', blob: f, nome: f.name || 'áudio', ini: 0, durArq: d };
    carregarAudioPrevia();
    if (midia && midia.tipo !== 'video') corte.dur = Math.max(MIN_DUR, Math.min(MAX_DUR, d, corte.dur > 3 ? corte.dur : d));
    mudou = true;
    atualizarControles();
    tocar();
  } catch (e) {
    aviso(e.message || 'Não consegui ler esse áudio.', 4000);
  } finally {
    esconderCarregando();
  }
});
$('somIni').addEventListener('input', () => { som.ini = Number($('somIni').value); mudou = true; atualizarControles(); });
$('somIni').addEventListener('change', reiniciarSeTocando);
$('vol').addEventListener('input', () => {
  som.vol = Number($('vol').value);
  mudou = true;
  atualizarControles();
  aplicarVolume();
});

// Gravar voz
let gravando = null; // { rec, stream, inicio, timer, pedacos }
$('gravar').addEventListener('click', () => (gravando ? pararGravacao() : comecarGravacao()));

async function comecarGravacao() {
  if (!navigator.mediaDevices || !window.MediaRecorder) { aviso('Este aparelho não deixa gravar som aqui.'); return; }
  pararPrevia();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    aviso('Sem permissão para o microfone. Libere nas configurações do app.', 4000);
    return;
  }
  const tipos = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
  const mime = tipos.find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const g = { rec, stream, inicio: performance.now(), pedacos: [], timer: 0 };
  gravando = g;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) g.pedacos.push(e.data); };
  rec.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop());
    clearInterval(g.timer);
    const blob = new Blob(g.pedacos, { type: rec.mimeType || 'audio/webm' });
    const durGravada = (performance.now() - g.inicio) / 1000;
    gravando = null;
    $('gravar').classList.remove('ligado');
    if (blob.size < 200 || durGravada < 0.3) { aviso('Gravação muito curta.'); atualizarControles(); return; }
    som = { ...som, modo: 'voz', origem: 'voz', blob, nome: 'Minha voz', ini: 0, durArq: durGravada };
    carregarAudioPrevia();
    // Foto/GIF: a figurinha fica do tamanho da fala.
    if (midia && midia.tipo !== 'video') corte.dur = Math.max(MIN_DUR, Math.min(MAX_DUR, Math.round(durGravada * 10) / 10));
    mudou = true;
    atualizarControles();
    tocar();
  };
  rec.start(250);
  vibrar();
  $('gravar').classList.add('ligado');
  g.timer = setInterval(() => {
    const s = (performance.now() - g.inicio) / 1000;
    $('gravarTxt').textContent = `Parar · ${fmt(s)}`;
    if (s >= MAX_DUR) pararGravacao();
  }, 100);
  atualizarControles();
  $('gravarTxt').textContent = 'Parar · 0,0 s';
}

function pararGravacao() {
  if (!gravando) return;
  vibrar();
  try { gravando.rec.stop(); } catch (e) { /* nada */ }
}

// Texto
$('textoCima').addEventListener('input', () => { visual.textoCima = $('textoCima').value; mudou = true; redesenhar(); });
$('textoBaixo').addEventListener('input', () => { visual.textoBaixo = $('textoBaixo').value; mudou = true; redesenhar(); });
$('tamTexto').addEventListener('input', () => { visual.tam = Number($('tamTexto').value); mudou = true; redesenhar(); });
document.querySelectorAll('#coresTexto button').forEach((b) => b.addEventListener('click', () => {
  visual.cor = b.dataset.cor; mudou = true; atualizarControles(); redesenhar();
}));

// Ajustar
document.querySelectorAll('#encaixe button').forEach((b) => b.addEventListener('click', () => {
  visual.encaixe = b.dataset.enc; visual.zoom = 1; visual.x = 0; visual.y = 0; mudou = true; atualizarControles(); redesenhar();
}));
$('zoom').addEventListener('input', () => { visual.zoom = Number($('zoom').value); mudou = true; redesenhar(); });
document.querySelectorAll('#coresFundo button').forEach((b) => b.addEventListener('click', () => {
  visual.fundo = b.dataset.cor; mudou = true; atualizarControles(); redesenhar();
}));
$('centralizar').addEventListener('click', () => { visual.zoom = 1; visual.x = 0; visual.y = 0; mudou = true; atualizarControles(); redesenhar(); });

// Arrastar e pinça na prévia
const dedos = new Map();
let pinca = null;
tela.addEventListener('pointerdown', (e) => {
  tela.setPointerCapture(e.pointerId);
  dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (dedos.size === 2) pinca = { dist: distDedos(), zoom: visual.zoom };
});
tela.addEventListener('pointermove', (e) => {
  const d = dedos.get(e.pointerId);
  if (!d) return;
  const lado = tela.getBoundingClientRect().width || 1;
  if (dedos.size === 1) {
    visual.x += (e.clientX - d.x) / lado;
    visual.y += (e.clientY - d.y) / lado;
  }
  d.x = e.clientX; d.y = e.clientY;
  if (dedos.size === 2 && pinca) visual.zoom = Math.max(0.3, Math.min(4, pinca.zoom * distDedos() / pinca.dist));
  visual.x = Math.max(-1.5, Math.min(1.5, visual.x));
  visual.y = Math.max(-1.5, Math.min(1.5, visual.y));
  mudou = true;
  redesenhar();
});
const soltar = (e) => {
  dedos.delete(e.pointerId);
  if (dedos.size < 2) pinca = null;
  $('zoom').value = visual.zoom;
};
tela.addEventListener('pointerup', soltar);
tela.addEventListener('pointercancel', soltar);
function distDedos() {
  const [a, b] = [...dedos.values()];
  return Math.hypot(a.x - b.x, a.y - b.y) || 1;
}

// ---------- Prévia (tocar) ----------

let tocando = false, t0 = 0, raf = 0, tParado = 0;

function fonteAgora(t) {
  if (!midia) return null;
  if (midia.tipo === 'video') return video.videoWidth ? { img: video, w: video.videoWidth, h: video.videoHeight } : null;
  if (midia.tipo === 'gif') { const img = quadroGif(midia, t); return { img, w: img.width, h: img.height }; }
  return { img: midia.img, w: midia.w, h: midia.h };
}

function redesenhar() {
  if (!midia) return;
  const t = tocando ? (performance.now() - t0) / 1000 : tParado;
  desenhar(ctx, S, fonteAgora(t), visual);
  $('tempoInfo').textContent = tocando ? `${fmt(Math.min(t, corte.dur))} / ${fmt(corte.dur)}` : fmt(corte.dur);
}

function irPara(tempo) {
  tParado = Math.max(0, tempo - corte.ini);
  if (midia && midia.tipo === 'video') {
    return new Promise((ok) => {
      const pronto = () => { video.removeEventListener('seeked', pronto); redesenhar(); ok(); };
      video.addEventListener('seeked', pronto);
      try { video.currentTime = Math.min(tempo, Math.max(0, midia.dur - 0.05)); } catch (e) { pronto(); }
      setTimeout(pronto, 1500);
    });
  }
  redesenhar();
  return Promise.resolve();
}

function usaAudioExtra() { return (som.modo === 'voz' || som.modo === 'arquivo') && som.blob && som.origem === som.modo; }

function aplicarVolume() {
  const v = Math.min(1, som.vol);
  video.muted = som.modo !== 'original';
  video.volume = v;
  audio.volume = v;
}

async function tocar() {
  if (!midia) return;
  tocando = true;
  $('tocar').textContent = '❚❚';
  aplicarVolume();
  await reiniciar();
  cancelAnimationFrame(raf);
  const passo = () => {
    if (!tocando) return;
    if ((performance.now() - t0) / 1000 >= corte.dur) reiniciar();
    redesenhar();
    raf = requestAnimationFrame(passo);
  };
  raf = requestAnimationFrame(passo);
}

async function reiniciar() {
  t0 = performance.now();
  if (midia.tipo === 'video') {
    try { video.currentTime = corte.ini; await video.play(); } catch (e) { /* sem som automático */ }
  }
  if (usaAudioExtra()) {
    try { audio.currentTime = som.ini; await audio.play(); } catch (e) { /* nada */ }
  } else audio.pause();
  t0 = performance.now();
}

function pararPrevia() {
  tocando = false;
  cancelAnimationFrame(raf);
  try { video.pause(); } catch (e) { /* nada */ }
  audio.pause();
  $('tocar').textContent = '▶';
}
function reiniciarSeTocando() { if (tocando) tocar(); }

$('tocar').addEventListener('click', () => {
  if (tocando) { pararPrevia(); irPara(corte.ini); } else tocar();
});

// ---------- Gravar a figurinha ----------

let cancelar = false;
$('cancelar').addEventListener('click', () => { cancelar = true; $('progTxt').textContent = 'Cancelando…'; });

$('pronto').addEventListener('click', async () => {
  if (!midia) return;
  if (gravando) pararGravacao();
  if ((som.modo === 'voz' || som.modo === 'arquivo') && !usaAudioExtra()) {
    trocarAba('som');
    aviso(som.modo === 'voz' ? 'Grave a voz primeiro (ou escolha "Sem som").' : 'Escolha o áudio primeiro (ou "Sem som").', 3500);
    return;
  }
  pararPrevia();
  cancelar = false;
  mostrarProgresso('Preparando…', 0);
  try {
    const r = await exportar(midia, corte, visual, som, {
      aoProgresso: (p, txt) => mostrarProgresso(txt, p),
      cancelado: () => cancelar
    });
    const comSom = som.modo !== 'nenhum';
    const fig = {
      id: editandoId || 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      criado: Date.now(),
      dur: corte.dur,
      comSom,
      mp4: r.mp4,
      thumb: r.thumb,
      uri: null,
      fonte: midia.blob,
      fonteNome: midia.nome,
      extra: usaAudioExtra() ? som.blob : null,
      proj: { visual: { ...visual }, corte: { ...corte }, som: { modo: som.modo, origem: som.origem, nome: som.nome, ini: som.ini, durArq: som.durArq, vol: som.vol } }
    };
    if (galeria) {
      mostrarProgresso('Salvando na galeria…', 1);
      try { fig.uri = (await salvarNaGaleria(fig.mp4)).uri; } catch (e) { aviso(e.message || 'Não salvou na galeria.', 4000); }
    }
    await guardarFig(fig);
    mudou = false;
    esconderProgresso();
    await mostrarInicio();
    limparMidia();
    mostrarPronta(fig, true);
  } catch (e) {
    esconderProgresso();
    if (!e.cancelado) { console.error(e); aviso(e.message || 'Não consegui gravar.', 5000); }
  }
});

function paraBase64(blob) {
  return new Promise((ok, falha) => {
    const fr = new FileReader();
    fr.onload = () => { const s = fr.result; ok(s.slice(s.indexOf(',') + 1)); };
    fr.onerror = () => falha(fr.error);
    fr.readAsDataURL(blob);
  });
}

async function salvarNaGaleria(blob) {
  const { id } = await galeria.criar();
  try {
    const PEDACO = 512 * 1024;
    for (let pos = 0; pos < blob.size; pos += PEDACO) {
      await galeria.escrever({ id, dados: await paraBase64(blob.slice(pos, pos + PEDACO)) });
    }
    return await galeria.concluir({ id, nome: nomeArquivo(), mime: 'video/mp4' });
  } catch (e) {
    galeria.descartar({ id }).catch(() => {});
    throw e;
  }
}

/** Endereço do vídeo na galeria (salva de novo se a pessoa apagou). */
async function garantirNaGaleria(fig) {
  if (fig.uri) {
    const r = await galeria.existe({ uri: fig.uri }).catch(() => ({ existe: false }));
    if (r.existe) return fig.uri;
  }
  fig.uri = (await salvarNaGaleria(fig.mp4)).uri;
  await guardarFig(fig);
  return fig.uri;
}

// ---------- Folhas: pronta, detalhes, ajuda ----------

let aoFecharFolha = null;
let urlFolha = null;
function mostrarFolha(html, depois, aoFechar) {
  $('folhaConteudo').innerHTML = html;
  $('folha').hidden = false;
  aoFecharFolha = aoFechar || null;
  depois && depois();
}
function fecharFolha() {
  const v = $('folhaConteudo').querySelector('video');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  if (urlFolha) { URL.revokeObjectURL(urlFolha); urlFolha = null; }
  $('folha').hidden = true;
  $('folhaConteudo').innerHTML = '';
  const f = aoFecharFolha; aoFecharFolha = null;
  f && f();
}
$('folhaFechar').addEventListener('click', fecharFolha);
$('folha').addEventListener('click', (e) => { if (e.target === $('folha')) fecharFolha(); });

const PASSOS = `
  <ol class="passos">
    <li>Toque em <b>Abrir o WhatsApp</b> e entre na conversa.</li>
    <li>Toque no <b>😊</b> ao lado de onde escreve e vá na aba <b>Figurinhas</b>.</li>
    <li>Toque em <b>Criar</b> (o <b>+</b>) e escolha o vídeo da pasta <b>Figurinha com Som</b>.</li>
    <li>No editor do WhatsApp, toque no botão de <b>som 🔊</b> e deixe o <b>som original do vídeo</b>.</li>
    <li>Envie. A figurinha vai com o ícone de som; quem recebe toca nela para ouvir.</li>
  </ol>
  <p class="nota">O WhatsApp está liberando a figurinha com som aos poucos (desde nov/2026). Se o botão de som não aparecer,
  atualize o WhatsApp na Play Store. Enquanto isso dá para mandar como vídeo.</p>`;

function botoesWhats(fig) {
  if (galeria) {
    return `<button class="btn-pri" type="button" data-acao="whats">Abrir o WhatsApp</button>
      <button class="btn-sec" type="button" data-acao="video">Mandar como vídeo</button>`;
  }
  return `<a class="btn-pri" style="text-align:center;text-decoration:none" data-acao="baixar" href="#" download="${nomeArquivo()}">Baixar o vídeo</a>
    ${navigator.canShare ? '<button class="btn-sec" type="button" data-acao="video">Compartilhar</button>' : ''}`;
}

function ligarBotoesWhats(fig) {
  const raiz = $('folhaConteudo');
  const b = raiz.querySelector('[data-acao="whats"]');
  if (b) b.addEventListener('click', async () => {
    try {
      await garantirNaGaleria(fig);
      await galeria.abrirWhatsApp();
    } catch (e) { aviso(e.message || 'Não consegui abrir o WhatsApp.', 4000); }
  });
  const v = raiz.querySelector('[data-acao="video"]');
  if (v) v.addEventListener('click', async () => {
    try {
      if (galeria) {
        const uri = await garantirNaGaleria(fig);
        await galeria.compartilhar({ uri, mime: 'video/mp4', whatsapp: true });
      } else {
        const arq = new File([fig.mp4], nomeArquivo(), { type: 'video/mp4' });
        await navigator.share({ files: [arq] });
      }
    } catch (e) { if (e && e.name !== 'AbortError') aviso(e.message || 'Não consegui compartilhar.'); }
  });
  const d = raiz.querySelector('[data-acao="baixar"]');
  if (d) d.href = urlFolha;
}

function mostrarPronta(fig, nova) {
  urlFolha = URL.createObjectURL(fig.mp4);
  mostrarFolha(`
    <h3>${nova ? 'Figurinha pronta! 🎉' : 'Figurinha'}</h3>
    <video src="${urlFolha}" loop playsinline autoplay controls></video>
    ${nova && fig.uri ? '<p class="nota" style="text-align:center">Salva na galeria: Filmes › Figurinha com Som</p>' : ''}
    <div class="acoes">${botoesWhats(fig)}</div>
    ${PASSOS}
    <div class="acoes" style="margin-top:12px">
      <button class="btn-sec" type="button" data-acao="editar">Editar</button>
      <button class="btn-sec perigo" type="button" data-acao="apagar">Apagar do app</button>
    </div>`, () => {
    ligarBotoesWhats(fig);
    const raiz = $('folhaConteudo');
    raiz.querySelector('[data-acao="editar"]').addEventListener('click', async () => {
      fecharFolha();
      const f = new File([fig.fonte], fig.fonteNome || 'arquivo', { type: fig.fonte.type });
      await abrirEditor(f, fig);
    });
    raiz.querySelector('[data-acao="apagar"]').addEventListener('click', async () => {
      if (!confirm('Apagar esta figurinha do app? (o vídeo continua na galeria)')) return;
      await apagarFig(fig.id);
      fecharFolha();
      mostrarInicio();
    });
    const v = raiz.querySelector('video');
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  });
}

async function abrirFig(id) {
  const fig = await lerFig(id);
  if (fig) mostrarPronta(fig, false);
}

function htmlAjuda() {
  return `<h3>Como virar figurinha com som</h3>
    <p style="margin:0;color:var(--fraco)">O app faz um vídeo quadrado curto com o som. O WhatsApp transforma esse vídeo em figurinha com som:</p>
    ${PASSOS}
    ${galeria ? '<div class="acoes"><button class="btn-pri" type="button" data-acao="abrir">Abrir o WhatsApp</button></div>' : ''}`;
}
function ligarAcoesAjuda() {
  const b = $('folhaConteudo').querySelector('[data-acao="abrir"]');
  if (b) b.addEventListener('click', () => galeria.abrirWhatsApp().catch((e) => aviso(e.message || 'WhatsApp não encontrado.')));
}

// ---------- Progresso ----------

function mostrarProgresso(txt, p) {
  $('progresso').hidden = false;
  $('cancelar').hidden = false;
  $('progTxt').textContent = txt;
  $('progBarra').style.width = Math.round((p || 0) * 100) + '%';
}
function mostrarCarregando(txt) {
  mostrarProgresso(txt, 0);
  $('cancelar').hidden = true;
  $('progBarra').parentElement.hidden = true;
}
function esconderCarregando() { esconderProgresso(); }
function esconderProgresso() {
  $('progresso').hidden = true;
  $('progBarra').parentElement.hidden = false;
}

// ---------- Voltar ----------

async function sairDoEditor() {
  if (mudou && !confirm('Sair sem salvar a figurinha?')) return;
  if (gravando) pararGravacao();
  limparMidia();
  mudou = false;
  mostrarInicio();
}
$('voltar').addEventListener('click', sairDoEditor);

if (appCap) {
  appCap.addListener('backButton', () => {
    if (!$('folha').hidden) fecharFolha();
    else if (!$('progresso').hidden) { if (!$('cancelar').hidden) cancelar = true; }
    else if (!$('pgEditor').hidden) sairDoEditor();
    else appCap.minimizeApp();
  });
  appCap.addListener('pause', () => { if (tocando) pararPrevia(); if (gravando) pararGravacao(); });
}

// ---------- Começo ----------

if (!('VideoEncoder' in window)) $('semWebCodecs').hidden = false;
if (galeria) galeria.limparTemporarios().catch(() => {});
mostrarInicio();
