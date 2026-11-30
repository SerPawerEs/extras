import { formatTime, makeWaveform } from './audio.js';
import { audioFromFile, encodePhoto, mediaStream, recordMedia, stopStream, videoFromFile, visualFromFile } from './captura.js';
import { clearMedia, dailyLimit, dataSize, mediaElement, mediaNames, normalizeMessage } from './mensajes.js';

const byId = (id) => document.getElementById(id);
const form = byId('message-form');
const fields = byId('editor-fields');
const dayPicker = byId('editor-day');
const status = byId('editor-status');
const mediaList = byId('editor-media');
const captureDialog = byId('capture-dialog');
const captureStatus = byId('capture-status');
const closeButton = byId('close-capture');
const cameraPanel = byId('camera-panel');
const cameraPreview = byId('camera-preview');
const takePhoto = byId('take-photo');
const stopRecording = byId('stop-recording');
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
let capture;
let busy = false;
let loaded = false;
let dirty = false;

function syncControls() {
  fields.disabled = !loaded || busy || Boolean(capture);
  dayPicker.disabled = busy || Boolean(capture);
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
  if (!loaded || busy || capture) return;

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
  ['choose-visuals', 'visuals-input', visualFromFile],
  ['choose-audio', 'audio-input', audioFromFile],
  ['record-audio-device', 'native-audio-input', audioFromFile],
  ['record-video-device', 'native-video-input', videoFromFile],
]) {
  const picker = byId(input);
  byId(button).addEventListener('click', () => picker.click());
  picker.addEventListener('change', () => void addFiles(picker, prepare));
}

const captureOptions = {
  photo: ['Tomar foto', 'Abriendo la cámara…', 'Cerrar cámara'],
  audio: ['Grabar audio', 'Activando el micrófono…', 'Descartar grabación'],
  video: ['Grabar vídeo', 'Activando la cámara…', 'Descartar grabación'],
};

function openCapture(kind) {
  if (!loaded || busy || capture) return null;

  const request = { kind, controller: new AbortController() };
  const [title, loadingMessage, closeLabel] = captureOptions[kind];
  capture = request;
  captureDialog.dataset.mode = kind;
  byId('capture-title').textContent = title;
  captureStatus.textContent = loadingMessage;
  closeButton.setAttribute('aria-label', closeLabel);
  closeButton.title = closeLabel;
  takePhoto.hidden = kind !== 'photo';
  takePhoto.disabled = true;
  stopRecording.hidden = kind === 'photo';
  stopRecording.disabled = true;
  captureDialog.showModal();
  syncControls();
  return request;
}

function closeCapture() {
  const request = capture;
  if (!request) return;

  capture = null;
  request.controller.abort();
  stopStream(request.stream);
  request.recording?.stop(true);
  cameraPreview.srcObject = null;
  recordingVideo.srcObject = null;
  cameraPanel.hidden = true;
  recordingPanel.hidden = true;
  syncControls();
  if (captureDialog.open) captureDialog.close();
}

function finishCapture(message, error = false) {
  closeCapture();
  report(message, error);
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
  const request = openCapture('photo');
  if (!request) return;
  try {
    const stream = await mediaStream({ video: { facingMode: { ideal: 'environment' } } });
    if (capture !== request) {
      stopStream(stream);
      return;
    }
    request.stream = stream;
    cameraPanel.hidden = false;
    cameraPreview.srcObject = stream;
  } catch (error) {
    if (capture === request) finishCapture(captureError(error, 'la cámara'), true);
  }
});

cameraPreview.addEventListener('playing', () => {
  if (!capture?.stream) return;
  takePhoto.disabled = false;
  captureStatus.textContent = 'Encuadra la imagen y toma la foto.';
});

takePhoto.addEventListener('click', async () => {
  const request = capture;
  takePhoto.disabled = true;
  captureStatus.textContent = 'Preparando la foto…';

  try {
    const entry = await encodePhoto(cameraPreview, cameraPreview.videoWidth, cameraPreview.videoHeight, 'Foto de cámara');
    if (capture !== request) return;
    addMedia(entry);
    showMedia();
    finishCapture('Foto lista para guardar.');
  } catch (error) {
    if (capture === request) finishCapture(error.message, true);
  }
});

async function startRecording(kind) {
  const isVideo = kind === 'video';
  const fallback = byId(isVideo ? 'record-video-device' : 'record-audio-device');
  const maxBytes = availableMediaBytes();
  if (maxBytes <= 0) {
    report('Ya alcanzaste el límite de 8 MB de archivos por regalo.', true);
    return;
  }
  const request = openCapture(kind);
  if (!request) return;

  try {
    const session = await recordMedia(kind, maxBytes, (peaks, seconds) => {
      if (capture !== request) return;
      if (!isVideo) updateWave(peaks);
      recordingTime.textContent = formatTime(seconds);
    }, request.controller.signal);
    if (capture !== request) {
      session.stop(true);
      void session.finished.catch(() => {});
      return;
    }
    request.recording = session;
    fallback.hidden = true;
    stopRecording.disabled = false;
    recordingTime.textContent = '0:00';
    recordingWave.hidden = isVideo;
    if (!isVideo) updateWave('');
    recordingVideo.hidden = !isVideo;
    const hasSound = session.stream.getAudioTracks().length > 0;
    recordingNote.hidden = !isVideo || hasSound;
    recordingPanel.hidden = false;
    if (isVideo) recordingVideo.srcObject = session.stream;
    captureStatus.textContent = isVideo ? 'Grabando vídeo…' : 'Grabando audio…';

    const entry = await session.finished;
    if (capture !== request) return;
    request.recording = null;
    if (entry) {
      addMedia(entry);
      showMedia();
    }
    finishCapture(entry ? 'Grabación lista para guardar.' : 'Grabación descartada.');
  } catch (error) {
    if (capture !== request) return;
    fallback.hidden = Boolean(request.recording);
    finishCapture(captureError(error, isVideo ? 'la cámara' : 'el micrófono'), true);
  }
}

byId('start-recording').addEventListener('click', () => void startRecording('audio'));
byId('record-video').addEventListener('click', () => void startRecording('video'));

stopRecording.addEventListener('click', () => {
  stopRecording.disabled = true;
  captureStatus.textContent = 'Preparando la grabación…';
  capture?.recording?.stop();
});

function cancelCapture() {
  if (capture) finishCapture(capture.kind === 'photo' ? 'Cámara cerrada.' : 'Grabación descartada.');
}

closeButton.addEventListener('click', cancelCapture);
captureDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  cancelCapture();
});
captureDialog.addEventListener('close', () => {
  if (!captureDialog.open) cancelCapture();
});
window.addEventListener('pagehide', closeCapture);

async function connect() {
  try {
    backend = await import('./firebase.js');
    await selectDay(currentDay);
  } catch {
    report('No se pudo conectar con Firebase. Revisa tu conexión y recarga el editor.', true);
  }
}

void connect();
