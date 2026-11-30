import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { getDatabase, get, ref, set } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js';
import { dailyLimit, dataSize, normalizeMessage } from './mensajes.js';

const app = initializeApp({
  apiKey: 'AIzaSyDOHimOH-Tew8I62OrIfh-aHlE1juOZ2NA',
  authDomain: 'database-3c232.firebaseapp.com',
  databaseURL: 'https://database-3c232-default-rtdb.firebaseio.com',
  projectId: 'database-3c232',
  appId: '1:591401839388:web:14afcbc9f38fa52e1468d9',
}, 'calendario-adviento');

const db = getDatabase(app);

function messageRef(day) {
  if (!Number.isInteger(day) || day < 1 || day > 25) {
    throw new RangeError('El día debe estar entre el 1 y el 25 de diciembre.');
  }
  return ref(db, `calendarioAdviento/mensajes/${day}`);
}

export async function loadMessage(day) {
  const snapshot = await get(messageRef(day));
  return snapshot.val();
}

export async function saveMessage(day, draft) {
  const { title, text, media } = normalizeMessage(draft);
  const bytes = media.reduce((total, item) => total + dataSize(item.data), 0);
  if (bytes > dailyLimit) throw new RangeError('Los archivos de un regalo pueden pesar hasta 8 MB en total.');

  const message = title || text || media.length
    ? { ...(title && { title }), ...(text && { text }), ...(media.length && { media }) }
    : null;
  await set(messageRef(day), message);
  return message !== null;
}
