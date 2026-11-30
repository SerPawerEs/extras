import { analyzeAudio, packWaveform, waveLength } from './audio.js';
import { audioLimit, photoLimit } from './mensajes.js';

const audioTypes = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac',
};

function dataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve(reader.result), { once: true });
    reader.addEventListener('error', () => reject(new Error('No se pudo leer el archivo.')), { once: true });
    reader.readAsDataURL(blob);
  });
}

export function mediaStream(constraints) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('La cámara y el micrófono requieren una página con HTTPS o localhost.');
  }
  return navigator.mediaDevices.getUserMedia(constraints);
}

export function stopStream(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export async function encodePhoto(source, width, height, name) {
  if (!width || !height) throw new Error('La cámara todavía está preparando la imagen.');

  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff8eb';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));

  if (!blob || blob.size > photoLimit) throw new Error('No se pudo preparar la imagen dentro del límite de 2 MB.');
  return { kind: 'photo', data: await dataUrl(blob), name: name.slice(0, 120) };
}

export async function photoFromFile(file) {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    return await encodePhoto(image, image.naturalWidth, image.naturalHeight, file.name);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function audioType(type, name = '') {
  const mime = type.toLowerCase().split(';')[0];
  if (/^(?:audio\/[a-z0-9.+-]+|application\/ogg)$/.test(mime)) return mime;
  const extension = name.split('.').pop()?.toLowerCase();
  return Object.hasOwn(audioTypes, extension) ? audioTypes[extension] : undefined;
}

export async function audioFromFile(file) {
  if (!file.size || file.size > audioLimit) throw new Error('El audio debe pesar hasta 5 MB.');
  const type = audioType(file.type, file.name);
  if (!type) throw new Error('El archivo seleccionado no es un audio compatible.');

  const blob = file.slice(0, file.size, type);
  const [data, details] = await Promise.all([dataUrl(blob), analyzeAudio(blob)]);
  return { kind: 'audio', data, name: file.name.slice(0, 120), ...details };
}

export async function recordAudio(onMeter) {
  if (!window.MediaRecorder) throw new Error('Este navegador permite adjuntar audio, pero no admite grabarlo aquí.');

  const Audio = window.AudioContext ?? window.webkitAudioContext;
  const context = Audio ? new Audio() : null;
  if (context) void context.resume().catch(() => {});
  let stream;
  let frame;

  const cleanup = () => {
    cancelAnimationFrame(frame);
    stopStream(stream);
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };

  try {
    stream = await mediaStream({ audio: true });
    const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus']
      .find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});
    const analyzer = context?.createAnalyser();
    if (analyzer) {
      analyzer.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyzer);
    }

    const signal = new Uint8Array(analyzer?.fftSize ?? 0);
    const levels = [];
    const chunks = [];
    let accumulated = 0;
    let lastSample = -Infinity;
    let discarded = false;
    const start = performance.now();

    const finished = new Promise((resolve, reject) => {
      recorder.addEventListener('dataavailable', ({ data }) => {
        if (data.size === 0) return;
        chunks.push(data);
        accumulated += data.size;
        if (accumulated >= audioLimit - 128 * 1024 && recorder.state === 'recording') recorder.stop();
      });

      recorder.addEventListener('error', () => {
        cleanup();
        reject(new Error('No se pudo terminar la grabación.'));
      }, { once: true });

      recorder.addEventListener('stop', async () => {
        const duration = (performance.now() - start) / 1000;
        cleanup();
        if (discarded) {
          resolve(null);
          return;
        }

        try {
          if (!accumulated || accumulated > audioLimit) throw new Error('La grabación está vacía o supera los 5 MB.');
          const type = audioType(chunks[0].type || recorder.mimeType) ?? 'audio/webm';
          const data = await dataUrl(new Blob(chunks, { type }));
          const waveform = packWaveform(levels);
          resolve({ kind: 'audio', name: 'Grabación de voz', data, duration, ...(waveform && { waveform }) });
        } catch (error) {
          reject(error);
        }
      }, { once: true });
    });

    function sample(time) {
      if (time >= lastSample + 55) {
        if (analyzer) {
          analyzer.getByteTimeDomainData(signal);
          const power = signal.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / signal.length;
          levels.push(Math.min(1, Math.sqrt(power) * 5));
        }
        const waveform = levels.slice(-waveLength).map((level) => Math.round(level * 9)).join('');
        onMeter(waveform.padStart(waveLength, '0'), (time - start) / 1000);
        lastSample = time;
      }
      frame = requestAnimationFrame(sample);
    }

    recorder.start(250);
    frame = requestAnimationFrame(sample);
    return {
      finished,
      stop(discard = false) {
        discarded ||= discard;
        if (recorder.state !== 'inactive') recorder.stop();
        cleanup();
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
