/* Figurinha com Som — monta um WebP animado (formato das figurinhas animadas do WhatsApp) a partir de quadros
   que o próprio navegador codifica em WebP (canvas.convertToBlob). Cada quadro vira um ANMF inteiro
   (512×512, sem misturar com o anterior), dentro de um RIFF com VP8X + ANIM. */

const txt = (u8, p, n) => String.fromCharCode(...u8.subarray(p, p + n));
const u24 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

/** Os pedaços (chunks) de um WebP de um quadro só. */
function lerChunks(u8) {
  if (txt(u8, 0, 4) !== 'RIFF' || txt(u8, 8, 4) !== 'WEBP') throw new Error('Este aparelho não gerou WebP.');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = [];
  let p = 12;
  while (p + 8 <= u8.length) {
    const id = txt(u8, p, 4);
    const tam = dv.getUint32(p + 4, true);
    const fim = Math.min(u8.length, p + 8 + tam + (tam & 1));
    out.push({ id, bytes: u8.subarray(p, fim) });
    p = fim;
  }
  return out;
}

function chunk(id, dados) {
  const pad = dados.length & 1;
  const out = new Uint8Array(8 + dados.length + pad);
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  out.set(u32(dados.length), 4);
  out.set(dados, 8);
  return out;
}

function juntar(partes) {
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const x of partes) { out.set(x, p); p += x.length; }
  return out;
}

/** Só a imagem do quadro (ALPH + VP8, ou VP8L), pronta para ir dentro do ANMF. */
export async function dadosDoQuadro(blob) {
  const u8 = new Uint8Array(await blob.arrayBuffer());
  const partes = lerChunks(u8).filter((c) => c.id === 'ALPH' || c.id === 'VP8 ' || c.id === 'VP8L');
  if (!partes.some((c) => c.id === 'VP8 ' || c.id === 'VP8L')) throw new Error('WebP sem imagem.');
  return juntar(partes.map((c) => c.bytes));
}

/**
 * Monta o WebP animado.
 * quadros: [{ dados: Uint8Array (de dadosDoQuadro), ms }], repetindo para sempre.
 */
export function montarWebpAnimado(quadros, W, H) {
  const vp8x = chunk('VP8X', new Uint8Array([0x12, 0, 0, 0, ...u24(W - 1), ...u24(H - 1)])); // alfa + animação
  const anim = chunk('ANIM', new Uint8Array([0, 0, 0, 0, 0, 0]));                           // fundo transparente, repete sempre
  const anmfs = quadros.map((q) => chunk('ANMF', juntar([
    new Uint8Array([...u24(0), ...u24(0), ...u24(W - 1), ...u24(H - 1), ...u24(Math.max(8, Math.round(q.ms))), 0x02]),
    q.dados
  ])));
  const corpo = juntar([new Uint8Array([87, 69, 66, 80]), vp8x, anim, ...anmfs]); // "WEBP"…
  return new Blob([juntar([new Uint8Array([82, 73, 70, 70, ...u32(corpo.length)]), corpo])], { type: 'image/webp' });
}
