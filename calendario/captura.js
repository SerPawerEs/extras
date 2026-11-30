import { analyzeAudio, packWaveform, waveLength } from './audio.js';
import { audioLimit, photoLimit, videoLimit } from './mensajes.js';

const audioTypes = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav',
  ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac',
};
const videoTypes = {
  mp4: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
  m4v: 'video/x-m4v', '3gp': 'video/3gpp', '3g2': 'video/3gpp2',
};
export const cameraSettings = {
  facingMode: { ideal: 'environment' },
  width: { ideal: 640 },
  height: { ideal: 480 },
  frameRate: { ideal: 24, max: 30 },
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

function videoType(type, name = '') {
  const mime = type.toLowerCase().split(';')[0];
  if (Object.values(videoTypes).includes(mime)) return mime;
  const extension = name.split('.').pop()?.toLowerCase();
  return Object.hasOwn(videoTypes, extension) ? videoTypes[extension] : undefined;
}

export async function audioFromFile(file) {
  if (!file.size || file.size > audioLimit) throw new Error('El audio debe pesar hasta 5 MB.');
  const type = audioType(file.type, file.name);
  if (!type) throw new Error('El archivo seleccionado no es un audio compatible.');

  const blob = file.slice(0, file.size, type);
  const [data, details] = await Promise.all([dataUrl(blob), analyzeAudio(blob)]);
  return { kind: 'audio', data, name: file.name.slice(0, 120), ...details };
}

export async function videoFromFile(file) {
  if (!file.size || file.size > videoLimit) throw new Error('El vídeo debe pesar hasta 8 MB.');
  const type = videoType(file.type, file.name);
  if (!type) throw new Error('El formato del vídeo no es compatible. Prueba con MP4 o WebM.');

  const data = await dataUrl(file.slice(0, file.size, type));
  return { kind: 'video', data, name: file.name.slice(0, 120) };
}

export function visualFromFile(file) {
  if (file.type.startsWith('image/')) return photoFromFile(file);
  if (videoType(file.type, file.name)) return videoFromFile(file);
  if (/\.(avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(file.name)) return photoFromFile(file);
  throw new Error('Selecciona una imagen o un vídeo compatible.');
}

function makeRecorder(stream, video) {
  const types = video ? ['video/mp4', 'video/webm'] : ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'];
  const bitrates = video ? { videoBitsPerSecond: 650000, audioBitsPerSecond: 64000 } : {};
  for (const mimeType of types) {
    if (MediaRecorder.isTypeSupported && !MediaRecorder.isTypeSupported(mimeType)) continue;
    try {
      return new MediaRecorder(stream, { ...bitrates, mimeType });
    } catch {
      // A browser can advertise a format that the current device cannot encode.
    }
  }
  return new MediaRecorder(stream, bitrates);
}

export async function recordMedia(kind, maxBytes, onMeter, signal, cameraStream) {
  if (!window.MediaRecorder) throw new Error('Este navegador no admite la grabación desde la página.');
  if (maxBytes <= 0) throw new Error('Ya alcanzaste el límite de 8 MB de archivos por regalo.');

  const video = kind === 'video';
  const limit = Math.min(maxBytes, video ? videoLimit : audioLimit);
  const reduceAt = limit - Math.min(128 * 1024, limit * 0.15);
  let context;
  let analyzer;
  let stream;
  let ownedStream;
  let frame;

  const cleanup = () => {
    cancelAnimationFrame(frame);
    stopStream(ownedStream);
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };

  try {
    const permission = mediaStream({ audio: true }).catch((error) => {
      if (!video || signal?.aborted || !['NotAllowedError', 'PermissionDeniedError', 'NotFoundError', 'NotReadableError', 'SecurityError'].includes(error.name)) throw error;
      return null;
    });

    // Request permission before setting up the optional waveform.
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!video && Audio) {
      try {
        context = new Audio();
        void context.resume().catch(() => {});
      } catch {
        // Recording works independently of the audio visualizer.
      }
    }

    ownedStream = await permission;
    if (signal?.aborted) throw new DOMException('Captura cancelada.', 'AbortError');
    stream = video ? new MediaStream([...cameraStream.getVideoTracks(), ...(ownedStream?.getAudioTracks() ?? [])]) : ownedStream;
    if (context) {
      try {
        analyzer = context.createAnalyser();
        analyzer.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyzer);
      } catch {
        analyzer = undefined;
      }
    }

    const recorder = makeRecorder(stream, video);
    const waveformBuffer = new Uint8Array(analyzer?.fftSize ?? 0);
    const levels = [];
    const chunks = [];
    let accumulated = 0;
    let lastSample = -Infinity;
    let discarded = false;
    const start = performance.now();
    let pausedAt = null;
    let pausedDuration = 0;
    const elapsed = (time) => Math.max(0, ((pausedAt ?? time) - start - pausedDuration) / 1000);

    const finished = new Promise((resolve, reject) => {
      recorder.addEventListener('dataavailable', ({ data }) => {
        if (data.size === 0) return;
        chunks.push(data);
        accumulated += data.size;
        if (accumulated >= reduceAt && recorder.state !== 'inactive') recorder.stop();
      });

      recorder.addEventListener('error', () => {
        cleanup();
        reject(new Error('No se pudo terminar la grabación.'));
      }, { once: true });

      recorder.addEventListener('stop', async () => {
        const duration = elapsed(performance.now());
        cleanup();
        if (discarded) {
          resolve(null);
          return;
        }

        try {
          if (!accumulated || accumulated > limit) throw new Error('La grabación está vacía o supera el espacio disponible.');
          const reportedType = chunks[0].type || recorder.mimeType;
          const type = video ? videoType(reportedType) : audioType(reportedType);
          if (!type) throw new Error('El navegador produjo un formato de grabación no compatible.');
          const data = await dataUrl(new Blob(chunks, { type }));
          if (video) {
            resolve({ kind, name: 'Vídeo de cámara', data });
            return;
          }
          const waveform = packWaveform(levels);
          resolve({ kind, name: 'Grabación de voz', data, duration, ...(waveform && { waveform }) });
        } catch (error) {
          reject(error);
        }
      }, { once: true });
    });

    function sample(time) {
      if (time >= lastSample + 55) {
        if (analyzer) {
          analyzer.getByteTimeDomainData(waveformBuffer);
          const power = waveformBuffer.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0) / waveformBuffer.length;
          levels.push(Math.min(1, Math.sqrt(power) * 5));
        }
        const waveform = levels.slice(-waveLength).map((level) => Math.round(level * 9)).join('');
        onMeter(waveform.padStart(waveLength, '0'), elapsed(time));
        lastSample = time;
      }
      frame = requestAnimationFrame(sample);
    }

    recorder.start(250);
    frame = requestAnimationFrame(sample);
    return {
      stream,
      finished,
      togglePause() {
        if (recorder.state === 'recording') {
          recorder.pause();
          pausedAt = performance.now();
        } else if (recorder.state === 'paused') {
          recorder.resume();
          pausedDuration += performance.now() - pausedAt;
          pausedAt = null;
        }
        return recorder.state;
      },
      stop(discard = false) {
        discarded ||= discard;
        if (recorder.state !== 'inactive') recorder.stop();
        if (discard) cleanup();
      },
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

