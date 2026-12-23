/* Salva Vídeo — volume igual ao do app.
   O TikTok (e o Instagram) aumentam o volume na hora de tocar, usando a medida de volume do vídeo; o arquivo
   em si é mais baixo. Aqui o app mede o som do arquivo baixado e sobe o volume até o nível em que os apps
   tocam, sem distorcer: a imagem é copiada como veio (sem perder qualidade) e só o som é regravado. */
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, AudioSample, canEncodeAudio } from './vendor/mediabunny.min.mjs';

export const ALVO_LUFS = -11;   // nível em que os apps costumam tocar
const TETO_DBFS = -1;           // o pico nunca passa disto (sem distorção)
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
export function ganhoDb(m, loudnessDoApp) {
  const volume = Number.isFinite(loudnessDoApp) ? loudnessDoApp : m.volumeDb;
  const g = Math.min(ALVO_LUFS - volume, TETO_DBFS - m.picoDb, MAX_GANHO);
  return g > 0.5 ? g : 0;
}

// Multiplica as amostras de som (0..n canais, em float).
function escalar(amostra, fator) {
  const canais = amostra.numberOfChannels;
  const quadros = amostra.numberOfFrames;
  const dados = new Float32Array(canais * quadros);
  for (let c = 0; c < canais; c++) {
    const plano = new Float32Array(quadros);
    amostra.copyTo(plano, { planeIndex: c, format: 'f32-planar' });
    for (let i = 0; i < quadros; i++) {
      const v = plano[i] * fator;
      dados[c * quadros + i] = v > 1 ? 1 : v < -1 ? -1 : v;
    }
  }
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
  const codec = (await canEncodeAudio('aac', { numberOfChannels: canais, sampleRate: taxa, bitrate: 192000 })) ? 'aac' : 'opus';
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const conv = await Conversion.init({
    input, output, showWarnings: false,
    video: { forceTranscode: false },                 // imagem copiada como veio
    audio: { codec, bitrate: 192000, forceTranscode: true, process: (a) => escalar(a, fator) }
  });
  if (!conv.isValid) throw new Error('não deu para regravar o som');
  if (aoProgresso) conv.onProgress = aoProgresso;
  await conv.execute();
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
