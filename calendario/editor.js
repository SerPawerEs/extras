import { formatTime, makeWaveform } from './audio.js';
import { audioFromFile, cameraSettings, encodePhoto, mediaStream, photoFromFile, recordMedia, stopStream, videoFromFile } from './captura.js';
import { calendarStoragePrefix, clearMedia, dailyLimit, dataSize, mediaElement, mediaNames, normalizeMessage } from './mensajes.js';

const byId = (id) => document.getElementById(id);
const form = byId('message-form');
const fields = byId('editor-fields');
const dayPicker = byId('editor-day');
const status = byId('editor-status');
const mediaList = byId('editor-media');
const attachmentPicker = byId('attachment-picker');
const attachmentToggle = byId('toggle-attachments');
const attachmentOptions = byId('attachment-options');
const captureDialog = byId('capture-dialog');
const captureStatus = byId('capture-status');
const closeButton = byId('close-capture');
const cameraPanel = byId('camera-panel');
const cameraPreview = byId('camera-preview');
const shutter = byId('camera-shutter');
const cameraModes = byId('camera-modes');
const modeButtons = [...cameraModes.querySelectorAll('button')];
const cameraTime = byId('camera-time');
const openCamera = byId('open-camera');
const stopRecording = byId('stop-recording');
const recordingPanel = byId('recording-panel');
const recordingTime = byId('recording-time');
const updateWave = makeWaveform(byId('recording-wave'));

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
  if (fields.disabled) setAttachmentOptions(false);
}

function setBusy(value) {
  busy = value;
  syncControls();
}

function report(message, error = false) {
  status.textContent = message;
  status.classList.toggle('is-error', error);
}

byId('reset-progress').addEventListener('click', () => {
  if (!window.confirm('¿Reiniciar todos los regalos abiertos y los rompecabezas resueltos que guarda este navegador?')) return;
  const resetStatus = byId('reset-status');
  try {
    for (let index = localStorage.length - 1; index >= 0; index--) {
      const key = localStorage.key(index);
      if (key?.startsWith(calendarStoragePrefix)) localStorage.removeItem(key);
    }
    resetStatus.textContent = 'Se reinició el progreso local del calendario.';
    resetStatus.classList.remove('is-error');
  } catch {
    resetStatus.textContent = 'El navegador no permitió reiniciar el progreso local.';
    resetStatus.classList.add('is-error');
  }
});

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
    if (entry.kind === 'photo') {
      const option = document.createElement('label');
      option.className = 'puzzle-option';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = entry.puzzle === true;
      const description = document.createElement('span');
      description.textContent = 'Convertir en rompecabezas (3 × 3)';
      checkbox.addEventListener('change', () => {
        entry.puzzle = checkbox.checked;
        dirty = true;
      });
      option.append(checkbox, description);
      item.append(option);
    }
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

function setAttachmentOptions(open, restoreFocus = false) {
  attachmentToggle.setAttribute('aria-expanded', String(open));
  if (restoreFocus) attachmentToggle.focus({ preventScroll: true });
  attachmentOptions.inert = !open;
}

attachmentToggle.addEventListener('click', () => {
  setAttachmentOptions(attachmentToggle.getAttribute('aria-expanded') !== 'true');
});

attachmentPicker.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || attachmentOptions.inert) return;
  event.preventDefault();
  setAttachmentOptions(false, true);
});

attachmentPicker.addEventListener('focusout', (event) => {
  if (!attachmentPicker.contains(event.relatedTarget)) setAttachmentOptions(false);
});

document.addEventListener('click', (event) => {
  if (!attachmentPicker.contains(event.target)) setAttachmentOptions(false);
});

for (const [button, input, prepare] of [
  ['choose-image', 'image-input', photoFromFile],
  ['choose-video', 'video-input', videoFromFile],
  ['choose-audio', 'audio-input', audioFromFile],
  ['record-audio-device', 'native-audio-input', audioFromFile],
  ['record-video-device', 'native-video-input', videoFromFile],
]) {
  const picker = byId(input);
  const trigger = byId(button);
  trigger.addEventListener('click', () => {
    if (attachmentOptions.contains(trigger)) setAttachmentOptions(false, true);
    picker.click();
  });
  picker.addEventListener('change', () => {
    if (button === 'record-video-device' && picker.files.length) closeCapture();
    void addFiles(picker, prepare);
  });
}

const captureOptions = {
  camera: ['Cámara', 'Abriendo la cámara…', 'Cerrar cámara'],
  audio: ['Grabar audio', 'Activando el micrófono…', 'Descartar grabación'],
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
  cameraModes.hidden = kind !== 'camera';
  shutter.hidden = kind !== 'camera';
  cameraTime.hidden = true;
  stopRecording.hidden = kind !== 'audio';
  stopRecording.disabled = true;
  byId('record-video-device').hidden = true;
  if (kind === 'camera') setCameraMode(request, 'photo');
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
  cameraPanel.hidden = true;
  recordingPanel.hidden = true;
  syncControls();
  if (captureDialog.open) captureDialog.close();
  if (request.kind === 'camera') openCamera.focus({ preventScroll: true });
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

function setCameraMode(request, mode) {
  request.mode = mode;
  if (request.ready) captureStatus.textContent = '';
  byId('record-video-device').hidden = mode !== 'video' || !request.nativeVideo;
  syncCamera(request);
}

function syncCamera(request) {
  const { mode, ready, working, recording } = request;
  const state = request.recordingState;
  captureDialog.dataset.cameraMode = mode;
  captureDialog.dataset.recording = state ?? 'idle';
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.cameraMode === mode));
    button.disabled = Boolean(working || recording);
  }
  shutter.disabled = !ready || Boolean(working);
  shutter.setAttribute('aria-label', mode === 'photo' ? 'Tomar foto' : ({
    recording: 'Pausar vídeo',
    paused: 'Reanudar vídeo',
  })[state] ?? 'Iniciar grabación de vídeo');
  stopRecording.hidden = !recording;
  stopRecording.disabled = Boolean(working);
  cameraTime.hidden = !recording;
}

for (const button of modeButtons) {
  button.addEventListener('click', () => {
    if (capture?.kind === 'camera' && !capture.working && !capture.recording) {
      setCameraMode(capture, button.dataset.cameraMode);
    }
  });
}

openCamera.addEventListener('click', async () => {
  const request = openCapture('camera');
  if (!request) return;
  try {
    const stream = await mediaStream({ video: cameraSettings });
    if (capture !== request) {
      stopStream(stream);
      return;
    }
    request.stream = stream;
    cameraPanel.hidden = false;
    cameraPreview.srcObject = stream;
  } catch (error) {
    if (capture === request) {
      request.nativeVideo = true;
      byId('record-video-device').hidden = false;
      captureStatus.textContent = captureError(error, 'la cámara');
    }
  }
});

cameraPreview.addEventListener('playing', () => {
  if (!capture?.stream || capture.ready) return;
  capture.ready = true;
  captureStatus.textContent = '';
  syncCamera(capture);
});

async function takePhoto(request) {
  request.working = true;
  syncCamera(request);
  captureStatus.textContent = 'Preparando la foto…';

  try {
    addCapturedEntry(request, await encodePhoto(cameraPreview, cameraPreview.videoWidth, cameraPreview.videoHeight, 'Foto de cámara'), 'Foto lista para guardar.');
  } catch (error) {
    if (capture === request) finishCapture(error.message, true);
  }
}

function addCapturedEntry(request, entry, message) {
  if (capture !== request) return;
  request.recording = null;
  if (entry) {
    addMedia(entry);
    showMedia();
  }
  finishCapture(entry ? message : 'Grabación descartada.');
}

async function startRecording(kind, request) {
  const isVideo = kind === 'video';
  const fallback = byId(isVideo ? 'record-video-device' : 'record-audio-device');
  const maxBytes = availableMediaBytes();
  if (maxBytes <= 0) {
    const message = 'Ya alcanzaste el límite de 8 MB de archivos por regalo.';
    if (request) captureStatus.textContent = message;
    else report(message, true);
    return;
  }
  request ??= openCapture('audio');
  if (!request) return;
  if (isVideo) {
    request.working = true;
    syncCamera(request);
    captureStatus.textContent = 'Preparando la grabación…';
  }

  try {
    const session = await recordMedia(kind, maxBytes, (peaks, seconds) => {
      if (capture !== request) return;
      if (isVideo) {
        cameraTime.textContent = formatTime(seconds);
      } else {
        updateWave(peaks);
        recordingTime.textContent = formatTime(seconds);
      }
    }, request.controller.signal, request.stream);
    if (capture !== request) {
      session.stop(true);
      void session.finished.catch(() => {});
      return;
    }
    request.recording = session;
    fallback.hidden = true;

    if (isVideo) {
      request.working = false;
      request.recordingState = 'recording';
      cameraTime.textContent = '0:00';
      const hasSound = session.stream.getAudioTracks().length > 0;
      request.videoLabel = hasSound ? 'Grabando vídeo…' : 'Grabando vídeo sin sonido…';
      captureStatus.textContent = request.videoLabel;
      syncCamera(request);
    } else {
      stopRecording.disabled = false;
      recordingTime.textContent = '0:00';
      updateWave('');
      recordingPanel.hidden = false;
      captureStatus.textContent = 'Grabando audio…';
    }

    addCapturedEntry(request, await session.finished, 'Grabación lista para guardar.');
  } catch (error) {
    if (capture !== request) return;
    if (isVideo && !request.recording) {
      request.working = false;
      request.nativeVideo = true;
      fallback.hidden = false;
      captureStatus.textContent = captureError(error, 'la cámara');
      syncCamera(request);
    } else {
      fallback.hidden = Boolean(request.recording);
      finishCapture(captureError(error, isVideo ? 'la cámara' : 'el micrófono'), true);
    }
  }
}

shutter.addEventListener('click', () => {
  const request = capture;
  if (!request?.ready || request.working) return;
  if (request.mode === 'photo') {
    void takePhoto(request);
  } else if (!request.recording) {
    void startRecording('video', request);
  } else {
    try {
      request.recordingState = request.recording.togglePause();
      if (request.recordingState === 'inactive') return;
      captureStatus.textContent = request.recordingState === 'paused' ? 'Vídeo en pausa.' : request.videoLabel;
      syncCamera(request);
    } catch (error) {
      finishCapture(captureError(error, 'la cámara'), true);
    }
  }
});

byId('start-recording').addEventListener('click', () => void startRecording('audio'));

stopRecording.addEventListener('click', () => {
  if (!capture?.recording) return;
  capture.working = true;
  shutter.disabled = true;
  stopRecording.disabled = true;
  captureStatus.textContent = 'Preparando la grabación…';
  capture.recording.stop();
});

function cancelCapture() {
  if (capture) finishCapture(capture.kind === 'camera' && !capture.recording ? 'Cámara cerrada.' : 'Grabación descartada.');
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

