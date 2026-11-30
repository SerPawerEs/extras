export const waveLength = 48;

const plainWave = Array.from({ length: waveLength }, (_, index) =>
  Math.round(2 + 7 * Math.abs(Math.sin(index * 0.72) * Math.cos(index * 0.11))),
).join('');

export function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return '–:––';
  const elapsed = Math.max(0, Math.floor(seconds));
  return `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
}

export function makeWaveform(container) {
  const bars = Array.from({ length: waveLength }, () => document.createElement('span'));
  container.replaceChildren(...bars);

  return (peaks) => {
    bars.forEach((bar, index) => {
      bar.style.setProperty('--amplitude', `${15 + (Number(peaks[index]) || 0) * 9}%`);
    });
  };
}

export function packWaveform(samples) {
  if (!samples.length) return '';

  return Array.from({ length: waveLength }, (_, index) => {
    const start = Math.floor(index * samples.length / waveLength);
    const end = Math.ceil((index + 1) * samples.length / waveLength);
    let peak = 0;
    for (let sample = start; sample < end; sample++) peak = Math.max(peak, samples[sample]);
    return Math.round(Math.min(1, peak) * 9);
  }).join('');
}

export async function analyzeAudio(blob) {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return {};

  let context;
  try {
    context = new Audio();
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    const channel = decoded.getChannelData(0);
    const peaks = Array.from({ length: waveLength }, (_, index) => {
      const start = Math.floor(index * channel.length / waveLength);
      const end = Math.floor((index + 1) * channel.length / waveLength);
      const stride = Math.max(1, Math.floor((end - start) / 2000));
      let peak = 0;
      for (let sample = start; sample < end; sample += stride) peak = Math.max(peak, Math.abs(channel[sample]));
      return Math.round(Math.min(1, peak * 1.45) * 9);
    });
    return { waveform: peaks.join(''), duration: decoded.duration };
  } catch {
    return {};
  } finally {
    if (context) void context.close().catch(() => {});
  }
}

export function makePlayer(entry, label) {
  const player = document.createElement('div');
  player.className = 'audio-player';
  player.setAttribute('role', 'group');
  player.setAttribute('aria-label', label);
  player.innerHTML = `
    <div class="audio-pill">
      <button type="button" class="audio-toggle" aria-label="Reproducir"><span aria-hidden="true"></span></button>
      <div class="audio-track">
        <div class="wave-bars" aria-hidden="true"></div>
        <input class="audio-seek" type="range" min="0" max="1000" value="0" aria-label="Posición del audio" disabled>
      </div>
      <span class="audio-time" aria-hidden="true"></span>
    </div>
    <audio preload="metadata"></audio>
    <p class="audio-error" role="status" hidden>El navegador no pudo reproducir este audio.</p>
  `;

  const audio = player.querySelector('audio');
  const toggle = player.querySelector('button');
  const seek = player.querySelector('input');
  const time = player.querySelector('.audio-time');
  const error = player.querySelector('.audio-error');
  const wave = player.querySelector('.wave-bars');
  makeWaveform(wave)(entry.waveform || plainWave);
  const bars = [...wave.children];
  audio.src = entry.data;

  function sync() {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : entry.duration;
    const canSeek = Number.isFinite(duration) && duration > 0;
    const fraction = canSeek ? Math.min(1, audio.currentTime / duration) : 0;

    seek.disabled = !canSeek;
    seek.value = Math.round(fraction * 1000);
    seek.setAttribute('aria-valuetext', `${formatTime(audio.currentTime)} de ${formatTime(duration)}`);
    bars.forEach((bar, index) => bar.classList.toggle('is-played', index < fraction * bars.length));
    time.textContent = formatTime(audio.currentTime > 0 && !audio.ended ? audio.currentTime : duration);
    const playing = !audio.paused && !audio.ended;
    toggle.classList.toggle('is-playing', playing);
    toggle.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
  }

  function showError() {
    error.hidden = false;
    sync();
  }

  toggle.addEventListener('click', () => {
    error.hidden = true;
    if (!audio.paused && !audio.ended) {
      audio.pause();
      return;
    }
    player.closest('.gift-media, #editor-media')?.querySelectorAll('audio').forEach((other) => {
      if (other !== audio) other.pause();
    });
    void audio.play().catch(showError);
  });

  seek.addEventListener('input', () => {
    const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : entry.duration;
    if (duration) audio.currentTime = duration * Number(seek.value) / 1000;
  });

  for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'playing', 'pause', 'ended']) {
    audio.addEventListener(event, sync);
  }
  audio.addEventListener('error', showError);
  sync();
  return player;
}
