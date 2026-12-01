import { formatTime, makeWaveform } from './audio.js';
import { audioFromFile, cameraSettings, encodePhoto, mediaStream, photoFromFile, recordMedia, stopStream, videoFromFile } from './captura.js';
import { calendarStoragePrefix, clearMedia, dailyLimit, dataSize, mediaElement, mediaNames, normalizeMessage } from './mensajes.js';

const byId = (id) => document.getElementById(id);
const form = byId('message-form');
const fields = byId('editor-fields');
const dayPicker = byId('editor-day');
const status = byId('editor-status');
const chatList = byId('editor-media');
const history = byId('chat-history');
const composer = byId('chat-composer');
const draftInput = form.elements.text;
const titleInput = form.elements.title;
const autosaveStatus = byId('autosave-status');
const retrySave = byId('retry-save');
const deleteDialog = byId('delete-chat-item');
const editingNotice = byId('editing-notice');
const cancelEdit = byId('cancel-edit');
const startAudio = byId('start-recording');
const finishAudio = byId('finish-audio');
const recordingMeter = byId('recording-meter');
const audioPreview = byId('audio-preview');
const attachmentPicker = byId('attachment-picker');
const attachmentToggle = byId('toggle-attachments');
const attachmentOptions = byId('attachment-options');
const captureDialog = byId('capture-dialog');
const captureStatus = byId('capture-status');
const captureReview = byId('capture-review');
const sendCapture = byId('send-capture');
const discardCapture = byId('discard-capture');
const closeButton = byId('close-capture');
closeButton.setAttribute('aria-label', 'Cerrar cámara');
closeButton.title = 'Cerrar cámara';
const cameraPanel = byId('camera-panel');
const cameraPreview = byId('camera-preview');
const cameraFlip = byId('flip-camera');
const shutter = byId('camera-shutter');
const cameraModes = byId('camera-modes');
const modeButtons = [...cameraModes.querySelectorAll('button')];
const cameraTime = byId('camera-time');
const openCamera = byId('open-camera');
const stopRecording = byId('stop-recording');
const recordingPanel = byId('recording-panel');
const recordingTime = byId('recording-time');
const updateWave = makeWaveform(byId('recording-wave'));

for (let day = 1; day <= 25; day++) dayPicker.add(new Option(String(day), day));

let backend;
let currentDay = 1;
let version = 0;
let items = [];
let editingItem;
let pendingDeletion;
let capture;
let busy = false;
let loaded = false;
let revision = 0;
let savedRevision = 0;
let saveTimer;
let saveInFlight;
let followLatest = true;

function scrollToLatest() {
  history.scrollTop = history.scrollHeight;
}

history.addEventListener('scroll', () => {
  followLatest = history.scrollHeight - history.clientHeight - history.scrollTop <= 2;
}, { passive: true });

new ResizeObserver(() => {
  if (followLatest) scrollToLatest();
}).observe(chatList);

function syncControls() {
  fields.disabled = !loaded || busy || Boolean(capture);
  dayPicker.disabled = busy || Boolean(capture);
  titleInput.disabled = fields.disabled;
  chatList.inert = fields.disabled;
  if (fields.disabled) setAttachmentOptions(false);
  syncComposer();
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

function showMessages({ scrollToEnd = false, focusIndex } = {}) {
  clearMedia(chatList);
  for (const [index, entry] of items.entries()) {
    const item = document.createElement('li');
    item.className = 'chat-message';
    const content = document.createElement('div');
    content.className = 'chat-message-content';
    if (entry.kind === 'text') {
      const paragraph = document.createElement('p');
      paragraph.className = 'chat-message-text';
      paragraph.textContent = entry.text;
      content.append(paragraph);
    } else {
      const label = entry.name || mediaNames[entry.kind];
      const caption = document.createElement('p');
      caption.className = 'editor-media-name';
      caption.textContent = entry.puzzle ? `${label} · Rompecabezas` : label;
      content.append(caption, mediaElement(entry, label));
    }

    if (entry.kind === 'photo') {
      const option = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = entry.puzzle === true;
      checkbox.addEventListener('change', () => {
        entry.puzzle = checkbox.checked;
        queueSave();
      });
      option.className = 'chat-puzzle-option';
      option.append(checkbox, 'Convertir en rompecabezas');
      content.append(option);
    }

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'chat-message-toggle';
    toggle.textContent = '⋯';
    toggle.setAttribute('aria-label', `Gestionar mensaje ${index + 1}`);
    const actions = document.createElement('div');
    actions.className = 'chat-message-actions';
    actions.popover = 'auto';
    actions.id = `chat-actions-${index}`;
    toggle.setAttribute('popovertarget', actions.id);
    toggle.setAttribute('aria-expanded', 'false');
    actions.addEventListener('toggle', ({ newState }) => {
      toggle.setAttribute('aria-expanded', String(newState === 'open'));
      if (newState === 'open') positionMessageActions(actions, toggle);
    });
    const move = (offset) => {
      const target = index + offset;
      [items[index], items[target]] = [items[target], items[index]];
      queueSave();
      showMessages({ focusIndex: target });
    };
    for (const [label, action, disabled] of [
      ['Editar', () => editItem(entry), entry.kind !== 'text'],
      ['Eliminar', () => confirmDeletion(entry, toggle)],
      ['Subir', () => move(-1), index === 0],
      ['Bajar', () => move(1), index === items.length - 1],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'editor-action';
      button.textContent = label;
      button.disabled = Boolean(disabled);
      button.addEventListener('click', () => {
        actions.hidePopover();
        action();
      });
      actions.append(button);
    }
    item.append(content, toggle, actions);
    chatList.append(item);
  }

  if (scrollToEnd) {
    followLatest = true;
    scrollToLatest();
  }
  if (focusIndex !== undefined) {
    const target = chatList.children[focusIndex]?.querySelector('.chat-message-toggle') ?? draftInput;
    target.focus();
  }
}

function positionMessageActions(actions, toggle) {
  const anchor = toggle.getBoundingClientRect();
  const viewportWidth = document.documentElement.clientWidth;
  const viewportHeight = document.documentElement.clientHeight;
  const margin = 8;
  const height = actions.offsetHeight;
  const left = Math.min(viewportWidth - actions.offsetWidth - margin, anchor.right - actions.offsetWidth);
  const below = anchor.bottom + margin;
  const top = below + height <= viewportHeight - margin ? below : anchor.top - height - margin;
  actions.style.left = `${Math.max(margin, left)}px`;
  actions.style.top = `${Math.max(margin, top)}px`;
}

function closeMessageActions() {
  chatList.querySelector(':popover-open')?.hidePopover();
}

history.addEventListener('scroll', closeMessageActions, { passive: true });
window.addEventListener('resize', () => {
  closeMessageActions();
  syncComposer();
});

function confirmDeletion(entry, toggle) {
  pendingDeletion = { entry, toggle };
  deleteDialog.returnValue = '';
  deleteDialog.showModal();
}

deleteDialog.addEventListener('close', () => {
  const { entry, toggle } = pendingDeletion;
  pendingDeletion = null;
  if (deleteDialog.returnValue !== 'delete') {
    toggle.focus({ preventScroll: true });
    return;
  }
  const index = items.indexOf(entry);
  if (index < 0) return;
  if (editingItem?.entry === entry) endEditing();
  items.splice(index, 1);
  queueSave();
  showMessages({ focusIndex: Math.min(index, items.length - 1) });
});

function setIconAction(button, icon, label) {
  button.querySelector('use').setAttribute('href', `#icon-${icon}`);
  button.setAttribute('aria-label', label);
  button.title = label;
}

function syncComposer() {
  const hasText = Boolean(draftInput.value.trim());
  const actionLabel = editingItem ? 'Aplicar cambios al mensaje' : 'Enviar mensaje';
  setIconAction(startAudio, hasText ? 'send' : 'mic', hasText ? actionLabel : 'Grabar audio');
  resizeDraft();
}

function resizeDraft() {
  if (composer.hidden) return;
  draftInput.style.height = 'auto';
  draftInput.style.height = `${draftInput.scrollHeight}px`;
  composer.style.setProperty('--chat-field-height', `${draftInput.offsetHeight}px`);
}

let draftWidth;
new ResizeObserver(([entry]) => {
  const width = entry.contentRect.width;
  if (draftWidth === width) return;
  draftWidth = width;
  resizeDraft();
}).observe(draftInput);

function editItem(entry) {
  if (editingItem?.entry === entry) {
    draftInput.focus();
    return;
  }
  if (editingItem && draftInput.value.trim() !== editingItem.entry.text &&
      !window.confirm('¿Descartar los cambios de la edición actual?')) return;
  const previousDraft = editingItem?.previousDraft ?? draftInput.value;
  editingItem = { entry, previousDraft };
  editingNotice.hidden = false;
  draftInput.value = entry.text;
  syncComposer();
  draftInput.focus();
}

function endEditing() {
  draftInput.value = editingItem.previousDraft;
  editingItem = null;
  editingNotice.hidden = true;
  syncComposer();
}

cancelEdit.addEventListener('click', () => {
  endEditing();
  draftInput.focus();
});

function availableMediaBytes() {
  return dailyLimit - items.reduce((total, item) => total + (item.kind === 'text' ? 0 : dataSize(item.data)), 0);
}

function addMedia(entry) {
  if (dataSize(entry.data) > availableMediaBytes()) throw new Error('Los archivos de un regalo pueden pesar hasta 8 MB en total.');
  items.push(entry);
  queueSave();
}

function appendDraft() {
  const text = draftInput.value.trim();
  if (!text) return;
  queueSave();
  if (editingItem) {
    editingItem.entry.text = text;
    endEditing();
    showMessages();
    return;
  }
  items.push({ kind: 'text', text });
  draftInput.value = '';
  syncComposer();
  showMessages({ scrollToEnd: true });
}

async function selectDay(day) {
  const ticket = ++version;
  currentDay = day;
  dayPicker.value = String(day);
  titleInput.value = '';
  editingItem = null;
  editingNotice.hidden = true;
  draftInput.value = '';
  items = [];
  showMessages();
  history.scrollTop = 0;
  loaded = false;
  revision = 0;
  savedRevision = 0;
  showSaveStatus('');
  setBusy(true);
  report('Cargando el mensaje…');

  try {
    const message = normalizeMessage(await backend.loadMessage(day));
    if (ticket !== version) return;
    titleInput.value = message.title;
    items = message.items;
    showMessages({ scrollToEnd: true });
    loaded = true;
    report(message.title || items.length ? '' : 'Este día aún usa el mensaje original.');
  } catch (error) {
    if (ticket !== version) return;
    console.error('Error al cargar el día del calendario:', error);
    report('No se pudo cargar el día. Elige otro día y vuelve a intentarlo.', true);
  } finally {
    if (ticket === version) setBusy(false);
  }
}

function showSaveStatus(message, failed = false) {
  autosaveStatus.textContent = message;
  autosaveStatus.classList.toggle('is-error', failed);
  retrySave.hidden = !failed;
}

function queueSave() {
  revision++;
  showSaveStatus('Cambios pendientes…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void persistChanges(), 550);
}

function persistChanges() {
  clearTimeout(saveTimer);
  if (saveInFlight) return saveInFlight;
  if (!loaded || revision === savedRevision) return Promise.resolve(true);

  saveInFlight = (async () => {
    try {
      while (savedRevision !== revision) {
        const savingRevision = revision;
        const draft = { title: titleInput.value, items: items.map((entry) => ({ ...entry })) };
        showSaveStatus('Guardando en Firebase…');
        await backend.saveMessage(currentDay, draft);
        savedRevision = savingRevision;
      }
      showSaveStatus('Guardado en Firebase.');
      return true;
    } catch {
      showSaveStatus('Cambios pendientes. Firebase no confirmó el guardado.', true);
      return false;
    }
  })().finally(() => { saveInFlight = null; });
  return saveInFlight;
}

retrySave.addEventListener('click', () => void persistChanges());
window.addEventListener('online', () => void persistChanges());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) void persistChanges();
});
window.addEventListener('beforeunload', (event) => {
  if (revision === savedRevision) return;
  event.preventDefault();
  event.returnValue = '';
});

dayPicker.addEventListener('change', async () => {
  const day = Number(dayPicker.value);
  if ((editingItem || draftInput.value.trim()) && !window.confirm('¿Cambiar de día y descartar el texto que todavía no has enviado?')) {
    dayPicker.value = String(currentDay);
    return;
  }
  if (revision !== savedRevision) {
    setBusy(true);
    if (!await persistChanges()) {
      dayPicker.value = String(currentDay);
      setBusy(false);
      return;
    }
  }
  void selectDay(day);
});

titleInput.addEventListener('input', () => { queueSave(); });
draftInput.addEventListener('input', syncComposer);
draftInput.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && editingItem) {
    event.preventDefault();
    endEditing();
    return;
  }
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  appendDraft();
});

form.addEventListener('submit', (event) => event.preventDefault());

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

  showMessages({ scrollToEnd: true });
  report(errors.length ? [...new Set(errors)].join(' ') : 'Archivos añadidos al chat.', Boolean(errors.length));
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
    if (button === 'record-video-device') {
      const [file] = picker.files;
      picker.value = '';
      if (capture?.kind === 'camera' && file) void reviewNativeVideo(capture, file);
      return;
    }
    void addFiles(picker, prepare);
  });
}

function openCapture(kind) {
  if (!loaded || busy || capture) return null;

  const request = { kind, controller: new AbortController() };
  capture = request;
  if (kind === 'camera') {
    captureDialog.dataset.mode = kind;
    byId('capture-title').textContent = 'Cámara';
    captureStatus.textContent = 'Abriendo la cámara…';
    cameraModes.hidden = false;
    cameraFlip.hidden = false;
    shutter.hidden = false;
    setCameraMode(request, 'photo');
    captureDialog.showModal();
  } else {
    composer.hidden = true;
    recordingPanel.hidden = false;
    recordingMeter.hidden = false;
    audioPreview.hidden = true;
    setIconAction(finishAudio, 'pause', 'Detener y escuchar audio');
    finishAudio.disabled = true;
    recordingTime.textContent = '0:00';
    updateWave('');
    report('Activando el micrófono…');
    byId('cancel-audio').focus({ preventScroll: true });
  }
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
  if (request.kind === 'camera') {
    cameraPreview.srcObject = null;
    cameraPanel.hidden = true;
    captureReview.hidden = true;
    clearMedia(captureReview);
    sendCapture.hidden = true;
    discardCapture.hidden = true;
    if (captureDialog.open) captureDialog.close();
  } else {
    recordingPanel.hidden = true;
    clearMedia(audioPreview);
    composer.hidden = false;
  }
  syncControls();
  (request.kind === 'camera' ? openCamera : startAudio).focus({ preventScroll: true });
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
  cameraFlip.disabled = !ready || Boolean(working || recording);
  const flipLabel = request.facing === 'user' ? 'Cambiar a la cámara trasera' : 'Cambiar a la cámara frontal';
  cameraFlip.setAttribute('aria-label', flipLabel);
  cameraFlip.title = flipLabel;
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

async function startCameraPreview(request, facing, required = false) {
  const stream = await mediaStream({
    video: { ...cameraSettings, facingMode: required ? { exact: facing } : { ideal: facing } },
  });
  if (capture !== request) {
    stopStream(stream);
    return;
  }
  request.stream = stream;
  request.facing = stream.getVideoTracks()[0]?.getSettings?.().facingMode ?? facing;
  cameraPanel.hidden = false;
  cameraPreview.srcObject = stream;
}

function showCameraError(request, error) {
  request.nativeVideo = true;
  byId('record-video-device').hidden = false;
  captureStatus.textContent = captureError(error, 'la cámara');
  syncCamera(request);
}

openCamera.addEventListener('click', async () => {
  const request = openCapture('camera');
  if (!request) return;
  try {
    await startCameraPreview(request, 'environment');
  } catch (error) {
    if (capture === request) showCameraError(request, error);
  }
});

cameraFlip.addEventListener('click', async () => {
  const request = capture;
  if (request?.kind !== 'camera' || !request.ready || request.working || request.recording) return;
  const previousFacing = request.facing;
  const nextFacing = previousFacing === 'user' ? 'environment' : 'user';
  request.ready = false;
  request.working = true;
  request.previewNotice = '';
  syncCamera(request);
  captureStatus.textContent = 'Cambiando de cámara…';
  cameraPreview.srcObject = null;
  stopStream(request.stream);
  request.stream = null;

  try {
    await startCameraPreview(request, nextFacing, true);
  } catch (error) {
    if (capture !== request) return;
    request.previewNotice = ['NotFoundError', 'OverconstrainedError'].includes(error.name)
      ? 'La otra cámara no está disponible.'
      : 'No se pudo cambiar de cámara.';
    try {
      await startCameraPreview(request, previousFacing);
    } catch (restoreError) {
      if (capture !== request) return;
      request.working = false;
      showCameraError(request, restoreError);
    }
  }
});

cameraPreview.addEventListener('playing', () => {
  if (!capture?.stream || capture.ready || cameraPreview.srcObject !== capture.stream) return;
  capture.ready = true;
  capture.working = false;
  captureStatus.textContent = capture.previewNotice ?? '';
  syncCamera(capture);
});

async function takePhoto(request) {
  request.working = true;
  syncCamera(request);
  captureStatus.textContent = 'Preparando la foto…';

  try {
    reviewCapture(request, await encodePhoto(cameraPreview, cameraPreview.videoWidth, cameraPreview.videoHeight, 'Foto de cámara'));
  } catch (error) {
    if (capture === request) finishCapture(error.message, true);
  }
}

function reviewCapture(request, entry) {
  if (capture !== request || !entry) return;
  request.recording = null;
  request.preview = entry;
  stopStream(request.stream);
  request.stream = null;
  cameraPreview.srcObject = null;
  cameraPanel.hidden = true;
  cameraModes.hidden = true;
  cameraFlip.hidden = true;
  shutter.hidden = true;
  stopRecording.hidden = true;
  cameraTime.hidden = true;
  byId('record-video-device').hidden = true;
  captureReview.append(mediaElement(entry, entry.kind === 'photo' ? 'Foto capturada' : 'Vídeo capturado'));
  captureReview.hidden = false;
  captureStatus.textContent = 'Revisa la captura antes de enviarla.';
  sendCapture.textContent = entry.kind === 'photo' ? 'Enviar foto' : 'Enviar vídeo';
  sendCapture.hidden = false;
  discardCapture.hidden = false;
  sendCapture.focus({ preventScroll: true });
}

async function reviewNativeVideo(request, file) {
  request.working = true;
  syncCamera(request);
  captureStatus.textContent = 'Preparando el vídeo…';
  try {
    reviewCapture(request, await videoFromFile(file));
  } catch (error) {
    if (capture !== request) return;
    request.working = false;
    syncCamera(request);
    captureStatus.textContent = error.message;
  }
}

sendCapture.addEventListener('click', () => {
  if (capture?.kind !== 'camera' || !capture.preview) return;
  try {
    addCapturedEntry(capture, capture.preview, 'Captura añadida al chat.');
  } catch (error) {
    captureStatus.textContent = error.message;
  }
});
discardCapture.addEventListener('click', cancelCapture);

function addCapturedEntry(request, entry, message) {
  if (capture !== request) return;
  request.recording = null;
  if (entry) {
    addMedia(entry);
    showMessages({ scrollToEnd: true });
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
      finishAudio.disabled = false;
      report('Grabando audio…');
    }

    const entry = await session.finished;
    if (isVideo) {
      reviewCapture(request, entry);
    } else if (capture === request && entry) {
      request.recording = null;
      request.preview = entry;
      recordingMeter.hidden = true;
      audioPreview.append(mediaElement(entry, 'Vista previa de la grabación de voz'));
      audioPreview.hidden = false;
      setIconAction(finishAudio, 'send', 'Enviar audio');
      finishAudio.disabled = false;
      finishAudio.focus({ preventScroll: true });
      report('Audio listo para escuchar, enviar o descartar.');
    }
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

startAudio.addEventListener('click', () => {
  if (draftInput.value.trim()) {
    appendDraft();
    draftInput.focus();
  } else {
    void startRecording('audio');
  }
});
byId('cancel-audio').addEventListener('click', cancelCapture);
finishAudio.addEventListener('click', () => {
  const request = capture;
  if (request?.kind !== 'audio') return;
  if (request.preview) {
    try {
      addCapturedEntry(request, request.preview, 'Audio añadido al chat.');
    } catch (error) {
      report(error.message, true);
    }
  } else if (request.recording) {
    finishAudio.disabled = true;
    report('Preparando el audio…');
    request.recording.stop();
  }
});

stopRecording.addEventListener('click', () => {
  if (!capture?.recording) return;
  capture.working = true;
  shutter.disabled = true;
  stopRecording.disabled = true;
  captureStatus.textContent = 'Preparando la grabación…';
  capture.recording.stop();
});

function cancelCapture() {
  if (capture) finishCapture(capture.preview ? 'Captura descartada.' : capture.kind === 'camera' && !capture.recording ? 'Cámara cerrada.' : 'Grabación descartada.');
}

closeButton.addEventListener('click', cancelCapture);
captureDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  cancelCapture();
});
captureDialog.addEventListener('close', () => {
  if (!captureDialog.open && capture?.kind === 'camera') cancelCapture();
});
window.addEventListener('pagehide', closeCapture);

async function connect() {
  try {
    backend = await import('./firebase.js');
  } catch (error) {
    console.error('Error al cargar Firebase:', error);
    report('No se pudo cargar Firebase. Revisa tu conexión y recarga el editor.', true);
    return;
  }
  try {
    await selectDay(currentDay);
  } catch (error) {
    console.error('Error al iniciar el editor del calendario:', error);
    report('No se pudo iniciar el editor. Recarga la página para volver a intentarlo.', true);
  }
}

void connect();



