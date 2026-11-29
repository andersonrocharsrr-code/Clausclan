/* Figurinha com Som — telas: minhas figurinhas e pacotes do WhatsApp, editor (cortar, som, texto, estilo)
   e a figurinha criada (adicionar ao WhatsApp / mandar com som). */
import {
  S, MAX_DUR, MIN_DUR, novoVisual, carregarMidia, duracaoAudio, quadroGif, desenhar, criarFigurinha, criarVideo,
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
const ctx = tela.getContext('2d', { alpha: true });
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

// ---------- Pacotes do WhatsApp ----------

const POR_PACOTE = 30;
const EMOJIS = ['😂', '🤣', '😍', '😎', '🥳', '😡', '😭', '😱', '🙄', '👍', '🔥', '🙏', '❤️', '💀'];
const ICONE_WHATS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.3-.4.8-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.9 11.9 0 0 0 4.6 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3z"/></svg>';

function hashTexto(t) {
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

/** Divide as figurinhas (mais antigas primeiro) em pacotes de até 30; o WhatsApp pede no mínimo 3. */
function montarPacotes(figs) {
  const ordem = [...figs].sort((a, b) => a.criado - b.criado);
  const pacotes = [];
  for (let k = 0; k * POR_PACOTE < ordem.length; k++) {
    const grupo = ordem.slice(k * POR_PACOTE, (k + 1) * POR_PACOTE);
    const n = k + 1;
    const id = 'figsom_' + n;
    const figurinhas = grupo.map((f) => ({
      arquivo: f.id + '.webp',
      emojis: f.emojis && f.emojis.length ? f.emojis : ['😂'],
      texto: [f.proj && f.proj.visual.textoCima, f.proj && f.proj.visual.textoBaixo].filter(Boolean).join(' ') || 'Figurinha'
    }));
    // Menos de 3: repete as figurinhas, cada cópia com o arquivo um pouco diferente
    // (o WhatsApp recusa o pacote com arquivos idênticos).
    const copias = [];
    for (let c = 2; figurinhas.length < 3; c++) {
      const k = (c - 2) % grupo.length;
      const arquivo = `${grupo[k].id}_c${c}.webp`;
      figurinhas.push({ ...figurinhas[k], arquivo });
      copias.push({ arquivo, fig: grupo[k], c });
    }
    pacotes.push({
      id, n, grupo, copias,
      nome: n === 1 ? 'Figurinha com Som' : 'Figurinha com Som ' + n,
      editor: 'Figurinha com Som',
      icone: `tray_${id}_${grupo[0].id}.png`,
      versao: hashTexto(JSON.stringify(figurinhas)),
      figurinhas
    });
  }
  return pacotes;
}

/** Copia para a parte nativa as figurinhas que faltam, apaga as que saíram e grava a lista de pacotes. */
async function sincronizarPacotes(figs) {
  const pacotes = montarPacotes(figs);
  if (!galeria) return pacotes;
  const { arquivos = [] } = await galeria.listarFigs().catch(() => ({}));
  const tem = new Set(arquivos);
  const precisa = new Map();
  for (const p of pacotes) {
    precisa.set(p.icone, p.grupo[0].tray);
    for (const f of p.grupo) precisa.set(f.id + '.webp', f.webp);
    for (const cp of p.copias) precisa.set(cp.arquivo, () => copiaDiferente(cp.fig.webp, cp.c));
  }
  for (const [nome, fonte] of precisa) {
    if (tem.has(nome) || !fonte) continue;
    const blob = typeof fonte === 'function' ? await fonte() : fonte;
    await galeria.gravarFig({ nome, dados: await paraBase64(blob) });
  }
  for (const nome of tem) {
    if (!precisa.has(nome) && /\.(webp|png)$/.test(nome)) await galeria.apagarFig({ nome }).catch(() => {});
  }
  await galeria.gravarPacotes({ json: JSON.stringify({ pacotes: pacotes.map(({ grupo, n, copias, ...p }) => p) }) });
  return pacotes;
}

/** Mesma figurinha com outros bytes: muda só a cor de fundo do ANIM (invisível, o fundo é transparente). */
async function copiaDiferente(blob, c) {
  const u8 = new Uint8Array(await blob.arrayBuffer());
  for (let p = 12; p + 8 < u8.length;) {
    const id = String.fromCharCode(u8[p], u8[p + 1], u8[p + 2], u8[p + 3]);
    const tam = u8[p + 4] | (u8[p + 5] << 8) | (u8[p + 6] << 16) | (u8[p + 7] << 24);
    if (id === 'ANIM') { u8[p + 8] = c & 255; u8[p + 9] = (c >> 8) & 255; break; }
    p += 8 + tam + (tam & 1);
  }
  return new Blob([u8], { type: 'image/webp' });
}

async function adicionarAoWhatsApp(pacote) {
  if (!galeria) {
    aviso('Adicionar ao WhatsApp só funciona no app Android.', 3500);
    return;
  }
  mostrarCarregando('Preparando o pacote…');
  try {
    const pacotes = await sincronizarPacotes(await listarFigs());
    const p = pacotes.find((x) => x.id === pacote.id) || pacotes[0];
    esconderCarregando();
    const r = await galeria.adicionarAoWhatsApp({ id: p.id, nome: p.nome });
    if (r && r.ok) { vibrar(); aviso('Pronto! Está no WhatsApp 🎉', 3200); }
    else if (r && r.erro) {
      aviso(p.grupo.length < 3
        ? `O WhatsApp não aceitou o pacote com ${p.grupo.length === 1 ? '1 figurinha' : '2 figurinhas'}. Crie mais ${3 - p.grupo.length} e tente de novo.`
        : 'O WhatsApp recusou: ' + r.erro, 7000);
    }
  } catch (e) {
    esconderCarregando();
    aviso(e.message || 'Não consegui mandar para o WhatsApp.', 4500);
  }
  mostrarInicio();
}

// ---------- Início ----------

const urlsInicio = [];
const urlDe = (blob) => { const u = URL.createObjectURL(blob); urlsInicio.push(u); return u; };

async function mostrarInicio() {
  pararPrevia();
  $('pgEditor').hidden = true;
  $('pgInicio').hidden = false;
  const figs = await listarFigs().catch(() => []);
  urlsInicio.splice(0).forEach((u) => URL.revokeObjectURL(u));
  $('boasVindas').hidden = figs.length > 0;
  $('secFigs').hidden = figs.length === 0;
  $('contaFigs').textContent = figs.length ? String(figs.length) : '';
  // Pacotes
  const caixa = $('pacotes');
  caixa.innerHTML = '';
  for (const p of montarPacotes(figs)) {
    const el = document.createElement('div');
    el.className = 'pacote';
    const fila = p.grupo.slice(-5).reverse().map((f) => `<img alt="" src="${urlDe(f.webp)}">`).join('');
    el.innerHTML = `
      <div class="pacote-topo">
        <img alt="" src="${urlDe(p.grupo[0].tray || p.grupo[0].webp)}">
        <div><b>${p.nome}</b><small>${p.grupo.length} de ${POR_PACOTE} figurinhas</small></div>
        <span class="estado">…</span>
      </div>
      <div class="pacote-fila">${fila}</div>
      <button class="btn-whats" type="button">${ICONE_WHATS}<span>Adicionar ao WhatsApp</span></button>
      ${p.grupo.length < 3 ? '<p class="dica">O WhatsApp pede 3 figurinhas por pacote: até lá, o app repete as suas.</p>' : ''}`;
    el.querySelector('button').addEventListener('click', () => adicionarAoWhatsApp(p));
    caixa.append(el);
    if (galeria) {
      galeria.noWhatsApp({ id: p.id }).then((r) => {
        const est = el.querySelector('.estado');
        if (!r.instalado) { est.textContent = 'Sem WhatsApp'; return; }
        est.textContent = r.adicionado ? '✓ No WhatsApp' : 'Fora do WhatsApp';
        est.classList.toggle('ok', !!r.adicionado);
        if (r.adicionado) el.querySelector('.btn-whats span').textContent = 'Atualizar no WhatsApp';
      }).catch(() => {});
    } else el.querySelector('.estado').remove();
  }
  // Grade
  const g = $('grade');
  g.innerHTML = '';
  for (const f of figs) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fig';
    b.setAttribute('aria-label', 'Figurinha');
    const img = document.createElement('img');
    img.alt = '';
    img.src = urlDe(f.webp);
    b.append(img);
    if (f.comSom) {
      const selo = document.createElement('span');
      selo.className = 'selo';
      selo.textContent = '🔊';
      b.append(selo);
    }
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
      som = { modo: m.temAudio ? 'original' : 'nenhum', blob: null, nome: '', ini: 0, durArq: 0, vol: 1 };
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
    $('edTitulo').textContent = fig ? 'Editar figurinha' : 'Criar figurinha';
    $('pronto').firstChild.textContent = fig ? 'Salvar figurinha ' : 'Criar figurinha ';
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
  $('somInfo').textContent = som.modo === 'nenhum' || ((som.modo === 'voz' || som.modo === 'arquivo') && !usaAudioExtra()) ? '🔇' : '🔊';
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
  // Estilo
  document.querySelectorAll('#formas button').forEach((b) => b.classList.toggle('ativa', b.dataset.forma === visual.forma));
  $('borda').checked = !!visual.borda;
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

// Estilo
document.querySelectorAll('#formas button').forEach((b) => b.addEventListener('click', () => {
  visual.forma = b.dataset.forma; mudou = true; atualizarControles(); redesenhar();
}));
$('borda').addEventListener('change', () => { visual.borda = $('borda').checked; mudou = true; redesenhar(); });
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
  desenhar(ctx, S, fonteAgora(t), visual, true);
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

// ---------- Criar a figurinha ----------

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
  mostrarProgresso('Criando a figurinha…', 0);
  try {
    await document.fonts.load('40px Anton').catch(() => {});
    const r = await criarFigurinha(midia, corte, visual, {
      aoProgresso: (p, txt) => mostrarProgresso(txt, p),
      cancelado: () => cancelar
    });
    const antiga = editandoId ? await lerFig(editandoId) : null;
    const fig = {
      id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      criado: antiga ? antiga.criado : Date.now(),
      dur: corte.dur,
      comSom: som.modo !== 'nenhum',
      webp: r.webp,
      tray: r.tray,
      mp4: null,
      uri: null,
      emojis: antiga && antiga.emojis ? antiga.emojis : ['😂'],
      fonte: midia.blob,
      fonteNome: midia.nome,
      extra: usaAudioExtra() ? som.blob : null,
      proj: { visual: { ...visual }, corte: { ...corte }, som: { modo: som.modo, origem: som.origem, nome: som.nome, ini: som.ini, durArq: som.durArq, vol: som.vol } }
    };
    // Editar = nova versão com outro nome de arquivo (o WhatsApp guarda as figurinhas pelo nome).
    await guardarFig(fig);
    if (antiga) await apagarFig(antiga.id);
    mostrarProgresso('Guardando…', 1);
    if (galeria) await sincronizarPacotes(await listarFigs()).catch((e) => console.error(e));
    mudou = false;
    esconderProgresso();
    limparMidia();
    await mostrarInicio();
    vibrar();
    mostrarFigurinha(fig, true);
  } catch (e) {
    esconderProgresso();
    if (!e.cancelado) { console.error(e); aviso(e.message || 'Não consegui criar a figurinha.', 5000); }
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

/** Vídeo com som da figurinha (cria na primeira vez) e, no app, o endereço dele na galeria. */
async function videoComSom(fig) {
  if (!fig.mp4) {
    cancelar = false;
    mostrarProgresso('Preparando o vídeo com som…', 0);
    try {
      await document.fonts.load('40px Anton').catch(() => {});
      const m = await carregarMidia(new File([fig.fonte], fig.fonteNome || 'arquivo', { type: fig.fonte.type }));
      // Vídeo quadrado inteiro (sem a forma/borda): o editor do WhatsApp recorta do jeito dele.
      const v = { ...fig.proj.visual, forma: 'quadrado', borda: false };
      try {
        const r = await criarVideo(m, fig.proj.corte, v, { ...fig.proj.som, blob: fig.extra }, {
          aoProgresso: (p, txt) => mostrarProgresso(txt, p),
          cancelado: () => cancelar
        });
        fig.mp4 = r.mp4;
      } finally {
        if (m.quadros) m.quadros.forEach((q) => q.img.close && q.img.close());
        if (m.img && m.img.close) m.img.close();
      }
      fig.uri = null;
      await guardarFig(fig);
    } finally {
      esconderProgresso();
    }
  }
  if (!galeria) return null;
  if (fig.uri) {
    const r = await galeria.existe({ uri: fig.uri }).catch(() => ({ existe: false }));
    if (r.existe) return fig.uri;
  }
  mostrarCarregando('Salvando na galeria…');
  try {
    fig.uri = (await salvarNaGaleria(fig.mp4)).uri;
    await guardarFig(fig);
  } finally {
    esconderCarregando();
  }
  return fig.uri;
}

// ---------- Folhas ----------

let aoFecharFolha = null;
const urlsFolha = [];
const urlFolha = (blob) => { const u = URL.createObjectURL(blob); urlsFolha.push(u); return u; };
function mostrarFolha(html, depois, aoFechar) {
  $('folhaConteudo').innerHTML = html;
  $('folha').hidden = false;
  aoFecharFolha = aoFechar || null;
  depois && depois($('folhaConteudo'));
}
function fecharFolha() {
  const v = $('folhaConteudo').querySelector('video');
  if (v) { v.pause(); v.removeAttribute('src'); v.load(); }
  urlsFolha.splice(0).forEach((u) => URL.revokeObjectURL(u));
  $('folha').hidden = true;
  $('folhaConteudo').innerHTML = '';
  const f = aoFecharFolha; aoFecharFolha = null;
  f && f();
}
$('folhaFechar').addEventListener('click', fecharFolha);
$('folha').addEventListener('click', (e) => { if (e.target === $('folha')) fecharFolha(); });

const PASSOS_SOM = `
  <ol class="passos">
    <li>Toque em <b>Abrir o WhatsApp</b> e entre na conversa.</li>
    <li>Toque no <b>😊</b> ao lado de onde escreve e vá em <b>Figurinhas</b>.</li>
    <li>Toque em <b>Criar</b> (<b>+</b>) e escolha o vídeo da pasta <b>Figurinha com Som</b>.</li>
    <li>Toque no botão de <b>som 🔊</b> e deixe o <b>som original</b>. Envie!</li>
  </ol>
  <p class="nota">O som em figurinha ainda está chegando aos poucos no WhatsApp. Se o botão de som não aparecer,
  atualize o WhatsApp na Play Store. Enquanto isso, dá para mandar como vídeo.</p>`;

/** A figurinha criada (ou tocada na lista): adicionar ao WhatsApp, emoji, mandar com som, editar, apagar. */
function mostrarFigurinha(fig, nova) {
  const emoji = (fig.emojis && fig.emojis[0]) || '😂';
  mostrarFolha(`
    <h3>${nova ? 'Figurinha criada! 🎉' : 'Sua figurinha'}</h3>
    <div class="estrela xadrez"><img alt="Figurinha" src="${urlFolha(fig.webp)}"></div>
    <span class="rotulo">Emoji (para achar no WhatsApp)</span>
    <div class="emojis">${EMOJIS.map((e) => `<button type="button" class="${e === emoji ? 'ativa' : ''}">${e}</button>`).join('')}</div>
    <div class="acoes">
      <button class="btn-whats" type="button" data-acao="pacote">${ICONE_WHATS}Adicionar ao WhatsApp</button>
      <button class="cartao-som" type="button" data-acao="som">
        <i>🔊</i><span><b>Mandar com som</b><small>${fig.comSom ? 'O WhatsApp põe o som na figurinha pelo editor dele' : 'Esta figurinha está sem som: toque em Editar › Som'}</small></span>
      </button>
    </div>
    <div class="links">
      <button type="button" data-acao="editar">✏️ Editar</button>
      ${galeria ? '' : '<button type="button" data-acao="baixar">⬇️ Baixar</button>'}
      <button type="button" data-acao="apagar" class="perigo">🗑️ Apagar</button>
    </div>`, (raiz) => {
    raiz.querySelectorAll('.emojis button').forEach((b) => b.addEventListener('click', async () => {
      raiz.querySelectorAll('.emojis button').forEach((x) => x.classList.toggle('ativa', x === b));
      fig.emojis = [b.textContent];
      await guardarFig(fig);
    }));
    raiz.querySelector('[data-acao="pacote"]').addEventListener('click', async () => {
      const pacotes = montarPacotes(await listarFigs());
      const p = pacotes.find((x) => x.grupo.some((f) => f.id === fig.id)) || pacotes[0];
      fecharFolha();
      if (p) adicionarAoWhatsApp(p);
    });
    raiz.querySelector('[data-acao="som"]').addEventListener('click', () => {
      if (!fig.comSom) { aviso('Esta figurinha está sem som. Toque em Editar › Som.', 3500); return; }
      mostrarComSom(fig);
    });
    raiz.querySelector('[data-acao="editar"]').addEventListener('click', async () => {
      fecharFolha();
      const f = new File([fig.fonte], fig.fonteNome || 'arquivo', { type: fig.fonte.type });
      await abrirEditor(f, fig);
    });
    const baixar = raiz.querySelector('[data-acao="baixar"]');
    if (baixar) baixar.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = urlFolha(fig.webp);
      a.download = fig.id + '.webp';
      a.click();
    });
    raiz.querySelector('[data-acao="apagar"]').addEventListener('click', async () => {
      if (!confirm('Apagar esta figurinha?')) return;
      await apagarFig(fig.id);
      fecharFolha();
      if (galeria) await sincronizarPacotes(await listarFigs()).catch(() => {});
      mostrarInicio();
    });
  });
}

async function mostrarComSom(fig) {
  let uri;
  try {
    uri = await videoComSom(fig);
  } catch (e) {
    if (!e.cancelado) aviso(e.message || 'Não consegui preparar o vídeo.', 4500);
    return;
  }
  fecharFolha();
  mostrarFolha(`
    <h3>Figurinha com som 🔊</h3>
    <p class="sub">${galeria ? 'O vídeo está na galeria (Filmes › Figurinha com Som).' : 'Baixe o vídeo e siga os passos no WhatsApp.'}</p>
    <video src="${urlFolha(fig.mp4)}" loop playsinline autoplay controls></video>
    <div class="acoes">
      ${galeria
        ? `<button class="btn-whats" type="button" data-acao="abrir">${ICONE_WHATS}Abrir o WhatsApp</button>
           <button class="btn-sec" type="button" data-acao="video">Mandar como vídeo</button>`
        : '<button class="btn-whats" type="button" data-acao="baixar">⬇️ Baixar o vídeo</button>'}
    </div>
    ${PASSOS_SOM}`, (raiz) => {
    const v = raiz.querySelector('video');
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    const abrir = raiz.querySelector('[data-acao="abrir"]');
    if (abrir) abrir.addEventListener('click', () => galeria.abrirWhatsApp().catch((e) => aviso(e.message || 'WhatsApp não encontrado.')));
    const comoVideo = raiz.querySelector('[data-acao="video"]');
    if (comoVideo) comoVideo.addEventListener('click', () => galeria.compartilhar({ uri, mime: 'video/mp4', whatsapp: true }).catch((e) => aviso(e.message || 'Não consegui compartilhar.')));
    const baixar = raiz.querySelector('[data-acao="baixar"]');
    if (baixar) baixar.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = urlFolha(fig.mp4);
      a.download = nomeArquivo();
      a.click();
    });
  });
}

async function abrirFig(id) {
  const fig = await lerFig(id);
  if (fig) mostrarFigurinha(fig, false);
}

$('ajuda').addEventListener('click', () => mostrarFolha(`
  <h3>Como funciona</h3>
  <ol class="passos">
    <li>Toque em <b>Criar figurinha</b> e escolha um vídeo, GIF ou foto.</li>
    <li>Corte o pedaço, escreva o texto, escolha o som e o estilo.</li>
    <li>Toque em <b>Adicionar ao WhatsApp</b>: a figurinha vai para o pacote <b>Figurinha com Som</b>, na aba de figurinhas.</li>
  </ol>
  <p class="nota">O WhatsApp ainda não deixa outros apps colocarem <b>som</b> nas figurinhas do pacote: elas vão animadas.
  Para a figurinha <b>com som</b>, toque nela e em <b>Mandar com som</b>; o app prepara o vídeo e o editor do WhatsApp põe o som.
  Quando o WhatsApp liberar, o app passa a mandar com som direto.</p>`));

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
