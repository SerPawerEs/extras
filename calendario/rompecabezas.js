const size = 3;
const positions = Array.from({ length: size ** 2 }, (_, index) => index);
const solvedInSession = new Set();

function imageId(data) {
  let hash = 2166136261;
  for (let index = 0; index < data.length; index++) {
    hash = Math.imul(hash ^ data.charCodeAt(index), 16777619);
  }
  return `${data.length}-${(hash >>> 0).toString(36)}`;
}

function isSolved(order) {
  return order.every((piece, index) => piece === index);
}

function shuffledPositions() {
  const order = [...positions];
  for (let index = order.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [order[index], order[other]] = [order[other], order[index]];
  }
  if (isSolved(order)) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

export function photoPuzzle(data, storagePrefix, label, renderPhoto) {
  const key = storagePrefix + imageId(data);
  if (solvedInSession.has(key)) return renderPhoto();
  try {
    if (localStorage.getItem(key) === '1') return renderPhoto();
  } catch {
    // The puzzle remains playable when storage is unavailable.
  }

  const panel = document.createElement('section');
  panel.className = 'photo-puzzle';
  panel.setAttribute('aria-label', `Rompecabezas de ${label.toLowerCase()}`);
  const instructions = document.createElement('p');
  instructions.textContent = 'Selecciona dos piezas para intercambiar sus posiciones.';
  const board = document.createElement('div');
  board.className = 'puzzle-board';
  board.style.setProperty('--puzzle-image', `url("${data}")`);
  const status = document.createElement('p');
  status.className = 'puzzle-status';
  status.setAttribute('role', 'status');
  panel.append(instructions, board, status);

  const image = new Image();
  image.addEventListener('load', () => {
    board.style.aspectRatio = `${image.naturalWidth} / ${image.naturalHeight}`;
  }, { once: true });
  image.src = data;

  const order = shuffledPositions();
  let selected = null;
  const buttons = positions.map((index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => choose(index));
    board.append(button);
    return button;
  });

  function draw(index) {
    const piece = order[index];
    const column = piece % size;
    const row = Math.floor(piece / size);
    buttons[index].style.backgroundPosition = `${column * 50}% ${row * 50}%`;
    buttons[index].setAttribute('aria-label', `Casilla ${index + 1}, pieza ${piece + 1}`);
  }

  function choose(index) {
    if (selected === null) {
      selected = index;
      buttons[index].setAttribute('aria-pressed', 'true');
      return;
    }

    const first = selected;
    buttons[first].setAttribute('aria-pressed', 'false');
    selected = null;
    if (first === index) return;
    [order[first], order[index]] = [order[index], order[first]];
    draw(first);
    draw(index);

    if (isSolved(order)) {
      solvedInSession.add(key);
      try {
        localStorage.setItem(key, '1');
      } catch {
        // Completion is still remembered for this session.
      }
      const photo = renderPhoto();
      board.replaceWith(photo);
      instructions.hidden = true;
      status.textContent = '¡Rompecabezas resuelto!';
      photo.focus({ preventScroll: true });
    } else {
      status.textContent = `Piezas de las casillas ${first + 1} y ${index + 1} intercambiadas.`;
    }
  }

  positions.forEach(draw);
  return panel;
}
