/* Salva Vídeo — volume igual ao do app.
   O TikTok (e o Instagram) aumentam o volume na hora de tocar, usando a medida de volume do vídeo; o arquivo
   em si é mais baixo. Aqui o app mede o som do arquivo baixado e sobe o volume até o nível em que os apps
   tocam, sem distorcer: a imagem é copiada como veio (sem perder qualidade) e só o som é regravado. */
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, AudioSample, canEncodeAudio } from './vendor/mediabunny.min.mjs';

export const ALVO_LUFS = -9;    // nível em que o app do TikTok toca (o Anderson achou -11 ainda baixo)
const TETO = Math.pow(10, -1.5 / 20); // o limitador segura os picos aqui (-1,5 dBFS): sobe o volume sem estourar
const MAX_GANHO = 12;           // dB

const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));

// Mede o som já decodificado (AudioBuffer ou lista de canais Float32Array): pico e volume médio aproximado.
export function medirCanais(canais) {
  let pico = 0, soma = 0, n = 0;
  for (const d of canais) {
    for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pico) pico = v; soma += d[i] * d[i]; }
    n += d.length;
  }
  // Volume médio: RMS em dB (+3 dB ≈ LUFS para música e fala; basta para decidir o ganho).
  return { picoDb: db(pico), volumeDb: db(Math.sqrt(soma / Math.max(1, n))) + 3 };
}

// Mede o som de um ArrayBuffer de vídeo/áudio.
export async function medir(dados) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  const ctx = new Ctx();
  try {
    const audio = await new Promise((ok, falha) => ctx.decodeAudioData(dados.slice(0), ok, falha));
    const canais = [];
    for (let c = 0; c < audio.numberOfChannels; c++) canais.push(audio.getChannelData(c));
    return Object.assign(medirCanais(canais), { duracao: audio.duration });
  } finally { try { ctx.close(); } catch (e) {} }
}

// Quanto subir: até o nível dos apps, sem o pico passar do teto. Nunca abaixa.
// (Os picos que passarem do teto são segurados pelo limitador, por isso o ganho não é mais limitado pelo pico.)
export function ganhoDb(m, loudnessDoApp) {
  const volume = Number.isFinite(loudnessDoApp) ? loudnessDoApp : m.volumeDb;
  const g = Math.min(ALVO_LUFS - volume, MAX_GANHO);
  return g > 0.5 ? g : 0;
}

/**
 * Limitador: sobe o volume ("fator") e, só nos instantes em que o som passaria do teto, abaixa um pouco
 * (resposta imediata, volta devagar em ~80 ms), igual nos dois canais. Guarda o estado entre os pedaços.
 * Devolve uma função que processa, no lugar, uma lista de canais Float32Array.
 */
export function criarLimitador(taxa) {
  let env = 1;
  const volta = 1 - Math.exp(-1 / (0.08 * (taxa || 44100)));
  return function (canais, fator) {
    const n = canais[0] ? canais[0].length : 0;
    for (let i = 0; i < n; i++) {
      let pico = 0;
      for (let c = 0; c < canais.length; c++) { const v = Math.abs(canais[c][i] * fator); if (v > pico) pico = v; }
      const alvo = pico > TETO ? TETO / pico : 1;
      env = alvo < env ? alvo : env + (alvo - env) * volta;
      const g = fator * env;
      for (let c = 0; c < canais.length; c++) {
        const v = canais[c][i] * g;
        canais[c][i] = v > 1 ? 1 : v < -1 ? -1 : v;
      }
    }
  };
}

// Multiplica as amostras de som (0..n canais, em float).
function escalar(amostra, fator, limitar) {
  const canais = amostra.numberOfChannels;
  const quadros = amostra.numberOfFrames;
  const dados = new Float32Array(canais * quadros);
  const planos = [];
  for (let c = 0; c < canais; c++) {
    const plano = dados.subarray(c * quadros, (c + 1) * quadros);
    amostra.copyTo(plano, { planeIndex: c, format: 'f32-planar' });
    planos.push(plano);
  }
  limitar(planos, fator);
  const nova = new AudioSample({ data: dados, format: 'f32-planar', numberOfChannels: canais, sampleRate: amostra.sampleRate, timestamp: amostra.timestamp });
  amostra.close();
  return nova;
}

/** Devolve um Blob MP4 com a imagem igual e o som com +ganho dB. aoProgresso(0..1). */
export async function aplicarGanho(blob, ganho, aoProgresso) {
  const fator = Math.pow(10, ganho / 20);
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
  const faixa = await input.getPrimaryAudioTrack();
  if (!faixa) throw new Error('vídeo sem som');
  const canais = faixa.numberOfChannels || 2;
  const taxa = faixa.sampleRate || 44100;
  const limitar = criarLimitador(taxa);
  const codec = (await canEncodeAudio('aac', { numberOfChannels: canais, sampleRate: taxa, bitrate: 192000 })) ? 'aac' : 'opus';
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conv = await Conversion.init({
    input, output, showWarnings: false,
    video: { forceTranscode: false },                 // imagem copiada como veio
    audio: { codec, bitrate: 192000, forceTranscode: true, process: (a) => escalar(a, fator, limitar) }
  });
  if (!conv.isValid) throw new Error('não deu para regravar o som');
  if (aoProgresso) conv.onProgress = aoProgresso;
  await conv.execute();
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
