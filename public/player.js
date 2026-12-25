// Ein einziger offizieller YouTube-Player für die ganze Seite. Er wird nur verschoben, nie neu
// eingehängt, deshalb läuft das Video beim Weiterblättern im Miniplayer weiter.
const dock = document.getElementById('dock');
const frame = document.getElementById('frame');
const title = document.getElementById('mini-title');

let api;
let ready;
let anchor = null;
let current = null;
let handlers = {};
let ticker;

function loadApi() {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { api = undefined; s.remove(); reject(new Error('blocked')); };
    document.head.append(s);
  });
  return api;
}

function create(id, start) {
  return loadApi().then((YT) => new Promise((resolve) => {
    const p = new YT.Player('yt', {
      videoId: id, width: '100%', height: '100%',
      // Bewusst youtube.com statt youtube-nocookie.com: nur so erkennt der Player ein angemeldetes Konto.
      host: 'https://www.youtube.com',
      playerVars: { autoplay: 1, playsinline: 1, rel: 0, start, origin: location.origin, hl: 'de' },
      events: {
        onReady: () => resolve(p),
        onStateChange: ({ data }) => {
          clearInterval(ticker);
          if (data === 1) ticker = setInterval(report, 5000);
          if (data === 2) report();
          if (data === 0) { report(); handlers.onEnd?.(); }
        },
        onError: ({ data }) => handlers.onError?.(data),
      },
    });
  }));
}

function report() {
  const p = player.instance;
  if (p?.getCurrentTime && current) handlers.onProgress?.(current.id, p.getCurrentTime());
}

function place() {
  if (!anchor?.isConnected) return;
  const r = anchor.getBoundingClientRect();
  Object.assign(dock.style, {
    left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, width: `${r.width}px`, height: `${r.height}px`,
  });
}
const observer = new ResizeObserver(place);
addEventListener('resize', place);

export const player = {
  instance: null,
  get current() { return current; },

  async play(video, { start = 0, href, ...h } = {}) {
    if (current && player.instance) report();
    const same = current?.id === video.id;
    handlers = h;
    current = { ...video, href };
    title.textContent = video.title || 'Video';
    title.href = href;
    dock.hidden = false;
    if (same && player.instance) {
      if (start) player.instance.seekTo(start, true);
      return;
    }
    if (player.instance) { player.instance.loadVideoById({ videoId: video.id, startSeconds: start }); return; }
    if (!ready) ready = create(video.id, start);
    const first = video.id;
    try {
      player.instance = await ready;
    } catch {
      ready = undefined;
      if (current) handlers.onError?.('blocked');
      return;
    }
    if (!current) player.instance.stopVideo();
    else if (current.id !== first) player.instance.loadVideoById({ videoId: current.id });
  },

  attach(el, mode) {
    observer.disconnect();
    anchor = el;
    dock.className = mode;
    observer.observe(el);
    observer.observe(document.body);
    place();
  },
  // Beim Verlassen der Videoseite: weiterlaufen lassen oder stoppen.
  detach() {
    if (!anchor) return;
    const wasShort = dock.className === 'short';
    observer.disconnect();
    anchor = null;
    dock.removeAttribute('style');
    dock.className = 'mini';
    const state = player.instance?.getPlayerState?.();
    if (wasShort || !player.instance || state === 0 || state === 2 || state === 5) player.close();
  },
  close() {
    report();
    clearInterval(ticker);
    player.instance?.stopVideo?.();
    current = null;
    handlers = {};
    dock.hidden = true;
  },
  hideVideo() { dock.hidden = true; player.instance?.stopVideo?.(); clearInterval(ticker); },
  seek(sec) { player.instance?.seekTo(sec, true); player.instance?.playVideo(); },
  skip(by) { const p = player.instance; if (p) p.seekTo(Math.max(0, p.getCurrentTime() + by), true); },
  toggle() { const p = player.instance; if (p) (p.getPlayerState() === 1 ? p.pauseVideo() : p.playVideo()); },
  mute() { const p = player.instance; if (p) (p.isMuted() ? p.unMute() : p.mute()); },
  replay() { player.seek(0); },
  fullscreen() { if (document.fullscreenElement) document.exitFullscreen(); else frame.requestFullscreen?.(); },
};

document.getElementById('mini-close').addEventListener('click', () => player.close());
addEventListener('pagehide', report);
