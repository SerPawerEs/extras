const gifts = [
  ['Luces encendidas', 'Enciende las luces del árbol o de una ventana y tómate un minuto para disfrutarlas.'],
  ['Un recuerdo navideño', 'Busca una foto de otra Navidad y comparte con alguien la historia que hay detrás.'],
  ['Sube el volumen', 'Pon tu canción navideña favorita y deja que suene hasta el final.'],
  ['Algo calentito', 'Prepara tu bebida caliente favorita y regálate una pausa sin mirar el reloj.'],
  ['Un mensaje inesperado', 'Escríbele a alguien con quien hace tiempo no hablas y dile qué recuerdo te trajo hasta aquí.'],
  ['Un adorno hecho a mano', 'Dobla o recorta una estrella de papel y ponla en un lugar donde puedas verla.'],
  ['Paseo de diciembre', 'Date una vuelta por tu barrio y elige la decoración que más te guste.'],
  ['Un plato para compartir', 'Piensa en un plato que te recuerde a casa e invita a alguien a prepararlo contigo.'],
  ['Una pequeña ayuda', 'Hazle un favor a alguien sin esperar a que te lo pida.'],
  ['Navidad de película', 'Elige una película para ver en compañía y deja que la otra persona escoja qué comer.'],
  ['Una carta de gratitud', 'Anota tres cosas que le agradeces a alguien. Si te animas, mándale la nota.'],
  ['Diciembre en una foto', 'Fotografía un detalle que quieras recordar de esta época del año.'],
  ['Un dulce compartido', 'Guarda un pedacito de tu postre favorito para alguien que lo disfrute contigo.'],
  ['Una historia de familia', 'Pregúntale a alguien qué tradición navideña recuerda de su infancia.'],
  ['Una tarde de juegos', 'Saca un juego de mesa o una baraja e invita a alguien a jugar una partida.'],
  ['Envuelve con cariño', 'Reutiliza papel para envolver un detalle y añade una nota escrita a mano.'],
  ['Un gesto para un vecino', 'Saluda a un vecino y deséale felices fiestas cuando se crucen.'],
  ['Una tradición nueva', 'Inventa algo sencillo que te gustaría repetir el próximo diciembre.'],
  ['Quince minutos de calma', 'Silencia las notificaciones y dedica un rato a algo que te guste.'],
  ['Un regalo que no se envuelve', 'Ofrece tu tiempo para escuchar, acompañar o ayudar a alguien que lo necesite.'],
  ['Una receta con historia', 'Pídele a alguien que te enseñe una receta que siempre aparece en su mesa de Navidad.'],
  ['Una llamada pendiente', 'Llama a una persona que extrañes y cuéntale algo bueno que te haya pasado este mes.'],
  ['Un deseo para el otro año', 'Escribe algo que quieras cuidar o cultivar el próximo año y guarda la nota.'],
  ['Nochebuena', 'Antes de que termine la noche, comparte con alguien tu momento favorito de este diciembre.'],
  ['¡Feliz Navidad!', 'Que hoy encuentres tiempo para disfrutar lo que más te alegra y compartirlo con quienes quieres.'],
];

const isSimulation = document.body.hasAttribute('data-simulation');
const dayQuery = window.location.search.slice(1);
const simulatedDay = isSimulation && /^(?:0?[1-9]|1\d|2[0-5])$/.test(dayQuery)
  ? Number(dayQuery)
  : null;
const storagePrefix = simulatedDay === null ? 'calendario-adviento:' : 'calendario-adviento:prueba:';
const giftStatusLabels = {
  future: 'Bloqueado por fecha',
  waiting: 'Requiere abrir el regalo anterior',
  ready: 'Disponible',
  opened: 'Ya abierto',
};

document.querySelector('#app').innerHTML = `
  <main class="wrap calendar">
    <nav class="calendar-nav" aria-label="Calendario de Adviento">
      <a href="../">Volver al inicio</a>
    </nav>
    <aside class="simulation" hidden>
      <p></p>
      <a href="../regalos/">Volver a la fecha real</a>
    </aside>
    <section aria-labelledby="calendar-title">
      <div class="calendar-heading">
        <div>
          <h1 id="calendar-title">Los regalos de diciembre</h1>
          <p class="calendar-status" aria-live="polite"></p>
        </div>
        <div class="opening-progress">
          <span class="opening-count" aria-hidden="true"></span>
          <progress max="${gifts.length}" value="0" aria-label="Regalos abiertos"></progress>
        </div>
      </div>
      <ol class="gifts" role="list"></ol>
    </section>
  </main>
  <dialog class="gift-dialog" aria-labelledby="gift-title" aria-describedby="gift-message">
    <div class="gift-dialog-content">
      <span class="dialog-star" aria-hidden="true">✦</span>
      <p class="gift-date"></p>
      <h2 id="gift-title"></h2>
      <p id="gift-message"></p>
      <form method="dialog"><button autofocus></button></form>
    </div>
  </dialog>
`;

const giftList = document.querySelector('.gifts');
const calendarStatus = document.querySelector('.calendar-status');
const openingCount = document.querySelector('.opening-count');
const progress = document.querySelector('progress');
const dialog = document.querySelector('.gift-dialog');
const giftDate = dialog.querySelector('.gift-date');
const giftTitle = dialog.querySelector('#gift-title');
const giftMessage = dialog.querySelector('#gift-message');
const dialogButton = dialog.querySelector('button');

if (isSimulation) {
  const notice = document.querySelector('.simulation');
  notice.hidden = false;
  notice.querySelector('p').textContent = simulatedDay === null
    ? 'Usa un día del 1 al 25 en la ruta, por ejemplo /d?12. Se está usando la fecha real.'
    : `Modo de prueba · ${simulatedDay} de diciembre`;
}

giftList.innerHTML = gifts.map((_, index) => `
  <li>
    <button class="gift" type="button" data-day="${index + 1}" aria-haspopup="dialog">
      <span class="gift-ribbon" aria-hidden="true"><span></span></span>
      <span class="gift-number" aria-hidden="true">${index + 1}</span>
      <span class="gift-marker" aria-hidden="true"><span></span></span>
    </button>
  </li>
`).join('');

const giftButtons = Array.from(giftList.querySelectorAll('button'));
let availableDays = 0;
let opened = new Set();
let displayedYear;
let displayedDay;
let refreshTimer;

function storageKey(year, day) {
  return `${storagePrefix}${year}:${day}`;
}

function loadOpened(year) {
  try {
    const days = gifts.map((_, index) => index + 1);
    return new Set(days.filter((day) => localStorage.getItem(storageKey(year, day)) === '1'));
  } catch {
    return new Set();
  }
}

function giftState(day) {
  if (day > availableDays) return 'future';
  if (opened.has(day)) return 'opened';
  if (day === 1 || opened.has(day - 1)) return 'ready';
  return 'waiting';
}

function renderGiftStates() {
  for (const button of giftButtons) {
    const day = Number(button.dataset.day);
    const state = giftState(day);
    const isToday = day === displayedDay;

    button.dataset.state = state;
    button.setAttribute('aria-label', `${day} de diciembre. ${giftStatusLabels[state]}${isToday ? '. Hoy' : ''}`);
    button.classList.toggle('is-today', isToday);
  }

  const openedCount = [...opened].filter((day) => day <= availableDays).length;
  openingCount.textContent = `${openedCount} de ${gifts.length} abiertos`;
  progress.value = openedCount;
}

function refreshCalendar() {
  const now = new Date();
  const year = now.getFullYear();
  const day = simulatedDay ?? (now.getMonth() === 11 ? now.getDate() : 0);

  if (displayedYear !== year) {
    opened = loadOpened(year);
  }

  if (displayedYear !== year || displayedDay !== day) {
    displayedYear = year;
    displayedDay = day;
    availableDays = Math.min(day, gifts.length);

    if (availableDays === 0) {
      calendarStatus.textContent = 'El primer regalo se desbloquea el 1 de diciembre.';
    } else if (availableDays === 1) {
      calendarStatus.textContent = 'El primer regalo ya está disponible.';
    } else if (availableDays === gifts.length) {
      calendarStatus.textContent = 'Los 25 días están desbloqueados. Abre los regalos en orden.';
    } else {
      calendarStatus.textContent = `Los días 1 al ${availableDays} están desbloqueados. Abre los regalos en orden.`;
    }

    renderGiftStates();
  }

  if (simulatedDay === null) {
    clearTimeout(refreshTimer);
    const midnight = new Date(year, now.getMonth(), now.getDate() + 1);
    refreshTimer = setTimeout(refreshCalendar, midnight - now);
  }
}

function showGiftDialog(day, title, message, buttonLabel) {
  giftDate.textContent = `${day} de diciembre`;
  giftTitle.textContent = title;
  giftMessage.textContent = message;
  dialogButton.textContent = buttonLabel;
  dialog.showModal();
}

giftList.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  refreshCalendar();
  const day = Number(button.dataset.day);
  const state = giftState(day);

  if (state === 'future') {
    showGiftDialog(day, 'Todavía no es el día', `Este regalo se desbloquea el ${day} de diciembre.`, 'Entendido');
    return;
  }
  if (state === 'waiting') {
    showGiftDialog(day, 'Abre el regalo anterior', `Abre el regalo del día ${day - 1} para poder abrir este.`, 'Entendido');
    return;
  }

  const [title, message] = gifts[day - 1];
  showGiftDialog(day, title, message, 'Cerrar regalo');
  if (state === 'opened') return;
  opened.add(day);
  renderGiftStates();

  try {
    localStorage.setItem(storageKey(displayedYear, day), '1');
  } catch {
    // The gift still opens when storage is unavailable.
  }
});

window.addEventListener('storage', (event) => {
  if (event.key !== null && !event.key.startsWith(`${storagePrefix}${displayedYear}:`)) return;
  opened = loadOpened(displayedYear);
  renderGiftStates();
});

if (simulatedDay === null) {
  window.addEventListener('focus', refreshCalendar);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCalendar();
  });
}

refreshCalendar();
