/* Clipper: conversas com fotos/prints fixados no topo e anotações com data embaixo.
   Tudo fica guardado no próprio celular (IndexedDB). Funciona no navegador (PWA) e no APK (Capacitor). */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const ic = (n) => `<svg class="i"><use href="#i-${n}"/></svg>`;

/* ---------------- Capacitor (só no APK) ---------------- */
const Cap = window.Capacitor;
const NATIVO = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
const plugin = (n) => (NATIVO ? (Cap.Plugins && Cap.Plugins[n]) || (Cap.registerPlugin && Cap.registerPlugin(n)) || null : null);
const APP = plugin('App');
const SHARE = plugin('Share');
const FS = plugin('Filesystem');
const RECEBIDO = plugin('Recebido');
const UPDATER = plugin('CapacitorUpdater');
const GEO = plugin('Geolocation');

/* ---------------- Banco de dados (IndexedDB) ---------------- */
let dbP = null;
function abrirDB() {
  if (dbP) return dbP;
  dbP = new Promise((ok, erro) => {
    const r = indexedDB.open('fotonota', 2);
    r.onupgradeneeded = () => {
      const db = r.result;
      const tem = (n) => db.objectStoreNames.contains(n);
      if (!tem('conversas')) db.createObjectStore('conversas', { keyPath: 'id' });
      if (!tem('mensagens')) db.createObjectStore('mensagens', { keyPath: 'id' }).createIndex('conversa', 'conversaId');
      if (!tem('fotos')) db.createObjectStore('fotos', { keyPath: 'id' });
      // Versão 2: seções Pagas adiantadas, Pepinos pagos e Brindes (nome, data, valor).
      if (!tem('registros')) db.createObjectStore('registros', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => erro(r.error);
  });
  return dbP;
}
const pedido = (r) => new Promise((ok, erro) => { r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
async function loja(nome, modo = 'readonly') { return (await abrirDB()).transaction(nome, modo).objectStore(nome); }
async function todos(nome) { return pedido((await loja(nome)).getAll()); }
async function pegar(nome, id) { return pedido((await loja(nome)).get(id)); }
async function gravar(nome, obj) { return pedido((await loja(nome, 'readwrite')).put(obj)); }
async function apagar(nome, id) { return pedido((await loja(nome, 'readwrite')).delete(id)); }
async function mensagensDe(conversaId) {
  const lista = await pedido((await loja('mensagens')).index('conversa').getAll(conversaId));
  return lista.sort((a, b) => a.criada - b.criada);
}
const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------------- Fotos ---------------- */
async function carregarImagem(blob) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* cai no <img> */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { URL.revokeObjectURL(url); }
}
function reduzir(img, max, tipo, qualidade) {
  const w0 = img.width, h0 = img.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  if (tipo === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  g.drawImage(img, 0, 0, w, h);
  return new Promise((ok) => c.toBlob((b) => ok({ blob: b, w, h }), tipo, qualidade));
}
// Guarda a foto (até 2400 px; prints em PNG pequenos ficam como estão, para o texto não borrar) e a miniatura.
async function guardarFoto(arquivo) {
  const img = await carregarImagem(arquivo);
  const grande = Math.max(img.width, img.height);
  let principal;
  if (arquivo.type === 'image/png' && arquivo.size < 4e6 && grande <= 2600) principal = { blob: arquivo, w: img.width, h: img.height };
  else if (arquivo.type === 'image/jpeg' && arquivo.size < 1.5e6 && grande <= 2400) principal = { blob: arquivo, w: img.width, h: img.height };
  else principal = await reduzir(img, 2400, 'image/jpeg', 0.88);
  const mini = await reduzir(img, 640, 'image/jpeg', 0.8);
  if (img.close) img.close();
  const foto = { id: novoId(), blob: principal.blob, tipo: principal.blob.type, w: principal.w, h: principal.h, mini: mini.blob };
  await gravar('fotos', foto);
  return foto;
}
const urls = new Map(); // "id:mini" → object URL
async function urlFoto(id, mini = true) {
  const k = id + (mini ? ':m' : ':g');
  if (urls.has(k)) return urls.get(k);
  const f = await pegar('fotos', id);
  if (!f) return '';
  const u = URL.createObjectURL(mini ? f.mini || f.blob : f.blob);
  urls.set(k, u);
  return u;
}
function soltarUrls(id) {
  for (const k of [id + ':m', id + ':g']) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); }
}
function dataUrlParaBlob(d) {
  const [cab, b64] = d.split(',');
  const tipo = (cab.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: tipo });
}
function blobParaBase64(blob) {
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => erro(r.error);
    r.readAsDataURL(blob);
  });
}

/* ---------------- Datas ---------------- */
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const doisDig = (n) => String(n).padStart(2, '0');
const hora = (t) => { const d = new Date(t); return `${doisDig(d.getHours())}:${doisDig(d.getMinutes())}`; };
const chaveDia = (t) => { const d = new Date(t); return `${d.getFullYear()}-${doisDig(d.getMonth() + 1)}-${doisDig(d.getDate())}`; };
function nomeDia(t) {
  const hoje = chaveDia(Date.now()), ontem = chaveDia(Date.now() - 864e5), k = chaveDia(t);
  if (k === hoje) return 'Hoje';
  if (k === ontem) return 'Ontem';
  const d = new Date(t);
  const ano = d.getFullYear() === new Date().getFullYear() ? '' : ` de ${d.getFullYear()}`;
  return `${SEMANA[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]}${ano}`;
}
function quandoCurto(t) {
  const k = chaveDia(t);
  if (k === chaveDia(Date.now())) return hora(t);
  if (k === chaveDia(Date.now() - 864e5)) return 'Ontem';
  const d = new Date(t);
  return `${doisDig(d.getDate())}/${doisDig(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`;
}
// "2026-12-15" → "15/12/2026 (terça)"
function dataEvento(iso) {
  const [a, m, d] = iso.split('-').map(Number);
  const dt = new Date(a, m - 1, d);
  return `${doisDig(d)}/${doisDig(m)}/${a} (${SEMANA[dt.getDay()]})`;
}

/* ---------------- Utilidades de tela ---------------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let avisoT = 0;
function aviso(txt) {
  const el = $('#aviso');
  el.textContent = txt; el.hidden = false;
  clearTimeout(avisoT);
  avisoT = setTimeout(() => { el.hidden = true; }, 2600);
}
function vibrar() { try { navigator.vibrate && navigator.vibrate(12); } catch { /* sem vibração */ } }

/* ---------------- Estado ---------------- */
let conversas = [];      // todas, em memória (são poucas)
let textosBusca = new Map(); // conversaId → texto das anotações (para procurar)
let atual = null;        // conversa aberta
let msgsAtual = [];
let dataEscolhida = '';  // data da próxima anotação (AAAA-MM-DD)
let editando = null;     // mensagem sendo editada
let paraDataDe = null;   // mensagem que vai receber a data escolhida no calendário

async function recarregarConversas() {
  conversas = await todos('conversas');
  const msgs = await todos('mensagens');
  textosBusca = new Map();
  const ultima = new Map();
  const nFotos = new Map();
  for (const m of msgs) {
    if (m.tipo === 'foto') nFotos.set(m.conversaId, (nFotos.get(m.conversaId) || 0) + 1);
    if (m.texto) textosBusca.set(m.conversaId, (textosBusca.get(m.conversaId) || '') + '\n' + m.texto);
    const u = ultima.get(m.conversaId);
    if (!u || m.criada > u.criada) ultima.set(m.conversaId, m);
  }
  for (const c of conversas) { c._ultima = ultima.get(c.id) || null; c._fotos = nFotos.get(c.id) || 0; }
  conversas.sort((a, b) => (b.atualizada || 0) - (a.atualizada || 0));
}

/* ================= LISTA ================= */
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function trecho(texto, termo) {
  const t = String(texto || '');
  const i = semAcento(t).indexOf(termo);
  if (i < 0) return null;
  const ini = i < 30 ? 0 : Math.max(0, t.lastIndexOf(' ', i - 15) + 1);
  return (ini ? '…' : '') + esc(t.slice(ini, i)) + '<mark>' + esc(t.slice(i, i + termo.length)) + '</mark>' + esc(t.slice(i + termo.length, i + termo.length + 60));
}
async function desenharLista() {
  const termo = semAcento($('#busca').value.trim());
  const ul = $('#lista');
  const itens = [];
  for (const c of conversas) {
    let l2;
    if (termo) {
      const soNum = termo.replace(/\D/g, '');
      const noTitulo = semAcento(c.titulo).includes(termo) || (soNum.length >= 3 && String(c.telefone || '').replace(/\D/g, '').includes(soNum));
      const achado = trecho(c.info, termo) || (textosBusca.get(c.id) || '').split('\n').map((t) => trecho(t, termo)).find(Boolean);
      if (!noTitulo && !achado) continue;
      l2 = achado || resumoUltima(c);
    } else l2 = resumoUltima(c);
    itens.push({ c, l2 });
  }
  $('#vazio').hidden = conversas.length > 0 || aba !== 'conversas';
  if (!itens.length) {
    ul.innerHTML = conversas.length ? '<li class="sem-resultado">Nada encontrado.</li>' : '';
    return;
  }
  const n = conversas.length;
  $('#contaConversas').textContent = n ? `${n} conversa${n > 1 ? 's' : ''}` : 'Suas fotos com anotações';
  ul.innerHTML = itens.map(({ c, l2 }, k) => {
    const nf = (c.fixadas || []).length;
    return `
    <li class="cartao" data-id="${c.id}" style="animation-delay:${Math.min(k, 10) * 35}ms">
      <div class="cartao__capa" data-foto="${esc(capa(c) || '')}">
        ${capa(c) ? '' : `<span class="letra">${esc(inicial(c.titulo))}</span>`}
        ${nf ? `<span class="selo vidro">${ic('pino')}${nf > 1 ? nf : ''}</span>` : ''}
        ${c._fotos > 1 ? `<span class="selo selo--fotos vidro">${ic('imagem')}${c._fotos}</span>` : ''}
      </div>
      <div class="cartao__corpo">
        <div class="cartao__titulo"><b>${esc(c.titulo)}</b><time>${quandoCurto(c.atualizada || c.criada)}</time></div>
        <div class="cartao__resumo">${l2}</div>
      </div>
    </li>`;
  }).join('');
  for (const cp of $$('.cartao__capa[data-foto]', ul)) {
    const id = cp.dataset.foto;
    if (!id) continue;
    urlFoto(id).then((u) => { if (u) cp.insertAdjacentHTML('afterbegin', `<img src="${u}" alt="">`); });
  }
}
const inicial = (t) => (String(t || '?').trim()[0] || '?').toUpperCase();
const capa = (c) => (c.fixadas && c.fixadas[0]) || c.capa || '';
function resumoUltima(c) {
  const m = c._ultima;
  if (!m) return esc(c.info ? c.info.split('\n')[0] : 'Sem anotações ainda');
  if (m.tipo === 'foto') return esc(m.texto || 'Foto');
  if (m.tipo === 'local') return '📍 ' + esc(m.texto || 'Localização');
  return (m.data ? dataEvento(m.data).slice(0, 5) + ' · ' : '') + esc(m.texto);
}
$('#busca').addEventListener('input', () => desenharTela());
$('#lista').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-id]');
  if (li) abrirConversa(li.dataset.id);
});

/* ================= FOLHA (menus e formulários) ================= */
let aoFecharFolha = null;
function abrirFolha(html, aoFechar) {
  $('#folhaCorpo').innerHTML = html;
  $('#folha').hidden = false;
  $('#fundoFolha').hidden = false;
  aoFecharFolha = aoFechar || null;
  return $('#folhaCorpo');
}
function fecharFolha() {
  if ($('#folha').hidden) return false;
  $('#folha').hidden = true;
  $('#fundoFolha').hidden = true;
  $('#folhaCorpo').innerHTML = '';
  const f = aoFecharFolha; aoFecharFolha = null;
  if (f) f();
  return true;
}
$('#fundoFolha').addEventListener('click', fecharFolha);
// Menu de opções: [{ ic, txt, acao, perigo }]
function menu(titulo, opcoes) {
  const corpo = abrirFolha(`${titulo ? `<h3>${esc(titulo)}</h3>` : ''}<div class="opcoes">${opcoes.map((o, i) =>
    `<button data-i="${i}" class="${o.perigo ? 'perigo' : ''}"><span class="tile${o.foto ? ' foto' : ''}" ${o.foto ? `data-foto="${esc(o.foto)}"` : ''}>${ic(o.ic)}</span>${esc(o.txt)}</button>`).join('')}</div>`);
  for (const t of $$('.tile[data-foto]', corpo)) urlFoto(t.dataset.foto).then((u) => { if (u) t.innerHTML = `<img src="${u}" alt="">`; });
  $$('[data-i]', corpo).forEach((b) => b.addEventListener('click', () => {
    const o = opcoes[+b.dataset.i];
    fecharFolha();
    o.acao();
  }));
}
function confirmar(titulo, texto, botao = 'Apagar') {
  return new Promise((ok) => {
    let resp = false;
    const corpo = abrirFolha(`<h3>${esc(titulo)}</h3><p class="sub">${esc(texto)}</p>
      <div class="botoes"><button class="btn" data-n>Cancelar</button><button class="btn btn--perigo" data-s>${esc(botao)}</button></div>`, () => ok(resp));
    $('[data-n]', corpo).addEventListener('click', fecharFolha);
    $('[data-s]', corpo).addEventListener('click', () => { resp = true; fecharFolha(); });
  });
}

/* ---------- Escolher fotos (câmera ou galeria) ---------- */
let esperaArquivos = null;
function escolherFotos(deOnde) {
  return new Promise((ok) => {
    esperaArquivos = ok;
    const inp = deOnde === 'camera' ? $('#arqCamera') : $('#arqGaleria');
    inp.value = '';
    inp.click();
  });
}
for (const id of ['#arqCamera', '#arqGaleria']) {
  $(id).addEventListener('change', (e) => {
    const arqs = [...e.target.files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name));
    const f = esperaArquivos; esperaArquivos = null;
    if (f) f(arqs);
  });
}

/* ---------- Localização (GPS) ---------- */
// Pega o ponto onde a pessoa está agora. No APK usa o plugin do Capacitor (pede a permissão);
// no navegador usa navigator.geolocation.
async function pegarLocal() {
  const erroLegivel = (e) => {
    const t = String((e && (e.message || e.code)) || e || '').toLowerCase();
    if (e && e.code === 1 || /denied|permiss/.test(t)) return 'Permita a localização para o Clipper nas configurações do celular';
    if (/disabled|location services|not enabled|desativad|provider/.test(t)) return 'Ligue a localização (GPS) do celular e tente de novo';
    if (e && e.code === 3 || /timeout|tempo/.test(t)) return 'Não achei o sinal do GPS. Vá para um lugar aberto e tente de novo';
    return 'Não consegui pegar a localização';
  };
  try {
    let pos;
    if (GEO) {
      let p = await GEO.checkPermissions().catch(() => ({}));
      if (p.location !== 'granted' && p.coarseLocation !== 'granted') p = await GEO.requestPermissions().catch(() => ({}));
      if (p.location === 'denied' && p.coarseLocation !== 'granted') throw { code: 1 };
      pos = await GEO.getCurrentPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
    } else if (navigator.geolocation) {
      pos = await new Promise((ok, erro) => navigator.geolocation.getCurrentPosition(ok, erro, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
    } else throw new Error('sem gps');
    const k = pos.coords;
    return { lat: +k.latitude.toFixed(6), lng: +k.longitude.toFixed(6), prec: Math.round(k.accuracy || 0), quando: Date.now() };
  } catch (e) {
    console.error(e);
    throw new Error(erroLegivel(e));
  }
}
const textoLocal = (l) => `${l.lat.toFixed(5)}, ${l.lng.toFixed(5)}`;
const linkMapa = (l) => `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lng}`;
function abrirMapa(l, nome = '') {
  if (NATIVO) window.location.href = `geo:${l.lat},${l.lng}?q=${l.lat},${l.lng}(${encodeURIComponent(nome || 'Local')})`;
  else window.open(linkMapa(l), '_blank');
}
const soDigitos = (t) => String(t || '').replace(/\D/g, '');
function abrirLink(url) {
  if (NATIVO) window.location.href = url; else window.open(url, '_blank');
}
function ligar(tel) { window.location.href = 'tel:' + soDigitos(tel); }
function whats(tel) {
  let n = soDigitos(tel).replace(/^0+/, '');
  if (n.length <= 11) n = '55' + n; // número do Brasil sem o 55
  abrirLink('https://wa.me/' + n);
}
// Botão "Adicionar localização" usado nos formulários. Devolve { pegar() } com o valor escolhido.
function botaoLocal(el, inicial = null) {
  let local = inicial;
  const desenhar = (carregando = false) => {
    el.classList.toggle('ok', !!local);
    el.innerHTML = carregando
      ? `${ic('local')}<span>Pegando a localização…<small>Aguarde o GPS</small></span>`
      : local
        ? `${ic('local')}<span>Localização salva<small>${esc(textoLocal(local))}${local.prec ? ' · precisão ' + local.prec + ' m' : ''}</small></span><i class="x" data-tirar aria-label="Tirar">${ic('x')}</i>`
        : `${ic('local')}<span>Adicionar localização<small>Salva o ponto onde você está agora</small></span>`;
  };
  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-tirar]')) { local = null; desenhar(); return; }
    if (local) { abrirMapa(local); return; }
    desenhar(true);
    try { local = await pegarLocal(); vibrar(); } catch (err) { aviso(err.message); }
    desenhar();
  });
  desenhar();
  return { pegar: () => local };
}
async function adicionarLocalMsg(c, l, textoMsg = 'Localização') {
  const m = { id: novoId(), conversaId: c.id, tipo: 'local', local: l, texto: textoMsg, criada: Date.now() };
  await gravar('mensagens', m);
  return m;
}
async function salvarLocalAtual() {
  const c = atual;
  if (!c) return;
  aviso('Pegando a localização…');
  let l;
  try { l = await pegarLocal(); } catch (e) { aviso(e.message); return; }
  c.local = l;
  c.atualizada = Date.now();
  await adicionarLocalMsg(c, l);
  await gravar('conversas', limpa(c));
  vibrar();
  if (atual === c) await desenharConversa();
  aviso('Localização salva na conversa');
}

/* ---------- Nova conversa ---------- */
function novaConversa(arquivosIniciais = []) {
  let arquivos = [...arquivosIniciais];
  const corpo = abrirFolha(`
    <h3>Iniciar nova conversa</h3>
    <label class="campo"><span>Nome</span>
      <input id="ncTitulo" maxlength="80" autocomplete="off" enterkeyhint="next" placeholder="Ex.: Maria do Carmo, Terreno, Conta de luz"></label>
    <label class="campo"><span>Telefone</span>
      <input id="ncTel" type="tel" inputmode="tel" maxlength="20" autocomplete="off" enterkeyhint="done" placeholder="(68) 99999-9999"></label>
    <div class="bloco"><span>Localização</span><button type="button" class="btn-local" id="ncLocal"></button></div>
    <div class="bloco"><span>Imagem</span>
      <div class="zona-imagem">
        <div id="ncPrevia" class="previa"></div>
        <div class="escolher-foto">
          <button class="btn" data-de="camera">${ic('camera')}Tirar foto</button>
          <button class="btn" data-de="galeria">${ic('imagem')}Anexar imagem</button>
        </div>
      </div>
    </div>
    <label class="campo"><span>Informações (opcional)</span>
      <textarea id="ncInfo" rows="2" placeholder="Endereço, valor, observações…"></textarea></label>
    <div class="botoes"><button class="btn" data-cancelar>Cancelar</button><button class="btn btn--pri" data-criar>Criar</button></div>`);
  const loc = botaoLocal($('#ncLocal', corpo));
  const previa = $('#ncPrevia', corpo);
  const desenharPrevia = () => {
    previa.innerHTML = '';
    previa.hidden = !arquivos.length;
    arquivos.forEach((a, i) => {
      const u = URL.createObjectURL(a);
      const d = document.createElement('div');
      d.innerHTML = `<img src="${u}" alt=""><button aria-label="Tirar">${ic('x')}</button>`;
      $('button', d).addEventListener('click', () => { arquivos.splice(i, 1); desenharPrevia(); });
      previa.appendChild(d);
    });
  };
  desenharPrevia();
  $$('[data-de]', corpo).forEach((b) => b.addEventListener('click', async () => {
    const novos = await escolherFotos(b.dataset.de);
    if (novos.length) { arquivos.push(...novos); desenharPrevia(); }
  }));
  $('[data-cancelar]', corpo).addEventListener('click', fecharFolha);
  $('[data-criar]', corpo).addEventListener('click', async () => {
    const telefone = $('#ncTel', corpo).value.trim();
    const titulo = $('#ncTitulo', corpo).value.trim() || telefone || (arquivos.length ? 'Fotos de ' + nomeDia(Date.now()).toLowerCase() : '');
    if (!titulo) { $('#ncTitulo', corpo).focus(); aviso('Dê um nome para a conversa'); return; }
    const info = $('#ncInfo', corpo).value.trim();
    const local = loc.pegar();
    corpo.innerHTML = '<div class="carregando">Guardando…</div>';
    const agora = Date.now();
    const c = { id: novoId(), titulo, telefone, info, criada: agora, atualizada: agora, fixadas: [] };
    if (local) c.local = local;
    await gravar('conversas', c);
    await adicionarFotos(c, arquivos, '', true);
    if (local) { await adicionarLocalMsg(c, local); await gravar('conversas', limpa(c)); }
    fecharFolha();
    await recarregarConversas();
    desenharLista();
    abrirConversa(c.id);
  });
  if (!arquivos.length) setTimeout(() => $('#ncTitulo', corpo)?.focus(), 250);
}
$('#btnNova').addEventListener('click', () => (aba === 'conversas' ? novaConversa() : editarRegistro(aba)));

// Cria uma anotação-foto para cada arquivo; a primeira pode ir para o topo (fixada).
async function adicionarFotos(c, arquivos, legenda = '', fixarPrimeira = false, data = '') {
  let t = Date.now();
  let ok = 0;
  for (const [i, a] of arquivos.entries()) {
    try {
      const f = await guardarFoto(a);
      const m = { id: novoId(), conversaId: c.id, tipo: 'foto', fotoId: f.id, texto: i === 0 ? legenda : '', data: i === 0 ? data : '', criada: t++ };
      await gravar('mensagens', m);
      if (fixarPrimeira && i === 0) c.fixadas = [f.id, ...(c.fixadas || [])];
      if (!c.capa) c.capa = f.id;
      ok++;
    } catch (e) {
      console.error(e);
      aviso('Não consegui abrir uma das fotos');
    }
  }
  c.atualizada = Date.now();
  await gravar('conversas', limpa(c));
  return ok;
}
const limpa = (c) => { const { _ultima, _fotos, ...resto } = c; return resto; };

/* ================= CONVERSA ================= */
async function abrirConversa(id, { semHistorico = false, realce = null } = {}) {
  atual = await pegar('conversas', id);
  if (!atual) return;
  if (!semHistorico) history.pushState({ conversa: id }, '');
  $('#telaLista').hidden = true;
  $('#telaConversa').hidden = false;
  limparCompor();
  await desenharConversa();
  if (realce) {
    const el = $(`.msg[data-id="${realce}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('realce'); setTimeout(() => el.classList.remove('realce'), 1600); }
  }
}
function fecharConversa() {
  atual = null;
  $('#telaConversa').hidden = true;
  $('#telaLista').hidden = false;
  recarregarConversas().then(desenharLista);
}

async function desenharConversa(rolarFim = true) {
  const c = atual;
  msgsAtual = await mensagensDe(c.id);
  $('#cabTitulo').textContent = c.titulo;
  const nf = msgsAtual.filter((m) => m.tipo === 'foto').length, nt = msgsAtual.length - nf;
  $('#cabSub').textContent = [nt ? `${nt} anotaç${nt > 1 ? 'ões' : 'ão'}` : '', nf ? `${nf} foto${nf > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'toque para ver as informações';
  const cabFoto = $('#cabFoto');
  cabFoto.textContent = inicial(c.titulo);
  if (capa(c)) urlFoto(capa(c)).then((u) => { if (u && atual === c) cabFoto.innerHTML = `<img src="${u}" alt="">`; });

  // Informações da conversa
  const info = $('#infoCard');
  const chips = [];
  if (c.telefone) {
    chips.push(`<button data-acao="ligar">${ic('telefone')}<span>${esc(c.telefone)}</span></button>`);
    chips.push(`<button data-acao="whats">${ic('whats')}<span>WhatsApp</span></button>`);
  }
  if (c.local) chips.push(`<button data-acao="mapa">${ic('local')}<span>Ver no mapa</span></button>`);
  info.hidden = !c.info && !chips.length;
  info.innerHTML = (c.info ? `<button class="info-card__txt" data-acao="info">${ic('info')}<span>${esc(c.info)}</span></button>` : '')
    + (chips.length ? `<div class="contato">${chips.join('')}</div>` : '');

  await desenharFixadas();

  // Anotações, separadas por dia
  const box = $('#msgs');
  if (!msgsAtual.length) {
    box.innerHTML = `<div class="msgs__vazio">${ic('conversa')}<br>Escreva uma anotação embaixo ou toque na câmera para guardar uma foto ou print.<br><br>Para fixar uma foto no topo, toque nela e escolha <b>Fixar</b>.</div>`;
    return;
  }
  let dia = '';
  const partes = [];
  for (const m of msgsAtual) {
    const k = chaveDia(m.criada);
    if (k !== dia) { dia = k; partes.push(`<div class="dia vidro">${esc(nomeDia(m.criada))}</div>`); }
    partes.push(htmlMsg(m));
  }
  box.innerHTML = partes.join('');
  for (const img of $$('img[data-foto]', box)) urlFoto(img.dataset.foto).then((u) => { img.src = u; });
  if (rolarFim) requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}
function htmlMsg(m) {
  const fixada = m.tipo === 'foto' && (atual.fixadas || []).includes(m.fotoId);
  const chip = m.data ? `<div class="chip-data">${ic('data')}${esc(dataEvento(m.data))}</div>` : '';
  const pe = `<div class="msg__pe">${fixada ? `<span class="pino-msg">${ic('pino')}fixada</span>` : ''}${m.editada ? '<span>editada</span>' : ''}<span>${hora(m.criada)}</span></div>`;
  if (m.tipo === 'foto') {
    const prop = m.w && m.h ? `style="aspect-ratio:${m.w}/${m.h}"` : '';
    return `<div class="msg msg--foto" data-id="${m.id}"><img data-foto="${m.fotoId}" alt="Foto" ${prop}>${chip}${m.texto ? `<div class="msg__txt">${esc(m.texto)}</div>` : ''}${pe}</div>`;
  }
  if (m.tipo === 'local' && m.local) {
    return `<div class="msg msg--local" data-id="${m.id}"><div class="mapa-mini"><span class="pin">${ic('local')}</span><span><b>${esc(m.texto || 'Localização')}</b><small>${esc(textoLocal(m.local))}${m.local.prec ? ' · ±' + m.local.prec + ' m' : ''}</small><small>Toque para abrir no mapa</small></span></div>${chip}${pe}</div>`;
  }
  return `<div class="msg" data-id="${m.id}">${chip}<div class="msg__txt">${esc(m.texto)}</div>${pe}</div>`;
}

async function desenharFixadas() {
  const c = atual;
  const ids = (c.fixadas || []).filter(Boolean);
  const caixa = $('#fixadas'), mini = $('#fixadasMini');
  if (!ids.length) { caixa.hidden = true; mini.hidden = true; return; }
  const recolhida = !!c.recolhida;
  caixa.hidden = recolhida;
  mini.hidden = !recolhida;
  const legendaDe = (fid) => (msgsAtual.find((m) => m.fotoId === fid) || {}).texto || '';
  $('#fixadasConta').textContent = ids.length > 1 ? `${ids.length} fixadas` : 'Fixada';
  $('#fixadasPontos').innerHTML = ids.length > 1 ? ids.map((_, k) => `<i class="${k ? '' : 'on'}"></i>`).join('') : '';
  const trilho = $('#fixadasTrilho');
  trilho.innerHTML = ids.map((fid) => `<div class="fixada" data-foto="${fid}"><div class="fixada__fundo"></div><img alt="Foto fixada">${legendaDe(fid) ? `<div class="fixada__leg">${esc(legendaDe(fid))}</div>` : ''}</div>`).join('');
  for (const d of $$('.fixada', trilho)) urlFoto(d.dataset.foto, false).then((u) => { $('img', d).src = u; $('.fixada__fundo', d).style.backgroundImage = `url(${u})`; });
  const u0 = await urlFoto(ids[0]);
  mini.innerHTML = `<img src="${u0}" alt=""><span><b>${ids.length > 1 ? ids.length + ' fotos fixadas' : 'Foto fixada'}</b><br>toque para mostrar</span>${ic('expandir')}`;
}
$('#fixadasTrilho').addEventListener('scroll', (e) => {
  const t = e.target, k = Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
  $$('#fixadasPontos i').forEach((p, i) => p.classList.toggle('on', i === k));
}, { passive: true });
$('#fixadasTrilho').addEventListener('click', (e) => {
  const d = e.target.closest('.fixada');
  if (!d) return;
  const m = msgsAtual.find((x) => x.fotoId === d.dataset.foto);
  if (m) abrirVisor(m);
});
$('#btnRecolher').addEventListener('click', async () => { atual.recolhida = true; await gravar('conversas', limpa(atual)); desenharFixadas(); });
$('#fixadasMini').addEventListener('click', async () => { atual.recolhida = false; await gravar('conversas', limpa(atual)); desenharFixadas(); });

$('#btnVoltar').addEventListener('click', () => voltar());
$('#cabConversa').addEventListener('click', () => editarInfo());
$('#infoCard').addEventListener('click', (e) => {
  const b = e.target.closest('[data-acao]');
  if (!b || !atual) return;
  const a = b.dataset.acao;
  if (a === 'ligar') ligar(atual.telefone);
  else if (a === 'whats') whats(atual.telefone);
  else if (a === 'mapa') abrirMapa(atual.local, atual.titulo);
  else editarInfo();
});

function editarInfo() {
  const c = atual;
  const corpo = abrirFolha(`
    <h3>Informações da conversa</h3>
    <label class="campo"><span>Nome</span><input id="eiTitulo" maxlength="80" value="${esc(c.titulo)}"></label>
    <label class="campo"><span>Telefone</span><input id="eiTel" type="tel" inputmode="tel" maxlength="20" value="${esc(c.telefone || '')}" placeholder="(68) 99999-9999"></label>
    <div class="bloco"><span>Localização</span><button type="button" class="btn-local" id="eiLocal"></button></div>
    <label class="campo"><span>Informações (aparecem no topo da conversa)</span>
      <textarea id="eiInfo" rows="4" placeholder="Endereço, valor, observações…">${esc(c.info || '')}</textarea></label>
    <p class="sub">Criada em ${esc(nomeDia(c.criada))} às ${hora(c.criada)}.</p>
    <div class="botoes"><button class="btn" data-cancelar>Cancelar</button><button class="btn btn--pri" data-salvar>Salvar</button></div>`);
  const loc = botaoLocal($('#eiLocal', corpo), c.local || null);
  $('[data-cancelar]', corpo).addEventListener('click', fecharFolha);
  $('[data-salvar]', corpo).addEventListener('click', async () => {
    c.titulo = $('#eiTitulo', corpo).value.trim() || c.titulo;
    c.telefone = $('#eiTel', corpo).value.trim();
    c.info = $('#eiInfo', corpo).value.trim();
    const l = loc.pegar();
    if (l && (!c.local || l.quando !== c.local.quando)) await adicionarLocalMsg(c, l);
    if (l) c.local = l; else delete c.local;
    c.atualizada = Date.now();
    await gravar('conversas', limpa(c));
    fecharFolha();
    desenharConversa(false);
  });
}

$('#btnMenuConversa').addEventListener('click', () => {
  const c = atual;
  menu(c.titulo, [
    { ic: 'info', txt: 'Nome, telefone e informações', acao: editarInfo },
    { ic: 'imagem', txt: 'Adicionar fotos da galeria', acao: () => anexar('galeria') },
    { ic: 'local', txt: 'Salvar minha localização atual', acao: salvarLocalAtual },
    { ic: 'enviar', txt: 'Enviar as anotações (texto)', acao: () => compartilharTexto(textoDaConversa(c)) },
    { ic: 'lixo', txt: 'Apagar conversa', perigo: true, acao: apagarConversa },
  ]);
});
function textoDaConversa(c) {
  const linhas = [`📌 ${c.titulo}`];
  if (c.telefone) linhas.push(`📞 ${c.telefone}`);
  if (c.local) linhas.push(`📍 ${linkMapa(c.local)}`);
  if (c.info) linhas.push(c.info);
  let dia = '';
  for (const m of msgsAtual) {
    const k = chaveDia(m.criada);
    if (k !== dia) { dia = k; linhas.push('', `— ${nomeDia(m.criada)} —`); }
    const pre = m.tipo === 'foto' ? '📷 ' : m.tipo === 'local' ? '📍 ' : '';
    const extra = m.tipo === 'local' && m.local ? ' ' + linkMapa(m.local) : '';
    linhas.push(`${hora(m.criada)} ${pre}${m.data ? '[📅 ' + dataEvento(m.data) + '] ' : ''}${m.texto || (m.tipo === 'foto' ? 'Foto' : '')}${extra}`);
  }
  return linhas.join('\n');
}
async function apagarConversa() {
  const c = atual;
  if (!(await confirmar('Apagar conversa?', `"${c.titulo}" e todas as fotos e anotações dela serão apagadas deste celular.`))) return;
  for (const m of await mensagensDe(c.id)) {
    if (m.fotoId) { await apagar('fotos', m.fotoId); soltarUrls(m.fotoId); }
    await apagar('mensagens', m.id);
  }
  await apagar('conversas', c.id);
  aviso('Conversa apagada');
  voltar();
}

/* ---------- Escrever anotação ---------- */
const texto = $('#texto');
function ajustarAltura() { texto.style.height = 'auto'; texto.style.height = Math.min(texto.scrollHeight, 140) + 'px'; }
texto.addEventListener('input', ajustarAltura);
function limparCompor() {
  texto.value = ''; ajustarAltura();
  dataEscolhida = ''; editando = null;
  $('#comporData').hidden = true;
  $('#comporAviso').hidden = true;
}
function mostrarData() {
  $('#comporData').hidden = !dataEscolhida;
  if (dataEscolhida) $('#comporDataTxt').textContent = dataEvento(dataEscolhida);
}
$('#comporDataX').addEventListener('click', () => { dataEscolhida = ''; mostrarData(); });
$('#comporAvisoX').addEventListener('click', limparCompor);

function abrirCalendario(valor = '') {
  const inp = $('#inData');
  inp.value = valor || chaveDia(Date.now());
  try { inp.showPicker(); } catch { inp.focus(); inp.click(); }
}
$('#btnData').addEventListener('click', () => { paraDataDe = null; abrirCalendario(dataEscolhida); });
$('#inData').addEventListener('change', async (e) => {
  const v = e.target.value;
  if (paraDataDe) {
    const m = paraDataDe; paraDataDe = null;
    m.data = v || ''; m.editada = true;
    await gravar('mensagens', m);
    desenharConversa(false);
    return;
  }
  dataEscolhida = v || '';
  mostrarData();
  texto.focus();
});

async function enviar() {
  const t = texto.value.trim();
  if (editando) {
    const m = editando;
    if (!t && m.tipo === 'texto') { aviso('A anotação está vazia'); return; }
    m.texto = t || (m.tipo === 'local' ? 'Localização' : ''); m.data = dataEscolhida; m.editada = true;
    await gravar('mensagens', m);
    limparCompor();
    await desenharConversa(false);
    return;
  }
  if (!t) { if (dataEscolhida) aviso('Escreva o que acontece nessa data'); else texto.focus(); return; }
  const m = { id: novoId(), conversaId: atual.id, tipo: 'texto', texto: t, data: dataEscolhida, criada: Date.now() };
  await gravar('mensagens', m);
  atual.atualizada = Date.now();
  await gravar('conversas', limpa(atual));
  limparCompor();
  texto.focus();
  vibrar();
  await desenharConversa();
}
$('#btnEnviar').addEventListener('click', enviar);
// Ao tocar em enviar, o teclado não deve fechar.
$('#btnEnviar').addEventListener('mousedown', (e) => e.preventDefault());

/* ---------- Anexar foto ---------- */
$('#btnAnexar').addEventListener('click', () => {
  menu('Adicionar', [
    { ic: 'camera', txt: 'Tirar foto', acao: () => anexar('camera') },
    { ic: 'imagem', txt: 'Galeria ou print', acao: () => anexar('galeria') },
    { ic: 'local', txt: 'Localização atual', acao: salvarLocalAtual },
  ]);
});
async function anexar(deOnde, prontos = null) {
  const arqs = prontos || await escolherFotos(deOnde);
  if (!arqs.length || !atual) return;
  const c = atual;
  const nenhumaFixada = !(c.fixadas || []).length;
  const corpo = abrirFolha(`
    <h3>${arqs.length > 1 ? arqs.length + ' fotos' : 'Foto'}</h3>
    <div class="previa">${arqs.map(() => '<div><img alt=""></div>').join('')}</div>
    <label class="campo"><span>Legenda / anotação da foto</span>
      <textarea id="afLeg" rows="2" placeholder="O que é esta foto?">${esc(texto.value.trim())}</textarea></label>
    <label class="marcar">${ic('pino')}<span>Fixar no topo da conversa</span><input type="checkbox" id="afFixar" ${nenhumaFixada ? 'checked' : ''}></label>
    ${dataEscolhida ? `<p class="sub"><span class="chip-data">${ic('data')}${esc(dataEvento(dataEscolhida))}</span></p>` : ''}
    <div class="botoes"><button class="btn" data-cancelar>Cancelar</button><button class="btn btn--pri" data-ok>Guardar</button></div>`);
  $$('.previa img', corpo).forEach((img, i) => { img.src = URL.createObjectURL(arqs[i]); });
  $('[data-cancelar]', corpo).addEventListener('click', fecharFolha);
  $('[data-ok]', corpo).addEventListener('click', async () => {
    const leg = $('#afLeg', corpo).value.trim();
    const fixar = $('#afFixar', corpo).checked;
    corpo.innerHTML = '<div class="carregando">Guardando…</div>';
    const n = await adicionarFotos(c, arqs, leg, fixar, dataEscolhida);
    fecharFolha();
    limparCompor();
    if (atual === c) await desenharConversa();
    if (n) aviso(n > 1 ? `${n} fotos guardadas` : fixar ? 'Foto guardada e fixada' : 'Foto guardada');
  });
}

/* ---------- Tocar / segurar uma anotação ---------- */
const box = $('#msgs');
let segurar = null;
box.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.msg');
  if (!el) return;
  const x = e.clientX, y = e.clientY;
  segurar = { el, x, y, t: setTimeout(() => { segurar.feito = true; vibrar(); opcoesMsg(el.dataset.id); }, 480) };
});
const cancelarSegurar = (e) => {
  if (!segurar) return;
  if (e && e.type === 'pointermove' && Math.hypot(e.clientX - segurar.x, e.clientY - segurar.y) < 10) return;
  clearTimeout(segurar.t);
  if (e && e.type !== 'pointermove') setTimeout(() => { segurar = null; }, 0);
  else segurar = null;
};
box.addEventListener('pointermove', cancelarSegurar);
box.addEventListener('pointerup', cancelarSegurar);
box.addEventListener('pointercancel', cancelarSegurar);
box.addEventListener('contextmenu', (e) => e.preventDefault());
box.addEventListener('click', (e) => {
  const el = e.target.closest('.msg');
  if (!el) return;
  if (segurar && segurar.feito) return;
  const m = msgsAtual.find((x) => x.id === el.dataset.id);
  if (!m) return;
  if (m.tipo === 'foto' && e.target.tagName === 'IMG') abrirVisor(m);
  else if (m.tipo === 'local' && e.target.closest('.mapa-mini')) abrirMapa(m.local, atual.titulo);
  else opcoesMsg(m.id);
});

function opcoesMsg(id) {
  const m = msgsAtual.find((x) => x.id === id);
  if (!m) return;
  const foto = m.tipo === 'foto';
  const fixada = foto && (atual.fixadas || []).includes(m.fotoId);
  const ops = [];
  if (foto) ops.push({ ic: 'ver', txt: 'Ver foto', acao: () => abrirVisor(m) });
  if (foto) ops.push({ ic: 'pino', txt: fixada ? 'Tirar do topo' : 'Fixar no topo', acao: () => alternarFixada(m) });
  const local = m.tipo === 'local' && m.local;
  if (local) {
    ops.push({ ic: 'local', txt: 'Abrir no mapa', acao: () => abrirMapa(m.local, atual.titulo) });
    ops.push({ ic: 'enviar', txt: 'Enviar a localização', acao: () => compartilharTexto(`📍 ${atual.titulo}\n${linkMapa(m.local)}`) });
    ops.push({ ic: 'copiar', txt: 'Copiar link do mapa', acao: () => copiar(linkMapa(m.local)) });
  }
  ops.push({ ic: 'editar', txt: foto ? 'Editar legenda' : local ? 'Editar o nome do local' : 'Editar', acao: () => editarMsg(m) });
  ops.push({ ic: 'data', txt: m.data ? 'Mudar a data' : 'Pôr uma data', acao: () => { paraDataDe = m; abrirCalendario(m.data); } });
  if (m.data) ops.push({ ic: 'semdata', txt: 'Tirar a data', acao: async () => { m.data = ''; await gravar('mensagens', m); desenharConversa(false); } });
  if (m.texto && !local) ops.push({ ic: 'copiar', txt: 'Copiar texto', acao: () => copiar(m.texto) });
  if (!local) ops.push({ ic: 'enviar', txt: 'Enviar', acao: () => (foto ? compartilharFoto(m) : compartilharTexto(m.texto)) });
  ops.push({ ic: 'lixo', txt: 'Apagar', perigo: true, acao: () => apagarMsg(m) });
  menu(`${nomeDia(m.criada)}, ${hora(m.criada)}`, ops);
}
function editarMsg(m) {
  editando = m;
  texto.value = m.texto || '';
  dataEscolhida = m.data || '';
  mostrarData();
  $('#comporAvisoTxt').textContent = m.tipo === 'foto' ? 'Editando a legenda da foto' : m.tipo === 'local' ? 'Editando o nome do local' : 'Editando a anotação';
  $('#comporAviso').hidden = false;
  ajustarAltura();
  texto.focus();
}
async function alternarFixada(m) {
  const c = atual;
  const f = c.fixadas || [];
  if (f.includes(m.fotoId)) { c.fixadas = f.filter((x) => x !== m.fotoId); aviso('Saiu do topo'); }
  else { c.fixadas = [m.fotoId, ...f]; c.recolhida = false; aviso('Fixada no topo'); }
  await gravar('conversas', limpa(c));
  await desenharConversa(false);
  $('#fixadasTrilho').scrollLeft = 0;
}
async function apagarMsg(m) {
  if (!(await confirmar(m.tipo === 'foto' ? 'Apagar foto?' : 'Apagar anotação?', 'Isso não pode ser desfeito.'))) return;
  await apagar('mensagens', m.id);
  if (m.fotoId) {
    await apagar('fotos', m.fotoId);
    soltarUrls(m.fotoId);
    atual.fixadas = (atual.fixadas || []).filter((x) => x !== m.fotoId);
    if (atual.capa === m.fotoId) atual.capa = (msgsAtual.find((x) => x.fotoId && x.id !== m.id) || {}).fotoId || '';
    await gravar('conversas', limpa(atual));
  }
  fecharVisor();
  await desenharConversa(false);
  aviso('Apagado');
}
async function copiar(t) {
  try { await navigator.clipboard.writeText(t); aviso('Texto copiado'); } catch { aviso('Não deu para copiar'); }
}

/* ---------- Enviar para outros apps ---------- */
async function compartilharTexto(t) {
  try {
    if (SHARE) { await SHARE.share({ text: t, dialogTitle: 'Enviar' }); return; }
    if (navigator.share) { await navigator.share({ text: t }); return; }
  } catch { return; }
  copiar(t);
}
async function compartilharFoto(m) {
  const f = await pegar('fotos', m.fotoId);
  if (!f) return;
  const ext = f.tipo === 'image/png' ? 'png' : 'jpg';
  const nome = `clipper-${chaveDia(m.criada)}-${m.id.slice(-4)}.${ext}`;
  try {
    if (SHARE && FS) {
      const r = await FS.writeFile({ path: nome, data: await blobParaBase64(f.blob), directory: 'CACHE' });
      await SHARE.share({ files: [r.uri], text: m.texto || undefined, dialogTitle: 'Enviar foto' });
      return;
    }
    const arq = new File([f.blob], nome, { type: f.tipo });
    if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], text: m.texto || undefined }); return; }
    baixar(f.blob, nome);
  } catch (e) {
    if (!/cancel/i.test(String(e && e.message))) console.warn(e);
  }
}
function baixar(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ================= VISOR (tela cheia com zoom) ================= */
let visorMsg = null;
const vz = { s: 1, x: 0, y: 0 };
const pontos = new Map();
let gesto = null, ultimoToque = 0, moveu = false;
let ignorarPop = false; // o próximo "voltar" do histórico foi feito pelo próprio app
async function abrirVisor(m, urlPronta = '') {
  visorMsg = m;
  const v = $('#visor');
  const img = $('#visorImg');
  if (urlPronta) img.src = urlPronta;          // foto escolhida agora, ainda não guardada
  else {
    img.src = await urlFoto(m.fotoId);           // miniatura na hora…
    urlFoto(m.fotoId, false).then((u) => { if (visorMsg === m) img.src = u; }); // …e a foto inteira em seguida
  }
  $('#visorCompartilhar').hidden = !m.fotoId;
  $('.visor__acoes').hidden = !!m.soVer && !m.fotoId;
  v.hidden = false;
  v.classList.remove('limpo');
  zoomReset();
  atualizarVisor();
  history.pushState({ visor: 1 }, '');
}
function atualizarVisor() {
  const m = visorMsg;
  // Comprovante das abas (Pagas adiantadas…): só ver e enviar.
  for (const id of ['#visorFixar', '#visorLegendaBtn', '#visorApagar']) $(id).hidden = !!m.soVer;
  if (m.soVer) {
    $('#visorInfo').textContent = m.titulo;
    $('#visorLegenda').hidden = !m.texto;
    $('#visorLegenda').textContent = m.texto || '';
    return;
  }
  const fixada = (atual.fixadas || []).includes(m.fotoId);
  $('#visorInfo').textContent = `${nomeDia(m.criada)}, ${hora(m.criada)}${m.data ? ' · ' + dataEvento(m.data) : ''}`;
  $('#visorLegenda').hidden = !m.texto;
  $('#visorLegenda').textContent = m.texto || '';
  $('#visorFixar').innerHTML = `${ic('pino')}<span>${fixada ? 'Desafixar' : 'Fixar'}</span>`;
  $('#visorFixar').classList.toggle('on', fixada);
}
function fecharVisor(semHistorico = false) {
  if ($('#visor').hidden) return false;
  $('#visor').hidden = true;
  visorMsg = null;
  if (!semHistorico && history.state && history.state.visor) { ignorarPop = true; history.back(); }
  return true;
}
function zoomReset() { vz.s = 1; vz.x = 0; vz.y = 0; aplicarZoom(); }
function aplicarZoom() { $('#visorImg').style.transform = `translate(${vz.x}px, ${vz.y}px) scale(${vz.s})`; }
// O zoom acontece em volta do ponto (px, py), em coordenadas do palco.
function zoomEm(px, py, novo) {
  const img = $('#visorImg');
  const r0 = img.getBoundingClientRect();
  const palco = $('#visorPalco').getBoundingClientRect();
  novo = Math.max(1, Math.min(8, novo));
  // ponto relativo à imagem antes
  const ix = (px + palco.left - r0.left) / vz.s, iy = (py + palco.top - r0.top) / vz.s;
  const base = { l: r0.left - palco.left - vz.x, t: r0.top - palco.top - vz.y };
  vz.s = novo;
  vz.x = px - base.l - ix * novo;
  vz.y = py - base.t - iy * novo;
  if (novo === 1) { vz.x = 0; vz.y = 0; }
  aplicarZoom();
}
const palcoEl = $('#visorPalco');
palcoEl.addEventListener('pointerdown', (e) => {
  palcoEl.setPointerCapture(e.pointerId);
  pontos.set(e.pointerId, { x: e.clientX, y: e.clientY });
  moveu = false;
  if (pontos.size === 2) {
    const [a, b] = [...pontos.values()];
    const pr = palcoEl.getBoundingClientRect();
    gesto = { d: Math.hypot(a.x - b.x, a.y - b.y), s: vz.s, cx: (a.x + b.x) / 2 - pr.left, cy: (a.y + b.y) / 2 - pr.top };
  } else gesto = null;
});
palcoEl.addEventListener('pointermove', (e) => {
  const p = pontos.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) moveu = true;
  p.x = e.clientX; p.y = e.clientY;
  if (pontos.size === 2 && gesto) {
    const [a, b] = [...pontos.values()];
    zoomEm(gesto.cx, gesto.cy, gesto.s * Math.hypot(a.x - b.x, a.y - b.y) / gesto.d);
  } else if (pontos.size === 1 && vz.s > 1) {
    vz.x += dx; vz.y += dy; aplicarZoom();
  }
});
function soltarPonto(e) {
  if (!pontos.has(e.pointerId)) return;
  pontos.delete(e.pointerId);
  if (pontos.size < 2) gesto = null;
  if (pontos.size === 0 && !moveu) {
    const agora = Date.now();
    if (agora - ultimoToque < 300) {      // dois toques: zoom 2,5× ou volta
      const pr = palcoEl.getBoundingClientRect();
      zoomEm(e.clientX - pr.left, e.clientY - pr.top, vz.s > 1 ? 1 : 2.5);
      ultimoToque = 0;
    } else {
      ultimoToque = agora;
      setTimeout(() => { if (ultimoToque === agora) $('#visor').classList.toggle('limpo'); }, 300);
    }
  }
}
palcoEl.addEventListener('pointerup', soltarPonto);
palcoEl.addEventListener('pointercancel', soltarPonto);
palcoEl.addEventListener('wheel', (e) => {
  e.preventDefault();
  const pr = palcoEl.getBoundingClientRect();
  zoomEm(e.clientX - pr.left, e.clientY - pr.top, vz.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
}, { passive: false });
$('#visorFechar').addEventListener('click', () => fecharVisor());
$('#visorFixar').addEventListener('click', async () => { await alternarFixada(visorMsg); atualizarVisor(); });
$('#visorCompartilhar').addEventListener('click', () => compartilharFoto(visorMsg));
$('#visorApagar').addEventListener('click', () => apagarMsg(visorMsg));
$('#visorLegendaBtn').addEventListener('click', () => {
  const m = visorMsg;
  const corpo = abrirFolha(`<h3>Legenda da foto</h3>
    <label class="campo"><textarea id="vlTxt" rows="3" placeholder="O que é esta foto?">${esc(m.texto || '')}</textarea></label>
    <div class="botoes"><button class="btn" data-cancelar>Cancelar</button><button class="btn btn--pri" data-ok>Salvar</button></div>`);
  setTimeout(() => $('#vlTxt', corpo)?.focus(), 200);
  $('[data-cancelar]', corpo).addEventListener('click', fecharFolha);
  $('[data-ok]', corpo).addEventListener('click', async () => {
    m.texto = $('#vlTxt', corpo).value.trim(); m.editada = true;
    await gravar('mensagens', m);
    fecharFolha();
    atualizarVisor();
    desenharConversa(false);
  });
});

/* ================= Voltar (botão do Android e do navegador) ================= */
function voltar() {
  if (!$('#visor').hidden) { fecharVisor(); return true; }
  if (fecharFolha()) return true;
  if (editando) { limparCompor(); return true; }
  if (atual) {
    if (history.state && history.state.conversa) history.back();
    else fecharConversa();
    return true;
  }
  return false;
}
window.addEventListener('popstate', () => {
  if (ignorarPop) { ignorarPop = false; return; }
  if (!$('#visor').hidden) { fecharVisor(true); return; }
  if (fecharFolha()) { if (atual) history.pushState({ conversa: atual.id }, ''); return; }
  if (atual) fecharConversa();
});
if (APP) {
  APP.addListener('backButton', () => {
    if (!voltar()) APP.exitApp();
  });
}

/* ================= Menu da lista: cópia de segurança ================= */
$('#btnMenuLista').addEventListener('click', () => {
  menu('Clipper', [
    { ic: 'salvar', txt: 'Salvar cópia de segurança', acao: salvarBackup },
    { ic: 'restaurar', txt: 'Restaurar cópia de segurança', acao: () => { $('#arqBackup').value = ''; $('#arqBackup').click(); } },
    { ic: 'ajuda', txt: 'Como usar', acao: comoUsar },
    ...(NATIVO ? [{ ic: 'restaurar', txt: `Procurar atualização (versão ${versaoAtual() || '—'})`, acao: () => verificarAtualizacao(true) }] : []),
  ]);
});
function comoUsar() {
  const corpo = abrirFolha(`<h3>Como usar</h3>
    <ul class="ajuda">
      <li><span class="tile">${ic('novo')}</span><span><b>Nova</b> cria uma conversa (ex.: "Conta de luz", "Terreno do sítio").</span></li>
      <li><span class="tile">${ic('pino')}</span><span>A primeira foto ou print fica <b>fixada no topo</b>. Toque numa foto para fixar outras.</span></li>
      <li><span class="tile">${ic('data')}</span><span>Escreva anotações embaixo. O <b>calendário</b> põe uma data (vencimento, consulta, entrega…).</span></li>
      <li><span class="tile">${ic('editar')}</span><span>Toque numa anotação para editar, pôr data, copiar, enviar ou apagar.</span></li>
      <li><span class="tile">${ic('enviar')}</span><span>Em qualquer foto ou print, toque em <b>Compartilhar → Clipper</b> para guardar direto.</span></li>
      <li><span class="tile">${ic('relogio')}</span><span>Nas abas <b>Pagas adiantadas</b>, <b>Pepinos pagos</b> e <b>Brindes</b>, anote nome, data e valor. O total aparece no topo.</span></li>
      <li><span class="tile">${ic('salvar')}</span><span>Tudo fica neste celular. Use <b>Salvar cópia de segurança</b> e guarde no Drive ou WhatsApp.</span></li>
    </ul>
    <div class="botoes"><button class="btn btn--pri" data-ok>Entendi</button></div>`);
  $('[data-ok]', corpo).addEventListener('click', fecharFolha);
}
async function salvarBackup() {
  aviso('Preparando a cópia…');
  try {
    const fotos = [];
    for (const f of await todos('fotos')) fotos.push({ id: f.id, tipo: f.tipo, w: f.w, h: f.h, dados: await blobParaBase64(f.blob) });
    const dados = { app: 'fotonota', versao: 1, salvoEm: new Date().toISOString(), conversas: (await todos('conversas')).map(limpa), mensagens: await todos('mensagens'), registros: await todos('registros'), fotos };
    const json = JSON.stringify(dados);
    const nome = `clipper-backup-${chaveDia(Date.now())}.json`;
    if (SHARE && FS) {
      const r = await FS.writeFile({ path: nome, data: json, directory: 'CACHE', encoding: 'utf8' });
      await SHARE.share({ files: [r.uri], dialogTitle: 'Guardar a cópia (Drive, WhatsApp…)' });
    } else baixar(new Blob([json], { type: 'application/json' }), nome);
  } catch (e) {
    if (!/cancel/i.test(String(e && e.message))) { console.error(e); aviso('Não deu para salvar a cópia'); }
  }
}
$('#arqBackup').addEventListener('change', async (e) => {
  const arq = e.target.files[0];
  if (!arq) return;
  aviso('Restaurando…');
  try {
    const d = JSON.parse(await arq.text());
    if (d.app !== 'fotonota') throw new Error('arquivo errado');
    let novas = 0;
    for (const f of d.fotos || []) {
      if (await pegar('fotos', f.id)) continue;
      const blob = dataUrlParaBlob(`data:${f.tipo};base64,${f.dados}`);
      const mini = await reduzir(await carregarImagem(blob), 640, 'image/jpeg', 0.8);
      await gravar('fotos', { id: f.id, blob, tipo: f.tipo, w: f.w, h: f.h, mini: mini.blob });
    }
    for (const m of d.mensagens || []) if (!(await pegar('mensagens', m.id))) await gravar('mensagens', m);
    for (const c of d.conversas || []) if (!(await pegar('conversas', c.id))) { await gravar('conversas', c); novas++; }
    for (const r of d.registros || []) if (!(await pegar('registros', r.id))) { await gravar('registros', r); novas++; }
    await recarregarConversas();
    desenharTela();
    aviso(novas ? `${novas} ite${novas > 1 ? 'ns restaurados' : 'm restaurado'}` : 'Tudo já estava no celular');
  } catch (err) {
    console.error(err);
    aviso('Esse arquivo não é uma cópia do Clipper');
  }
});

/* ================= SEÇÕES: Pagas adiantadas, Pepinos pagos, Brindes ================= */
const SECOES = {
  adiantadas: { nome: 'Pagas adiantadas', ic: 'relogio', vazio: 'Nenhuma nota paga adiantada ainda.' },
  pepinos: { nome: 'Pepinos pagos', ic: 'pago', vazio: 'Nenhum pepino pago ainda.' },
  brindes: { nome: 'Brindes', ic: 'brinde', vazio: 'Nenhum brinde ainda.' },
};
let aba = 'conversas';
try { const a = localStorage.getItem('clipper.aba'); if (a === 'conversas' || SECOES[a]) aba = a; } catch { /* ok */ }
const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dinheiro = (v) => reais.format(v || 0);
// "1.234,56", "150", "R$ 80,5" → número
function lerValor(t) {
  let v = String(t || '').replace(/[^\d,.-]/g, '');
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '');
  const n = parseFloat(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
const valorCampo = (n) => (n ? n.toFixed(2).replace('.', ',') : '');

function mostrarAba(nova) {
  aba = nova;
  try { localStorage.setItem('clipper.aba', nova); } catch { /* ok */ }
  for (const b of $$('#abas button')) {
    b.classList.toggle('on', b.dataset.aba === nova);
    b.setAttribute('aria-selected', b.dataset.aba === nova);
    if (b.dataset.aba === nova) b.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  const conv = nova === 'conversas';
  $('#lista').hidden = !conv;
  $('#painelRegistros').hidden = conv;
  $('#busca').placeholder = conv ? 'Procurar em tudo' : 'Procurar por nome';
  $('#btnNova span').textContent = conv ? 'Nova' : 'Adicionar';
  $('#rolagemLista').scrollTop = 0;
  desenharTela();
}
$('#abas').addEventListener('click', (e) => {
  const b = e.target.closest('[data-aba]');
  if (b && b.dataset.aba !== aba) { vibrar(); mostrarAba(b.dataset.aba); }
});
function desenharTela() { return aba === 'conversas' ? desenharLista() : desenharRegistros(); }

async function desenharRegistros() {
  const sec = SECOES[aba];
  if (!sec) return;
  $('#vazio').hidden = true;
  const termo = semAcento($('#busca').value.trim());
  const todosReg = (await todos('registros')).filter((r) => r.secao === aba);
  const lista = todosReg
    .filter((r) => !termo || semAcento(r.nome + ' ' + (r.obs || '')).includes(termo))
    .sort((a, b) => (b.data || '').localeCompare(a.data || '') || b.criada - a.criada);
  const soma = (l) => l.reduce((t, r) => t + (r.valor || 0), 0);
  $('#totalRegistros').innerHTML = `
    <span class="total__ic">${ic(sec.ic)}</span>
    <span class="total__txt"><small>${termo ? 'Total encontrado' : 'Total em ' + esc(sec.nome.toLowerCase())}</small>
      <b>${dinheiro(soma(lista))}</b><span>${lista.length} registro${lista.length === 1 ? '' : 's'}</span></span>`;
  const box = $('#registros');
  if (!lista.length) {
    box.innerHTML = `<div class="vazio-sec">${ic(sec.ic)}${termo ? 'Nada encontrado.' : `${esc(sec.vazio)}<br>Toque em <b>Adicionar</b> para pôr nome, data e valor.`}</div>`;
    return;
  }
  // Agrupa por mês, com o total de cada mês.
  const meses = new Map();
  for (const r of lista) {
    const k = (r.data || '').slice(0, 7);
    if (!meses.has(k)) meses.set(k, []);
    meses.get(k).push(r);
  }
  let n = 0;
  const partes = [];
  for (const [k, regs] of meses) {
    const [a, m] = k.split('-').map(Number);
    partes.push(`<div class="mes"><span>${k ? `${MESES[m - 1][0].toUpperCase() + MESES[m - 1].slice(1)} de ${a}` : 'Sem data'}</span><b>${dinheiro(soma(regs))}</b></div>`);
    for (const r of regs) {
      const [, mm, dd] = (r.data || '--').split('-');
      partes.push(`<button class="reg" data-id="${r.id}" style="animation-delay:${Math.min(n++, 12) * 30}ms">
        <span class="reg__data${r.fotoId ? ' foto' : ''}" ${r.fotoId ? `data-foto="${r.fotoId}"` : ''}><b>${dd || '–'}</b><small>${mm ? MESES[+mm - 1].slice(0, 3) : ''}</small></span>
        <span class="reg__meio"><b>${esc(r.nome)}</b><small>${r.data ? esc(dataEvento(r.data)) : 'Sem data'}${r.obs ? ' · ' + esc(r.obs) : ''}</small></span>
        <span class="reg__valor">${dinheiro(r.valor)}</span>
      </button>`);
    }
  }
  box.innerHTML = partes.join('');
  for (const el of $$('.reg__data[data-foto]', box)) urlFoto(el.dataset.foto).then((u) => { if (u) el.insertAdjacentHTML('afterbegin', `<img src="${u}" alt="">`); });
}
$('#registros').addEventListener('click', async (e) => {
  const b = e.target.closest('.reg');
  if (!b) return;
  const r = await pegar('registros', b.dataset.id);
  if (!r) return;
  if (e.target.closest('.reg__data.foto')) verComprovante(r);   // tocar na foto abre o comprovante
  else editarRegistro(r.secao, r);
});

// Comprovante em tela cheia (com zoom), por cima do formulário ou da lista.
function verComprovante(r) {
  if (!r.fotoId) return;
  abrirVisor({ soVer: true, id: r.id, fotoId: r.fotoId, criada: r.criada || Date.now(),
    titulo: `${r.nome || 'Comprovante'}${r.data ? ' · ' + dataEvento(r.data) : ''} · ${dinheiro(r.valor)}`,
    texto: r.obs || '' });
}
// Formulário: nome, data, valor, observação e foto (comprovante) opcional.
async function editarRegistro(secao, reg = null, arquivoInicial = null) {
  const sec = SECOES[secao];
  const novo = !reg;
  const r = reg || { id: novoId(), secao, nome: '', data: chaveDia(Date.now()), valor: 0, obs: '', fotoId: '', criada: Date.now() };
  let arquivo = arquivoInicial;   // foto nova escolhida agora
  let tirarFoto = false;
  const nomes = [...new Set((await todos('registros')).map((x) => x.nome).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $('#nomesUsados').innerHTML = nomes.map((nm) => `<option value="${esc(nm)}">`).join('');
  const corpo = abrirFolha(`
    <h3>${novo ? 'Adicionar em ' : ''}${esc(sec.nome)}</h3>
    <label class="campo"><span>Nome</span><input id="rgNome" maxlength="80" autocomplete="off" list="nomesUsados" value="${esc(r.nome)}" placeholder="Nome da cliente"></label>
    <div class="linha2">
      <label class="campo"><span>Data</span><input id="rgData" type="date" value="${esc(r.data || '')}"></label>
      <label class="campo campo--valor"><span>Valor</span><em>R$</em><input id="rgValor" inputmode="decimal" autocomplete="off" placeholder="0,00" value="${esc(valorCampo(r.valor))}"></label>
    </div>
    <label class="campo"><span>Observação (opcional)</span><input id="rgObs" maxlength="140" autocomplete="off" value="${esc(r.obs || '')}" placeholder="Ex.: nota 1520, pago no Pix"></label>
    <div id="rgPrevia" class="previa"></div>
    <div class="escolher-foto">
      <button class="btn" data-de="camera">${ic('camera')}Foto do comprovante</button>
      <button class="btn" data-de="galeria">${ic('imagem')}Galeria ou print</button>
    </div>
    <div class="botoes">
      ${novo ? '<button class="btn" data-cancelar>Cancelar</button>' : `<button class="btn" data-apagar style="flex:0 0 56px;color:var(--perigo)" aria-label="Apagar">${ic('lixo')}</button>`}
      <button class="btn btn--pri" data-salvar>Salvar</button>
    </div>`);
  const previa = $('#rgPrevia', corpo);
  const desenharPrevia = async () => {
    let u = '';
    if (arquivo) u = URL.createObjectURL(arquivo);
    else if (r.fotoId && !tirarFoto) u = await urlFoto(r.fotoId, false);
    previa.innerHTML = u ? `<div><img src="${u}" alt="Comprovante"><button aria-label="Tirar a foto">${ic('x')}</button></div>` : '';
    const x = $('button', previa);
    if (x) x.addEventListener('click', (ev) => { ev.stopPropagation(); arquivo = null; tirarFoto = true; desenharPrevia(); });
    const im = $('img', previa);
    if (im) im.addEventListener('click', () => {
      const salva = !arquivo && r.fotoId;   // já guardada: dá para enviar também
      abrirVisor({ soVer: true, id: r.id, fotoId: salva ? r.fotoId : '', criada: r.criada || Date.now(), titulo: 'Comprovante', texto: '' }, u);
    });
  };
  desenharPrevia();
  $$('[data-de]', corpo).forEach((b) => b.addEventListener('click', async () => {
    const [f] = await escolherFotos(b.dataset.de);
    if (f) { arquivo = f; tirarFoto = false; desenharPrevia(); }
  }));
  const cancelar = $('[data-cancelar]', corpo);
  if (cancelar) cancelar.addEventListener('click', fecharFolha);
  const apagarBtn = $('[data-apagar]', corpo);
  if (apagarBtn) apagarBtn.addEventListener('click', async () => {
    fecharFolha();
    if (!(await confirmar('Apagar registro?', `${r.nome} — ${dinheiro(r.valor)}`))) return;
    await apagar('registros', r.id);
    if (r.fotoId) { await apagar('fotos', r.fotoId); soltarUrls(r.fotoId); }
    aviso('Apagado');
    desenharRegistros();
  });
  $('[data-salvar]', corpo).addEventListener('click', async () => {
    const nome = $('#rgNome', corpo).value.trim();
    const valor = lerValor($('#rgValor', corpo).value);
    if (!nome) { $('#rgNome', corpo).focus(); aviso('Escreva o nome'); return; }
    if (!valor) { $('#rgValor', corpo).focus(); aviso('Escreva o valor'); return; }
    r.nome = nome;
    r.valor = valor;
    r.data = $('#rgData', corpo).value || '';
    r.obs = $('#rgObs', corpo).value.trim();
    corpo.innerHTML = '<div class="carregando">Guardando…</div>';
    if ((arquivo || tirarFoto) && r.fotoId) { await apagar('fotos', r.fotoId); soltarUrls(r.fotoId); r.fotoId = ''; }
    if (arquivo) {
      try { r.fotoId = (await guardarFoto(arquivo)).id; } catch { aviso('Não consegui abrir a foto'); }
    }
    r.atualizada = Date.now();
    await gravar('registros', r);
    fecharFolha();
    vibrar();
    aviso(novo ? `Guardado: ${dinheiro(valor)}` : 'Alterado');
    if (aba !== secao) mostrarAba(secao); else desenharRegistros();
  });
  if (novo) setTimeout(() => $('#rgNome', corpo)?.focus(), 250);
}

/* ================= Fotos que chegam pelo "Compartilhar" ================= */
async function verRecebidos() {
  if (!RECEBIDO) return;
  let r;
  try { r = await RECEBIDO.pegar(); } catch { return; }
  const arqs = (r && r.imagens || []).map((d, i) => {
    const b = dataUrlParaBlob(d);
    return new File([b], `recebida-${i}.${b.type.split('/')[1] || 'jpg'}`, { type: b.type });
  });
  if (arqs.length) escolherDestino(arqs);
}
function escolherDestino(arqs) {
  fecharFolha();
  fecharVisor();
  const ops = [{ ic: 'novo', txt: 'Nova conversa', acao: () => novaConversa(arqs) }];
  if (arqs.length === 1) {
    for (const [k, sec] of Object.entries(SECOES)) ops.push({ ic: sec.ic, txt: `${sec.nome} (com o comprovante)`, acao: () => { mostrarAba(k); editarRegistro(k, null, arqs[0]); } });
  }
  if (atual) ops.push({ ic: 'conversa', foto: capa(atual), txt: `Nesta conversa: ${atual.titulo}`, acao: () => anexar(null, arqs) });
  for (const c of conversas.slice(0, 12)) {
    if (atual && c.id === atual.id) continue;
    ops.push({ ic: 'pasta', foto: capa(c), txt: c.titulo, acao: async () => { await abrirConversa(c.id); anexar(null, arqs); } });
  }
  menu(`Guardar ${arqs.length > 1 ? arqs.length + ' imagens' : 'a imagem'} em…`, ops);
}
if (RECEBIDO) RECEBIDO.addListener('recebido', verRecebidos);

/* ================= Atualização sem instalar o app de novo ================= */
// A cada versão o GitHub publica na Release "clipper" o pacote das telas (clipper-web.zip) e o versao.json.
// Ao abrir o app (no máximo uma vez por dia) ou pelo menu ⋮, se tiver versão nova pergunta "Atualizar":
// se o app instalado serve (apkMin), baixa só o pacote e reabre já atualizado; senão baixa o APK novo.
const URL_VERSAO = 'https://github.com/andersonrocharsrr-code/Clausclan/releases/download/clipper/versao.json';
const KEY_ATU = 'clipper.atualizacao';
const versaoAtual = () => Number(window.CLIPPER_VERSAO) || 0;
const lerAtu = () => { try { return JSON.parse(localStorage.getItem(KEY_ATU) || '{}'); } catch { return {}; } };
const gravarAtu = (o) => { try { localStorage.setItem(KEY_ATU, JSON.stringify(o)); } catch { /* ok */ } };
async function buscarVersao() {
  const http = plugin('CapacitorHttp');
  if (!http) return null;
  const r = await http.get({ url: `${URL_VERSAO}?t=${Date.now()}`, headers: { 'Cache-Control': 'no-cache' }, connectTimeout: 10000, readTimeout: 10000 });
  if (r.status !== 200) return null;
  return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
}
async function verificarAtualizacao(manual = false) {
  if (!NATIVO || !versaoAtual()) return;
  if (!manual && (lerAtu().mostradoDia === chaveDia(Date.now()) || !$('#folha').hidden || !$('#visor').hidden)) return;
  if (manual) aviso('Procurando…');
  let v = null;
  try { v = await buscarVersao(); } catch { /* sem internet */ }
  if (!v) { if (manual) aviso('Sem internet agora. Tente de novo.'); return; }
  if (!(Number(v.versao) > versaoAtual())) { if (manual) aviso(`Você já está na versão mais nova (${versaoAtual()})`); return; }
  let apk = 0;
  try { apk = Number((await APP.getInfo()).build) || 0; } catch { /* sem a informação */ }
  const soTelas = !!UPDATER && apk >= Number(v.apkMin || Infinity);
  gravarAtu({ ...lerAtu(), mostradoDia: chaveDia(Date.now()) });
  const corpo = abrirFolha(`
    <h3>Versão nova do Clipper</h3>
    <p class="sub">Tem a versão <b>${esc(v.versao)}</b> (você está na ${versaoAtual()}). ${soTelas
      ? 'Leva alguns segundos e o app abre de novo já atualizado, sem instalar nada.'
      : 'Esta precisa instalar o app de novo: toque em Atualizar, abra o arquivo baixado e toque em Instalar.'} Suas fotos e anotações continuam.</p>
    <div class="botoes"><button class="btn" data-depois>Depois</button><button class="btn btn--pri" data-atualizar>Atualizar</button></div>`);
  $('[data-depois]', corpo).addEventListener('click', fecharFolha);
  $('[data-atualizar]', corpo).addEventListener('click', async () => {
    if (!soTelas) { window.open(v.apk, '_system'); fecharFolha(); return; }
    corpo.innerHTML = '<div class="carregando">Baixando a versão nova…</div>';
    try {
      const pacote = await UPDATER.download({ url: v.zip, version: String(v.versao), checksum: v.checksum });
      gravarAtu({ ...lerAtu(), atualizandoPara: v.versao });
      await UPDATER.set(pacote); // reabre o app já na versão nova
    } catch {
      fecharFolha();
      aviso('Não deu para baixar agora. Tente de novo com internet.');
    }
  });
}
if (NATIVO) {
  // Confirma que esta versão abriu bem (se não confirmar, o plugin volta sozinho para a anterior).
  if (UPDATER && UPDATER.notifyAppReady) UPDATER.notifyAppReady().catch(() => {});
  const a = lerAtu();
  if (a.atualizandoPara) {
    gravarAtu({ mostradoDia: a.mostradoDia });
    setTimeout(() => aviso(versaoAtual() >= a.atualizandoPara ? `App atualizado: versão ${versaoAtual()}` : 'A atualização não deu certo; continua na versão anterior.'), 800);
  }
  setTimeout(() => verificarAtualizacao(), 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarAtualizacao(); });
}

/* ================= Início ================= */
(async function iniciar() {
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch { /* ok */ }
  await recarregarConversas();
  mostrarAba(aba);
  verRecebidos();
  if (!NATIVO && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();

// Para os testes no navegador.
window.fotoNota = { escolherDestino, abrirConversa, lerValor };
