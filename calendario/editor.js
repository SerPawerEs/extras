import { formatTime, makeWaveform } from './audio.js';
import { audioFromFile, encodePhoto, mediaStream, photoFromFile, recordAudio, stopStream } from './captura.js';
import { clearMedia, dailyLimit, dataSize, mediaElement, normalizeMessage } from './mensajes.js';

const byId = (id) => document.getElementById(id);
const access = byId('editor-access');
const login = byId('editor-login');
const loginButton = login.querySelector('button');
const accessStatus = byId('access-status');
const content = byId('editor-content');
const signout = byId('editor-signout');
const form = byId('message-form');
const fields = byId('editor-fields');
const dayPicker = byId('editor-day');
const status = byId('editor-status');
const photosInput = byId('photos-input');
const audioInput = byId('audio-input');
const mediaList = byId('editor-media');
const cameraPanel = byId('camera-panel');
const cameraPreview = byId('camera-preview');
const takePhoto = byId('take-photo');
const recordingPanel = byId('recording-panel');
const recordingTime = byId('recording-time');
const updateWave = makeWaveform(byId('recording-wave'));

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
  signout.disabled = busy || capturing;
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
    const label = entry.name || (entry.kind === 'photo' ? `Imagen ${index + 1}` : `Audio ${index + 1}`);
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'editor-action';
    button.textContent = 'Quitar';
    button.setAttribute('aria-label', `Quitar ${label}`);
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

function addMedia(entry) {
  const bytes = media.reduce((total, item) => total + dataSize(item.data), dataSize(entry.data));
  if (bytes > dailyLimit) throw new Error('Los archivos de un regalo pueden pesar hasta 8 MB en total.');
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
  const title = form.elements.title.value.trim();
  const text = form.elements.text.value.trim();
  const message = title || text || media.length
    ? { ...(title && { title }), ...(text && { text }), ...(media.length && { media }) }
    : null;
  setBusy(true);
  report('Guardando en Firebase…');

  try {
    await backend.saveMessage(currentDay, message);
    if (ticket !== version) return;
    dirty = false;
    report(message ? `Se guardó el mensaje del día ${currentDay}.` : `El día ${currentDay} vuelve a usar el mensaje original.`);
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

byId('choose-photos').addEventListener('click', () => photosInput.click());
byId('choose-audio').addEventListener('click', () => audioInput.click());
photosInput.addEventListener('change', () => void addFiles(photosInput, photoFromFile));
audioInput.addEventListener('change', () => void addFiles(audioInput, audioFromFile));

function closeCamera() {
  stopStream(camera);
  camera = null;
  cameraPreview.srcObject = null;
  cameraPanel.hidden = true;
  syncControls();
}

function captureError(error, device) {
  if (error.name === 'NotAllowedError') return `El navegador no concedió acceso a ${device}.`;
  if (error.name === 'NotFoundError') return `No se encontró ${device} en el dispositivo.`;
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
    report('Encuadra la imagen y toma la foto.');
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

byId('start-recording').addEventListener('click', async () => {
  const ticket = version;
  setBusy(true);
  const stop = byId('stop-recording');

  try {
    const session = await recordAudio((peaks, seconds) => {
      if (ticket !== version) return;
      updateWave(peaks);
      recordingTime.textContent = formatTime(seconds);
    });
    if (ticket !== version) {
      session.stop(true);
      void session.finished.catch(() => {});
      return;
    }
    recording = session;
    stop.disabled = false;
    recordingPanel.hidden = false;
    setBusy(false);
    report('Grabando audio…');
    recordingPanel.scrollIntoView({ block: 'nearest' });

    const entry = await session.finished;
    if (ticket !== version) return;
    if (entry) {
      addMedia(entry);
      showMedia();
    }
    report(entry ? 'Grabación lista para guardar.' : 'Grabación descartada.');
  } catch (error) {
    if (ticket === version) report(captureError(error, 'el micrófono'), true);
  } finally {
    if (ticket === version) {
      recording = null;
      recordingPanel.hidden = true;
      setBusy(false);
    }
  }
});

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
    const [client, authClient] = await Promise.all([
      import('./firebase.js'),
      import('https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js'),
    ]);
    backend = client;
    const auth = authClient.getAuth(client.app);
    loginButton.disabled = false;

    login.addEventListener('submit', async (event) => {
      event.preventDefault();
      loginButton.disabled = true;
      accessStatus.textContent = 'Iniciando sesión…';
      try {
        await authClient.signInWithEmailAndPassword(auth, login.elements.email.value.trim(), login.elements.password.value);
        login.elements.password.value = '';
      } catch {
        accessStatus.textContent = 'No se pudo iniciar sesión. Comprueba la cuenta y que Firebase Authentication esté habilitado.';
      } finally {
        loginButton.disabled = false;
      }
    });

    signout.addEventListener('click', async () => {
      if (dirty && !window.confirm('¿Cerrar la sesión sin guardar?')) return;
      try {
        await authClient.signOut(auth);
      } catch {
        if (content.hidden) accessStatus.textContent = 'No se pudo cerrar la sesión. Vuelve a intentarlo.';
        else report('No se pudo cerrar la sesión. Vuelve a intentarlo.', true);
      }
    });

    authClient.onAuthStateChanged(auth, async (user) => {
      const ticket = ++version;
      closeCamera();
      recording?.stop(true);
      recording = null;
      recordingPanel.hidden = true;
      clearMedia(mediaList);
      dirty = false;
      loaded = false;
      setBusy(false);
      content.hidden = true;
      access.hidden = false;
      login.hidden = Boolean(user);
      signout.hidden = !user;
      if (!user) {
        accessStatus.textContent = 'Inicia sesión con una cuenta autorizada para editar.';
        return;
      }

      accessStatus.textContent = 'Comprobando permisos de edición…';
      try {
        const allowed = await client.canEdit(user.uid);
        if (ticket !== version) return;
        if (!allowed) {
          accessStatus.textContent = `La cuenta ${user.uid} todavía no está autorizada para editar mensajes.`;
          return;
        }
        access.hidden = true;
        content.hidden = false;
        void selectDay(currentDay);
      } catch {
        if (ticket === version) accessStatus.textContent = 'No se pudieron consultar los permisos de Firebase. Revisa las reglas de editores.';
      }
    });
  } catch {
    accessStatus.textContent = 'No se pudo conectar con Firebase. Comprueba tu conexión y recarga esta página.';
  }
}

void connect();
