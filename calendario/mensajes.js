import { makePlayer } from './audio.js';

export const calendarStoragePrefix = 'calendario-adviento:';

export const photoLimit = 2 * 1024 * 1024;
export const audioLimit = 5 * 1024 * 1024;
export const dailyLimit = 8 * 1024 * 1024;
export const videoLimit = dailyLimit;
export const mediaNames = { photo: 'Imagen', audio: 'Audio', video: 'Vídeo' };

const mediaFormats = {
  photo: { pattern: /^data:image\/jpeg;base64,/, limit: photoLimit },
  audio: { pattern: /^data:(?:audio\/[a-z0-9.+-]+|application\/ogg);base64,/i, limit: audioLimit },
  video: { pattern: /^data:video\/(?:mp4|webm|ogg|quicktime|3gpp2?|x-m4v);base64,/i, limit: videoLimit },
};

export function dataSize(data) {
  const base64 = data.slice(data.indexOf(',') + 1);
  return Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : Number(base64.endsWith('=')));
}

function entries(value) {
  return value && typeof value === 'object' ? Object.values(value) : [];
}

function normalizeItem(entry) {
  if (entry?.kind === 'text') {
    const text = typeof entry.text === 'string' ? entry.text.trim().slice(0, 6000) : '';
    return text ? { kind: 'text', text } : null;
  }
  if (typeof entry?.data !== 'string' || !Object.hasOwn(mediaFormats, entry.kind)) return null;
  const { pattern, limit } = mediaFormats[entry.kind];
  const bytes = dataSize(entry.data);
  if (!pattern.test(entry.data) || bytes <= 0 || bytes > limit) return null;
  return {
    kind: entry.kind,
    data: entry.data,
    name: typeof entry.name === 'string' ? entry.name.trim().slice(0, 120) : '',
    ...(entry.kind === 'photo' && entry.puzzle === true && { puzzle: true }),
    ...(entry.kind === 'audio' && /^[0-9]{48}$/.test(entry.waveform) && { waveform: entry.waveform }),
    ...(entry.kind === 'audio' && Number.isFinite(entry.duration) && entry.duration > 0 && { duration: entry.duration }),
  };
}

export function normalizeMessage(value) {
  const items = value?.items && typeof value.items === 'object'
    ? entries(value.items)
    : [{ kind: 'text', text: value?.text }, ...entries(value?.media)];
  return {
    title: typeof value?.title === 'string' ? value.title.trim().slice(0, 120) : '',
    items: items.map(normalizeItem).filter(Boolean),
  };
}

let photoViewer;

function showPhoto(source, label) {
  if (!photoViewer) {
    photoViewer = document.createElement('dialog');
    photoViewer.className = 'photo-viewer';
    photoViewer.setAttribute('aria-label', 'Imagen a pantalla completa');
    photoViewer.innerHTML = `
      <img alt="">
      <form method="dialog">
        <button type="submit" aria-label="Cerrar imagen" title="Cerrar imagen" autofocus>×</button>
      </form>
    `;
    photoViewer.addEventListener('click', (event) => {
      if (event.target === photoViewer) photoViewer.close();
    });
    photoViewer.addEventListener('close', () => {
      if (!photoViewer.open) photoViewer.querySelector('img').removeAttribute('src');
    });
    document.body.append(photoViewer);
  }

  const image = photoViewer.querySelector('img');
  image.src = source;
  image.alt = label;
  if (!photoViewer.open) photoViewer.showModal();
}

export function mediaElement(entry, label) {
  if (entry.kind === 'audio') return makePlayer(entry, label);

  if (entry.kind === 'video') {
    const video = document.createElement('video');
    video.className = 'message-video';
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = entry.data;
    video.setAttribute('aria-label', label);
    return video;
  }

  const zoom = document.createElement('button');
  zoom.type = 'button';
  zoom.className = 'photo-zoom';
  zoom.setAttribute('aria-label', `Ver ${label.toLowerCase()} a pantalla completa`);
  zoom.title = 'Ver a pantalla completa';
  const image = document.createElement('img');
  image.className = 'message-photo';
  image.src = entry.data;
  image.alt = label;
  const mark = document.createElement('span');
  mark.className = 'photo-zoom-mark';
  mark.setAttribute('aria-hidden', 'true');
  zoom.append(image, mark);
  zoom.addEventListener('click', () => showPhoto(entry.data, label));
  return zoom;
}

export function clearMedia(container) {
  container.querySelectorAll('audio, video').forEach((player) => player.pause());
  container.replaceChildren();
}


