import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { getDatabase, get, ref, set } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js';

export const app = initializeApp({
  apiKey: 'AIzaSyDOHimOH-Tew8I62OrIfh-aHlE1juOZ2NA',
  authDomain: 'database-3c232.firebaseapp.com',
  databaseURL: 'https://database-3c232-default-rtdb.firebaseio.com',
  projectId: 'database-3c232',
  appId: '1:591401839388:web:14afcbc9f38fa52e1468d9',
}, 'calendario-adviento');

const db = getDatabase(app);
const calendarPath = 'calendarioAdviento';

export async function loadMessage(day) {
  const snapshot = await get(ref(db, `${calendarPath}/mensajes/${day}`));
  return snapshot.val();
}

export function saveMessage(day, message) {
  return set(ref(db, `${calendarPath}/mensajes/${day}`), message);
}

export async function canEdit(uid) {
  const snapshot = await get(ref(db, `${calendarPath}/editores/${uid}`));
  return snapshot.val() === true;
}
