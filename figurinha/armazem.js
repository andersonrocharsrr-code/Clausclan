/* Figurinha com Som — guarda as figurinhas no aparelho (IndexedDB "figurinha-som"):
   o MP4 pronto, a miniatura e o que foi usado para fazer (para editar de novo). */
const BANCO = 'figurinha-som';
const LOJA = 'figs';

let aberto = null;
function abrir() {
  if (aberto) return aberto;
  aberto = new Promise((ok, falha) => {
    const r = indexedDB.open(BANCO, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(LOJA, { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => falha(r.error);
  });
  return aberto;
}

async function pedido(modo, fn) {
  const db = await abrir();
  return new Promise((ok, falha) => {
    const tx = db.transaction(LOJA, modo);
    const r = fn(tx.objectStore(LOJA));
    tx.oncomplete = () => ok(r && r.result);
    tx.onerror = () => falha(tx.error);
    tx.onabort = () => falha(tx.error || new Error('Memória do celular cheia?'));
  });
}

export const guardarFig = (fig) => pedido('readwrite', (s) => s.put(fig));
export const lerFig = (id) => pedido('readonly', (s) => s.get(id));
export const apagarFig = (id) => pedido('readwrite', (s) => s.delete(id));

/** Todas as figurinhas, a mais nova primeiro. */
export async function listarFigs() {
  const todas = (await pedido('readonly', (s) => s.getAll())) || [];
  return todas.sort((a, b) => b.criado - a.criado);
}
