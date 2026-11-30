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

document.querySelector('#app').innerHTML = `
  <header class="hero">
    <div class="wrap hero-copy">
      <p class="hero-dates"><span aria-hidden="true">✦</span> 1 — 25 de diciembre</p>
      <h1>Calendario<br>de <em>Adviento</em></h1>
      <p class="hero-description">Abre un regalo cada día hasta Navidad.</p>
    </div>
  </header>
  <main class="wrap calendar">
    <aside class="simulation" hidden>
      <p></p>
      <a href="../">Volver a la fecha real</a>
    </aside>
    <section aria-labelledby="calendar-title">
      <div class="calendar-heading">
        <div>
          <h2 id="calendar-title">Los regalos de diciembre</h2>
          <p class="calendar-status" aria-live="polite"></p>
        </div>
        <div class="availability">
          <span class="availability-count" aria-hidden="true"></span>
          <progress max="${gifts.length}" value="0" aria-label="Regalos disponibles"></progress>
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
      <form method="dialog"><button autofocus>Cerrar regalo</button></form>
    </div>
  </dialog>
`;

const giftList = document.querySelector('.gifts');
const calendarStatus = document.querySelector('.calendar-status');
const availabilityCount = document.querySelector('.availability-count');
const progress = document.querySelector('progress');
const dialog = document.querySelector('.gift-dialog');
const giftDate = dialog.querySelector('.gift-date');
const giftTitle = dialog.querySelector('#gift-title');
const giftMessage = dialog.querySelector('#gift-message');

if (isSimulation) {
  const notice = document.querySelector('.simulation');
  notice.hidden = false;
  notice.querySelector('p').textContent = simulatedDay === null
    ? 'Usa un día del 1 al 25 en la ruta, por ejemplo /d?12. Se está usando la fecha real.'
    : `Modo de prueba · ${simulatedDay} de diciembre`;
}

giftList.innerHTML = gifts.map((_, index) => `
  <li>
    <button class="gift" type="button" data-day="${index + 1}">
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
  return `calendario-adviento:${year}:${day}`;
}

function loadOpened(year) {
  try {
    const days = gifts.map((_, index) => index + 1);
    return new Set(days.filter((day) => localStorage.getItem(storageKey(year, day)) === '1'));
  } catch {
    return new Set();
  }
}

function updateGiftButton(button, today) {
  const day = Number(button.dataset.day);
  const locked = day > availableDays;
  const wasOpened = opened.has(day) && !locked;
  const status = locked ? 'Bloqueado' : wasOpened ? 'Ya abierto' : 'Disponible';
  const isToday = day === today;

  button.setAttribute('aria-label', `${day} de diciembre. ${status}${isToday ? '. Hoy' : ''}`);
  button.setAttribute('aria-disabled', String(locked));
  button.classList.toggle('is-opened', wasOpened);
  button.classList.toggle('is-today', isToday);
}

function refreshCalendar() {
  const now = new Date();
  const year = now.getFullYear();
  const day = simulatedDay ?? (now.getMonth() === 11 ? now.getDate() : 0);

  if (simulatedDay === null && displayedYear !== year) {
    opened = loadOpened(year);
  }

  if (displayedYear !== year || displayedDay !== day) {
    displayedYear = year;
    displayedDay = day;
    availableDays = Math.min(day, gifts.length);

    if (availableDays === 0) {
      calendarStatus.textContent = 'El primer regalo se desbloquea el 1 de diciembre.';
    } else if (availableDays === gifts.length) {
      calendarStatus.textContent = '¡Ya puedes abrir todos los regalos!';
    } else {
      calendarStatus.textContent = `Ya puedes abrir los regalos hasta el ${availableDays} de diciembre.`;
    }

    availabilityCount.textContent = `${availableDays} de ${gifts.length} disponibles`;
    progress.value = availableDays;
    giftButtons.forEach((button) => updateGiftButton(button, displayedDay));
  }

  if (simulatedDay === null) {
    clearTimeout(refreshTimer);
    const midnight = new Date(year, now.getMonth(), now.getDate() + 1);
    refreshTimer = setTimeout(refreshCalendar, midnight - now);
  }
}

giftList.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;

  refreshCalendar();
  const day = Number(button.dataset.day);
  if (day > availableDays) return;

  const [title, message] = gifts[day - 1];
  giftDate.textContent = `${day} de diciembre`;
  giftTitle.textContent = title;
  giftMessage.textContent = message;
  dialog.showModal();

  opened.add(day);
  updateGiftButton(button, displayedDay);

  if (simulatedDay === null) {
    try {
      localStorage.setItem(storageKey(displayedYear, day), '1');
    } catch {
      // The gift still opens when storage is unavailable.
    }
  }
});

if (simulatedDay === null) {
  window.addEventListener('focus', refreshCalendar);
  window.addEventListener('storage', (event) => {
    if (event.key !== null && !event.key.startsWith(`calendario-adviento:${displayedYear}:`)) return;
    opened = loadOpened(displayedYear);
    giftButtons.forEach((button) => updateGiftButton(button, displayedDay));
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshCalendar();
  });
}

refreshCalendar();
