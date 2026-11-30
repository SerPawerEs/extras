import { formatTime, makeWaveform } from './audio.js';
import { audioFromFile, encodePhoto, mediaStream, photoFromFile, recordMedia, stopStream, videoFromFile } from './captura.js';
import { clearMedia, dailyLimit, dataSize, mediaElement, mediaNames, normalizeMessage } from './mensajes.js';

const byId = (id) => document.getElementById(id);
const form = byId('message-form');
const fields = byId('editor-fields');
const dayPicker = byId('editor-day');
const status = byId('editor-status');
const mediaList = byId('editor-media');
const cameraPanel = byId('camera-panel');
const cameraPreview = byId('camera-preview');
const takePhoto = byId('take-photo');
const recordingPanel = byId('recording-panel');
const recordingVideo = byId('recording-video');
const recordingWave = byId('recording-wave');
const recordingNote = byId('recording-note');
const recordingTime = byId('recording-time');
const updateWave = makeWaveform(recordingWave);

for (let day = 1; day <= 25; day++) dayPicker.add(new Option(`${day} de diciembre`, day));

let backend;
let currentDay = 1;
let version = 0;
let media = [];
let camera;
let recording;
let busy = false;
let loaded = false;
let dirty = false;

function syncControls() {
  const capturing = Boolean(camera || recording);
  fields.disabled = !loaded || busy || capturing;
  dayPicker.disabled = busy || capturing;
}

function setBusy(value) {
  busy = value;
  syncControls();
}

function report(message, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

function showMedia() {
  clearMedia(mediaList);

  media.forEach((entry, index) => {
    const label = entry.name || `${mediaNames[entry.kind]} ${index + 1}`;
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'editor-action editor-icon-button';
    button.innerHTML = '<svg aria-hidden="true"><use href="#icon-close"/></svg>';
    button.setAttribute('aria-label', `Quitar ${label}`);
    button.title = `Quitar ${label}`;
    button.addEventListener('click', () => {
      media.splice(index, 1);
      dirty = true;
      showMedia();
    });
    const caption = document.createElement('p');
    caption.className = 'editor-media-name';
    caption.textContent = label;
    item.append(caption, mediaElement(entry, label), button);
    mediaList.append(item);
  });
}

function availableMediaBytes() {
  return dailyLimit - media.reduce((total, item) => total + dataSize(item.data), 0);
}

function addMedia(entry) {
  if (dataSize(entry.data) > availableMediaBytes()) throw new Error('Los archivos de un regalo pueden pesar hasta 8 MB en total.');
  media.push(entry);
  dirty = true;
}

async function selectDay(day) {
  const ticket = ++version;
  currentDay = day;
  dayPicker.value = String(day);
  form.elements.title.value = '';
  form.elements.text.value = '';
  media = [];
  showMedia();
  loaded = false;
  dirty = false;
  setBusy(true);
  report('Cargando el mensaje…');

  try {
    const message = normalizeMessage(await backend.loadMessage(day));
    if (ticket !== version) return;
    form.elements.title.value = message.title;
    form.elements.text.value = message.text;
    media = message.media;
    showMedia();
    loaded = true;
    report(message.title || message.text || media.length ? 'Mensaje guardado en Firebase.' : 'Este día aún usa el mensaje original.');
  } catch {
    if (ticket !== version) return;
    report('No se pudo cargar el día. Elige otro día y vuelve a intentarlo.', true);
  } finally {
    if (ticket === version) setBusy(false);
  }
}

dayPicker.addEventListener('change', () => {
  if (dirty && !window.confirm('¿Cambiar de día sin guardar?')) {
    dayPicker.value = String(currentDay);
    return;
  }
  void selectDay(Number(dayPicker.value));
});

form.addEventListener('input', ({ target }) => {
  if (target.name === 'title' || target.name === 'text') dirty = true;
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!loaded || busy || camera || recording) return;

  const ticket = version;
  const draft = { title: form.elements.title.value, text: form.elements.text.value, media };
  setBusy(true);
  report('Guardando en Firebase…');

  try {
    const savedCustomMessage = await backend.saveMessage(currentDay, draft);
    if (ticket !== version) return;
    dirty = false;
    report(savedCustomMessage ? `Se guardó el mensaje del día ${currentDay}.` : `El día ${currentDay} vuelve a usar el mensaje original.`);
  } catch {
    if (ticket === version) report('Firebase no confirmó el guardado. Revisa tu conexión y los permisos de edición.', true);
  } finally {
    if (ticket === version) setBusy(false);
  }
});

async function addFiles(input, prepare) {
  const files = [...input.files];
  input.value = '';
  if (!files.length) return;

  const ticket = version;
  const errors = [];
  setBusy(true);
  report('Preparando los archivos…');

  for (const file of files) {
    try {
      const entry = await prepare(file);
      if (ticket !== version) return;
      addMedia(entry);
    } catch (error) {
      errors.push(error.name === 'EncodingError' ? 'No se pudo leer una de las imágenes.' : error.message);
    }
  }
  if (ticket !== version) return;

  showMedia();
  report(errors.length ? [...new Set(errors)].join(' ') : 'Archivos listos para guardar.', Boolean(errors.length));
  setBusy(false);
}

for (const [button, input, prepare] of [
  ['choose-photos', 'photos-input', photoFromFile],
  ['choose-videos', 'videos-input', videoFromFile],
  ['choose-audio', 'audio-input', audioFromFile],
  ['record-audio-device', 'native-audio-input', audioFromFile],
  ['record-video-device', 'native-video-input', videoFromFile],
]) {
  const picker = byId(input);
  byId(button).addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => void addFiles(picker, prepare));
}

function closeCamera() {
  stopStream(camera);
  camera = null;
  cameraPreview.srcObject = null;
  cameraPanel.hidden = true;
  syncControls();
}

function captureError(error, device) {
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error.name)) {
    if (device === 'el micrófono') {
      return 'Permite el micrófono en los ajustes del sitio y abre el enlace directamente en el navegador. También puedes grabar con la app de voz y adjuntar el archivo.';
    }
    return `El navegador no concedió acceso a ${device}. Revisa los permisos del sitio.`;
  }
  if (error.name === 'NotFoundError') return `No se encontró ${device} en el dispositivo.`;
  if (error.name === 'NotReadableError') return `El dispositivo no pudo activar ${device}. Cierra otras apps que lo estén usando y vuelve a intentarlo.`;
  return error.message || `No se pudo usar ${device}.`;
}

byId('open-camera').addEventListener('click', async () => {
  const ticket = version;
  setBusy(true);
  try {
    const stream = await mediaStream({ video: { facingMode: { ideal: 'environment' } } });
    if (ticket !== version) {
      stopStream(stream);
      return;
    }
    camera = stream;
    takePhoto.disabled = true;
    cameraPanel.hidden = false;
    cameraPreview.srcObject = stream;
    report('Abriendo la cámara…');
    cameraPanel.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (ticket === version) report(captureError(error, 'la cámara'), true);
  } finally {
    if (ticket === version) setBusy(false);
  }
});

cameraPreview.addEventListener('playing', () => {
  if (!camera) return;
  takePhoto.disabled = false;
  report('Encuadra la imagen y toma la foto.');
});
byId('close-camera').addEventListener('click', () => {
  closeCamera();
  report('Cámara cerrada.');
});
takePhoto.addEventListener('click', async () => {
  const ticket = version;
  takePhoto.disabled = true;
  setBusy(true);

  try {
    const entry = await encodePhoto(cameraPreview, cameraPreview.videoWidth, cameraPreview.videoHeight, 'Foto de cámara');
    if (ticket !== version) return;
    addMedia(entry);
    showMedia();
    report('Foto lista para guardar.');
  } catch (error) {
    if (ticket === version) report(error.message, true);
  } finally {
    if (ticket === version) {
      closeCamera();
      setBusy(false);
    }
  }
});

async function startRecording(kind) {
  const ticket = version;
  const isVideo = kind === 'video';
  const fallback = byId(isVideo ? 'record-video-device' : 'record-audio-device');
  const stop = byId('stop-recording');
  const maxBytes = availableMediaBytes();
  if (maxBytes <= 0) {
    report('Ya alcanzaste el límite de 8 MB de archivos por regalo.', true);
    return;
  }
  setBusy(true);

  try {
    const session = await recordMedia(kind, maxBytes, (peaks, seconds) => {
      if (ticket !== version) return;
      if (!isVideo) updateWave(peaks);
      recordingTime.textContent = formatTime(seconds);
    });
    if (ticket !== version) {
      session.stop(true);
      void session.finished.catch(() => {});
      return;
    }
    recording = session;
    fallback.hidden = true;
    stop.disabled = false;
    recordingTime.textContent = '0:00';
    recordingWave.hidden = isVideo;
    recordingVideo.hidden = !isVideo;
    const hasSound = session.stream.getAudioTracks().length > 0;
    recordingNote.hidden = !isVideo || hasSound;
    recordingPanel.hidden = false;
    if (isVideo) recordingVideo.srcObject = session.stream;
    setBusy(false);
    report(isVideo ? (hasSound ? 'Grabando vídeo…' : 'Grabando vídeo sin sonido. El micrófono no está disponible.') : 'Grabando audio…');
    recordingPanel.scrollIntoView({ block: 'nearest' });

    const entry = await session.finished;
    if (ticket !== version) return;
    if (entry) {
      addMedia(entry);
      showMedia();
    }
    report(entry ? 'Grabación lista para guardar.' : 'Grabación descartada.');
  } catch (error) {
    if (ticket !== version) return;
    fallback.hidden = Boolean(recording);
    report(captureError(error, isVideo ? 'la cámara' : 'el micrófono'), true);
  } finally {
    if (ticket === version) {
      recording = null;
      recordingVideo.srcObject = null;
      recordingPanel.hidden = true;
      setBusy(false);
    }
  }
}

byId('start-recording').addEventListener('click', () => void startRecording('audio'));
byId('record-video').addEventListener('click', () => void startRecording('video'));

byId('stop-recording').addEventListener('click', ({ currentTarget }) => {
  currentTarget.disabled = true;
  recording?.stop();
});

byId('cancel-recording').addEventListener('click', () => recording?.stop(true));

window.addEventListener('pagehide', () => {
  closeCamera();
  recording?.stop(true);
});

async function connect() {
  try {
    backend = await import('./firebase.js');
    await selectDay(currentDay);
  } catch {
    report('No se pudo conectar con Firebase. Revisa tu conexión y recarga el editor.', true);
  }
}

void connect();
