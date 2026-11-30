import { makePlayer } from './audio.js';

export const photoLimit = 2 * 1024 * 1024;
export const audioLimit = 5 * 1024 * 1024;
export const dailyLimit = 8 * 1024 * 1024;
export const photoPattern = /^data:image\/jpeg;base64,/;
export const audioPattern = /^data:(?:audio\/[a-z0-9.+-]+|application\/ogg);base64,/i;

export function dataSize(data) {
  const base64 = data.slice(data.indexOf(',') + 1);
  return Math.floor(base64.length * 3 / 4) - (base64.endsWith('==') ? 2 : Number(base64.endsWith('=')));
}

export function normalizeMessage(value) {
  return {
    title: typeof value?.title === 'string' ? value.title.trim().slice(0, 120) : '',
    text: typeof value?.text === 'string' ? value.text.trim().slice(0, 6000) : '',
    media: (value?.media && typeof value.media === 'object' ? Object.values(value.media) : [])
      .filter((entry) => {
        if (typeof entry?.data !== 'string') return false;
        if (entry.kind === 'photo') return photoPattern.test(entry.data) && dataSize(entry.data) <= photoLimit;
        return entry.kind === 'audio' && audioPattern.test(entry.data) && dataSize(entry.data) <= audioLimit;
      })
      .map((entry) => ({
        kind: entry.kind,
        data: entry.data,
        name: typeof entry.name === 'string' ? entry.name.slice(0, 120) : '',
        ...(entry.kind === 'audio' && /^[0-9]{48}$/.test(entry.waveform) && { waveform: entry.waveform }),
        ...(entry.kind === 'audio' && Number.isFinite(entry.duration) && entry.duration > 0 && { duration: entry.duration }),
      })),
  };
}

export function mediaElement(entry, label) {
  if (entry.kind === 'audio') return makePlayer(entry, label);

  const image = document.createElement('img');
  image.className = 'message-photo';
  image.src = entry.data;
  image.alt = label;
  return image;
}

export function clearMedia(container) {
  container.querySelectorAll('audio').forEach((audio) => audio.pause());
  container.replaceChildren();
}
