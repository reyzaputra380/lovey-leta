import './style.css';
import LZString from 'lz-string';
import {
  isSupabaseConfigured,
  saveCardToSupabase,
  fetchCardFromSupabase,
  markCardOpenedInSupabase,
  incrementCardReactionInSupabase,
} from './supabase.js';

const FOOTER_TEXT = 'Made by Mbledos, Naufal Dzaky Jayasasmita & Afreyza Tri Ananda Putra';

const DEFAULT_DATA = {
  cardId: '',
  recipient: 'Aya',
  sender: 'Reyza',
  game: 'scratch', // 'scratch' | 'catch'
  theme: 'rose', // 'rose' | 'midnight'
  defaultView: 'auto', // 'auto' | 'mobile' | 'desktop'
  title: 'Happy Anniversary Sayang!',
  caption: 'Our favorite moment 💕',
  secret:
    'Makasih udah selalu ada dan bikin hari-hariku jauh lebih berwarna. Love you more than words can say!',
  letter:
    'Hai sayang,\n\nCuma mau bilang makasih banyak udah sabar, pengertian, dan selalu jadi tempat pulang paling nyaman buat aku.\n\nSemoga kita terus bareng, ketawa bareng, dan ngelewatin banyak hal seru ke depannya ya. You mean the world to me! ❤️',
  photo: '',
  photoId: '',
  reactionsCount: 0,
};

const appEl = document.getElementById('app');

function detectViewportMode() {
  return window.innerWidth < 768 ? 'mobile' : 'desktop';
}

const state = {
  view: 'landing', // 'landing' | 'builder' | 'recipient'
  recipientPhase: 'gate', // 'gate' | 'reveal'
  viewMode: detectViewportMode(), // 'mobile' | 'desktop'
  modeLocked: false,
  isFullscreen: false,
  previewDevice: detectViewportMode(), // 'mobile' | 'desktop'
  previewPhase: 'reveal', // 'gate' | 'reveal'
  previewMode: false,
  loadingCard: false,
  loadError: '',
  data: { ...DEFAULT_DATA },
  shareUrl: '',
  photoStats: '',
};

let activeCleanup = null;

function cleanupActive() {
  if (typeof activeCleanup === 'function') {
    activeCleanup();
    activeCleanup = null;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function uint8ToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodePayload(data) {
  const textPayload = {
    r: data.recipient,
    s: data.sender,
    g: data.game,
    t: data.theme,
    v: data.defaultView || 'auto',
    h: data.title,
    c: data.caption,
    n: data.secret,
    l: data.letter,
    p: data.photoId || '',
  };
  const compressed = LZString.compressToUint8Array(JSON.stringify(textPayload));
  return uint8ToBase64Url(compressed);
}

function decodePayload(encoded) {
  const clean = String(encoded || '').trim();
  if (!clean) return null;

  let raw = null;
  try {
    raw = LZString.decompressFromUint8Array(base64UrlToUint8(clean));
  } catch {
    raw = null;
  }

  // Fallback for legacy compressToEncodedURIComponent links (repairing spaces -> '+')
  if (!raw) {
    try {
      raw = LZString.decompressFromEncodedURIComponent(clean.replace(/ /g, '+'));
    } catch {
      raw = null;
    }
  }

  try {
    if (!raw) return null;
    const p = JSON.parse(raw);
    let photo = '';
    if (p.p) {
      try {
        photo = localStorage.getItem(`loveyleta_photo_${p.p}`) || '';
      } catch {
        photo = '';
      }
    }
    const dv = p.v === 'mobile' || p.v === 'desktop' ? p.v : 'auto';
    return {
      recipient: p.r || DEFAULT_DATA.recipient,
      sender: p.s || DEFAULT_DATA.sender,
      game: p.g === 'catch' ? 'catch' : 'scratch',
      theme: p.t === 'midnight' ? 'midnight' : 'rose',
      defaultView: dv,
      title: p.h || DEFAULT_DATA.title,
      caption: p.c || DEFAULT_DATA.caption,
      secret: p.n || DEFAULT_DATA.secret,
      letter: p.l || DEFAULT_DATA.letter,
      photo,
      photoId: p.p || '',
    };
  } catch {
    return null;
  }
}

function compressImageToWebP(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak didukung.'));
      img.onload = () => {
        const maxWidth = 800;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const webpDataUrl = canvas.toDataURL('image/webp', 0.75);
        resolve({
          dataUrl: webpDataUrl,
          width,
          height,
          kb: Math.max(1, Math.round((webpDataUrl.length * 3) / 4 / 1024)),
        });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function spawnHeartParticle(x, y, customEmoji = null) {
  const particles = ['❤️', '💖', '💕', '✨', '💗', '🩷', '🌹'];
  const el = document.createElement('span');
  el.className = 'fx';
  el.textContent = customEmoji || particles[Math.floor(Math.random() * particles.length)];
  const dx = `${Math.round((Math.random() - 0.5) * 110)}px`;
  el.style.left = `${x - 12}px`;
  el.style.top = `${y - 12}px`;
  el.style.setProperty('--dx', dx);
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1450);
}

function vibrate(pattern) {
  try {
    if (navigator && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported environments
  }
}

function buildShareUrl(data) {
  const hash = encodePayload(data);
  const url = new URL(window.location.href);
  url.searchParams.delete('c');
  url.hash = `d=${hash}`;
  return url.toString();
}

function buildCloudShareUrl(cardId) {
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set('c', cardId);
  return url.toString();
}

function applyDefaultViewFromData(data) {
  if (data.defaultView === 'mobile' || data.defaultView === 'desktop') {
    state.viewMode = data.defaultView;
    state.modeLocked = true;
  } else {
    state.viewMode = detectViewportMode();
    state.modeLocked = false;
  }
}

function parseRouteFromHash() {
  const hash = window.location.hash || '';
  if (hash.startsWith('#d=')) {
    const decoded = decodePayload(hash.slice(3));
    if (decoded) {
      state.data = { ...DEFAULT_DATA, ...decoded };
      state.view = 'recipient';
      state.recipientPhase = 'gate';
      state.previewMode = false;
      state.loadError = '';
      applyDefaultViewFromData(decoded);
      return true;
    }
    state.view = 'recipient';
    state.previewMode = false;
    state.loadError =
      'Tautan kejutan (#d=...) terpotong atau rusak saat disalin. Minta pengirim mengirim ulang tautan atau aktifkan Supabase agar link lebih pendek.';
    return true;
  }
  return false;
}

async function initRoute() {
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash || '';
  const cloudId =
    params.get('c')?.trim() || (hash.startsWith('#c=') ? hash.slice(3).trim() : '');

  if (cloudId) {
    if (!isSupabaseConfigured()) {
      state.view = 'recipient';
      state.loadError =
        'Kartu ini memakai link Cloud Supabase (?c=...), tetapi VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY belum dikonfigurasi.';
      render();
      return;
    }

    state.view = 'recipient';
    state.loadingCard = true;
    state.loadError = '';
    render();

    try {
      const card = await fetchCardFromSupabase(cloudId);
      state.loadingCard = false;
      if (!card) {
        state.loadError = 'Kartu kejutan tidak ditemukan atau tautan sudah tidak valid.';
      } else {
        state.data = { ...DEFAULT_DATA, ...card };
        state.recipientPhase = 'gate';
        state.previewMode = false;
        applyDefaultViewFromData(card);
      }
    } catch (err) {
      state.loadingCard = false;
      state.loadError = `Gagal memuat kartu dari Supabase: ${err.message}`;
    }
    render();
    return;
  }

  parseRouteFromHash();
  render();
}

/* =========================================================
   PROPER FULLSCREEN CONTROLLER (NATIVE API + THEATER FALLBACK)
   ========================================================= */
async function setFullscreen(enabled) {
  state.isFullscreen = enabled;
  try {
    if (enabled && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    } else if (!enabled && document.fullscreenElement && document.exitFullscreen) {
      await document.exitFullscreen();
    }
  } catch {
    // Fallback gracefully to fixed .is-fullscreen theater layout if native fullscreen is restricted
  }
  const shell = document.querySelector('.app-shell');
  shell?.classList.toggle('is-fullscreen', state.isFullscreen);
  const fsBtn = document.getElementById('nav-fs-btn');
  if (fsBtn) {
    fsBtn.classList.toggle('active', state.isFullscreen);
    fsBtn.innerHTML = state.isFullscreen
      ? '✕ <span class="fs-label">Keluar</span>'
      : '⛶ <span class="fs-label">Fullscreen</span>';
  }
}

document.addEventListener('fullscreenchange', () => {
  const nativeActive = Boolean(document.fullscreenElement);
  if (!nativeActive && state.isFullscreen) {
    state.isFullscreen = false;
    document.querySelector('.app-shell')?.classList.remove('is-fullscreen');
    const fsBtn = document.getElementById('nav-fs-btn');
    if (fsBtn) {
      fsBtn.classList.remove('active');
      fsBtn.innerHTML = '⛶ <span class="fs-label">Fullscreen</span>';
    }
  }
});

/* =========================================================
   PERSISTENT SHELL & AMBIENT BOKEH / PETALS
   ========================================================= */
let ambientLayer = null;

function createAmbientLayer() {
  const layer = document.createElement('div');
  layer.className = 'ambient-bg';

  const bokehSpecs = [
    { size: 120, left: '8%', top: '18%', dur: '14s' },
    { size: 170, left: '78%', top: '12%', dur: '18s' },
    { size: 95, left: '66%', top: '72%', dur: '13s' },
    { size: 140, left: '14%', top: '76%', dur: '16s' },
    { size: 80, left: '46%', top: '34%', dur: '15s' },
  ];
  for (const b of bokehSpecs) {
    const orb = document.createElement('span');
    orb.className = 'bokeh';
    orb.style.width = `${b.size}px`;
    orb.style.height = `${b.size}px`;
    orb.style.left = b.left;
    orb.style.top = b.top;
    orb.style.setProperty('--dur', b.dur);
    layer.appendChild(orb);
  }

  const petalIcons = ['🌸', '🌹', '🩷', '✨', '🌷'];
  for (let i = 0; i < 10; i += 1) {
    const p = document.createElement('span');
    p.className = 'petal';
    p.textContent = petalIcons[i % petalIcons.length];
    p.style.left = `${(i * 10 + 4) % 96}%`;
    p.style.setProperty('--dur', `${11 + (i % 5) * 2.4}s`);
    p.style.setProperty('--delay', `${-(i * 1.9)}s`);
    p.style.setProperty('--sway', `${(i % 2 === 0 ? 1 : -1) * (35 + (i % 4) * 18)}px`);
    layer.appendChild(p);
  }

  return layer;
}

function getEffectiveShellMode() {
  if (state.view === 'builder' && window.innerWidth >= 768) {
    return 'desktop';
  }
  return state.viewMode;
}

function getSwitcherActiveMode() {
  if (state.view === 'builder' && window.innerWidth >= 768) {
    return state.previewDevice;
  }
  return state.viewMode;
}

function renderShell(innerHtml, { showPreviewBar = false } = {}) {
  cleanupActive();
  if (!ambientLayer) {
    ambientLayer = createAmbientLayer();
  }

  const theme = state.data.theme === 'midnight' ? 'midnight' : 'rose';
  const shellMode = getEffectiveShellMode();
  const switcherMode = getSwitcherActiveMode();

  const previewBanner = showPreviewBar
    ? `<div class="preview-bar">
        <span>👀 Live Preview • ${state.viewMode === 'mobile' ? 'Mobile 390px' : 'Desktop Full'}</span>
        <div class="preview-bar-actions">
          <button type="button" class="pill-alt" id="preview-toggle-phase-btn">
            ${state.recipientPhase === 'gate' ? 'Lompat ke Reveal 💌' : 'Ulang Minigame 🎮'}
          </button>
          <button type="button" id="exit-preview-btn">← Kembali ke Editor</button>
        </div>
      </div>`
    : '';

  const stageBody =
    shellMode === 'mobile'
      ? `
      <div class="mobile-device-frame">
        ${previewBanner}
        <main class="mobile-scroll" id="view-root">
          ${innerHtml}
        </main>
        <footer class="site-footer">${FOOTER_TEXT}</footer>
      </div>
    `
      : `
      ${previewBanner}
      <main id="view-root" style="width:100%;display:flex;flex-direction:column;align-items:center;">
        ${innerHtml}
      </main>
    `;

  appEl.innerHTML = `
    <div class="app-shell ${state.isFullscreen ? 'is-fullscreen' : ''}" data-theme="${theme}" data-view-mode="${shellMode}">
      <header class="topnav">
        <button type="button" class="nav-brand" id="nav-home-btn" title="Loveyleta">💌 Loveyleta</button>
        <div class="nav-actions">
          <div class="view-switcher" role="group" aria-label="${
            state.view === 'builder' ? 'Device Preview Toggle' : 'View Mode Switcher'
          }">
            <button type="button" class="${switcherMode === 'mobile' ? 'active' : ''}" data-switch-mode="mobile">
              📱 Mobile
            </button>
            <button type="button" class="${switcherMode === 'desktop' ? 'active' : ''}" data-switch-mode="desktop">
              💻 Desktop
            </button>
          </div>
          <button type="button" class="icon-chip ${state.isFullscreen ? 'active' : ''}" id="nav-fs-btn" title="Mode Fullscreen">
            ${
              state.isFullscreen
                ? '✕ <span class="fs-label">Keluar</span>'
                : '⛶ <span class="fs-label">Fullscreen</span>'
            }
          </button>
          <button type="button" class="icon-chip" id="nav-theme-btn" style="padding:0;width:36px;" title="Ganti Tema (Sweet Rose / Midnight)">
            ${theme === 'midnight' ? '🌙' : '🌸'}
          </button>
        </div>
      </header>

      <div class="main-stage">
        ${stageBody}
      </div>

      ${shellMode === 'desktop' ? `<footer class="site-footer">${FOOTER_TEXT}</footer>` : ''}
    </div>
  `;

  const shellEl = appEl.querySelector('.app-shell');
  shellEl?.prepend(ambientLayer);

  document.getElementById('nav-home-btn')?.addEventListener('click', () => {
    if (
      state.view === 'recipient' &&
      !state.previewMode &&
      (window.location.hash.startsWith('#d=') ||
        window.location.hash.startsWith('#c=') ||
        window.location.search.includes('c='))
    ) {
      window.history.replaceState(null, '', window.location.pathname);
    }
    state.loadError = '';
    state.loadingCard = false;
    state.previewMode = false;
    state.view = 'landing';
    render();
  });

  document.getElementById('nav-fs-btn')?.addEventListener('click', () => {
    setFullscreen(!state.isFullscreen);
  });

  document.getElementById('nav-theme-btn')?.addEventListener('click', () => {
    state.data.theme = state.data.theme === 'midnight' ? 'rose' : 'midnight';
    if (state.view === 'builder') {
      const sel = document.querySelector('select[name="theme"]');
      if (sel) sel.value = state.data.theme;
      shellEl?.setAttribute('data-theme', state.data.theme);
      const chip = document.getElementById('nav-theme-btn');
      if (chip) chip.textContent = state.data.theme === 'midnight' ? '🌙' : '🌸';
      updateBuilderLivePreview();
    } else {
      render();
    }
  });

  document.querySelectorAll('[data-switch-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-switch-mode');
      state.modeLocked = true;
      if (state.view === 'builder' && window.innerWidth >= 768) {
        state.previewDevice = next;
        document.querySelectorAll('[data-switch-mode]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-switch-mode') === next);
        });
        document.querySelectorAll('[data-preview-device]').forEach((b) => {
          b.classList.toggle('active', b.getAttribute('data-preview-device') === next);
        });
        updateBuilderLivePreview();
      } else {
        state.viewMode = next;
        state.previewDevice = next;
        render();
      }
    });
  });

  if (showPreviewBar) {
    document.getElementById('preview-toggle-phase-btn')?.addEventListener('click', () => {
      state.recipientPhase = state.recipientPhase === 'gate' ? 'reveal' : 'gate';
      render();
    });
    document.getElementById('exit-preview-btn')?.addEventListener('click', async () => {
      state.previewMode = false;
      state.view = 'builder';
      if (state.isFullscreen) {
        await setFullscreen(false);
      }
      render();
    });
  }
}

/* =========================================================
   VIEW 1: LANDING & TEMPLATE / VIEW MODE SELECTOR
   ========================================================= */
function renderLanding() {
  const theme = state.data.theme;
  const isDesktop = state.viewMode === 'desktop';

  const themePickerHtml = `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <p class="section-label">1. Pilih Tema Kartu</p>
      <div class="themes" role="radiogroup" aria-label="Pilih Tema">
        <button type="button" class="theme-opt ${theme === 'rose' ? 'active' : ''}" data-theme-pick="rose">
          <div class="swatch rose">🌸</div>
          <b>Sweet Rose</b>
          <small>Pastel Rose &amp; Crimson</small>
        </button>
        <button type="button" class="theme-opt ${theme === 'midnight' ? 'active' : ''}" data-theme-pick="midnight">
          <div class="swatch midnight">🌙</div>
          <b>Midnight Aesthetic</b>
          <small>Dark Romantic &amp; Glow</small>
        </button>
      </div>
    </div>
  `;

  const modePickerHtml = `
    <div style="display:flex;flex-direction:column;gap:8px;">
      <p class="section-label">2. Pilih Mode Tampilan</p>
      <div class="mode-choice-grid" role="radiogroup" aria-label="Pilih Mode Layar">
        <button type="button" class="mode-choice-btn ${state.viewMode === 'desktop' ? 'active' : ''}" data-landing-mode="desktop">
          <span>💻</span>
          <div><b>Desktop Wide</b><small>Scrapbook &amp; Split Screen</small></div>
        </button>
        <button type="button" class="mode-choice-btn ${state.viewMode === 'mobile' ? 'active' : ''}" data-landing-mode="mobile">
          <span>📱</span>
          <div><b>Mobile (390px)</b><small>Tampilan HP Vertikal</small></div>
        </button>
      </div>
    </div>
  `;

  const featuresHtml = `
    <div class="feature-list">
      <div class="feature-item"><span>🪙</span><div><b>Scratch Card / Catch Hearts</b><small>Minigame seru sebelum kejutan terbuka</small></div></div>
      <div class="feature-item"><span>📸</span><div><b>3D Flippable Polaroid</b><small>Foto kenangan + catatan rahasia di baliknya</small></div></div>
      <div class="feature-item"><span>✉️</span><div><b>Amplop Surat Cinta</b><small>Amplop interaktif + partikel hati saat diklik</small></div></div>
    </div>
  `;

  if (isDesktop) {
    renderShell(`
      <section class="desktop-landing glass-panel">
        <div class="desktop-landing-left">
          <span class="pill" style="align-self:flex-start;">💌 Digital Interactive Gift Card</span>
          <h1 class="brand-hero">Loveyleta</h1>
          <p class="tagline">Kirim Kejutan Bucin Interaktif</p>
          <p class="sub">
            Buat kartu ucapan romantis dengan minigame seru, polaroid 3D berbalut catatan rahasia, dan amplop surat cinta—cukup bagikan satu tautan.
          </p>
          ${themePickerHtml}
          ${modePickerHtml}
          <div class="row" style="margin-top:6px;">
            <button type="button" class="btn" id="start-builder-btn">Buat Kejutan Sekarang ✨</button>
            <button type="button" class="btn ghost" id="try-demo-btn">Demo Fullscreen 👀</button>
          </div>
        </div>

        <div class="desktop-landing-right">
          <div class="mini-scrapbook-demo">
            <div class="mini-pol-card">
              <div class="img-box">🫶</div>
              <span>Our favorite moment 💕</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <span class="pill" style="align-self:flex-start;">Special For You ✨</span>
              <div style="font-family:'Caveat',cursive;font-size:28px;color:var(--accent);line-height:1.05;">
                Happy Anniversary Sayang!
              </div>
              <p class="hint">Mendukung mode Desktop Fullscreen &amp; Mobile 390px sesuai pilihan Anda.</p>
            </div>
          </div>
          ${featuresHtml}
        </div>
      </section>
    `);
  } else {
    renderShell(`
      <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;">
        <div class="hero-emoji">💌</div>
        <h1 class="brand-hero" style="font-size:44px;">Loveyleta</h1>
        <p class="tagline" style="font-size:18px;">Kirim Kejutan Bucin Interaktif</p>
        <p class="sub">Buat kartu ucapan romantis dengan minigame seru, polaroid 3D rahasia, dan amplop surat cinta dalam satu link.</p>
      </div>
      ${themePickerHtml}
      ${modePickerHtml}
      ${featuresHtml}
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:auto;">
        <button type="button" class="btn" id="start-builder-btn">Buat Kejutan Sekarang ✨</button>
        <button type="button" class="btn ghost" id="try-demo-btn">Coba Demo Fullscreen 👀</button>
      </div>
    `);
  }

  document.querySelectorAll('[data-theme-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.data.theme = btn.getAttribute('data-theme-pick');
      renderLanding();
    });
  });

  document.querySelectorAll('[data-landing-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-landing-mode');
      state.modeLocked = true;
      state.viewMode = next;
      state.previewDevice = next;
      renderLanding();
    });
  });

  document.getElementById('start-builder-btn')?.addEventListener('click', () => {
    state.view = 'builder';
    render();
  });

  document.getElementById('try-demo-btn')?.addEventListener('click', async () => {
    state.previewMode = true;
    state.recipientPhase = 'gate';
    state.view = 'recipient';
    render();
    await setFullscreen(true);
  });
}

/* =========================================================
   VIEW 2: INTERACTIVE CARD BUILDER (SPLIT-SCREEN ON DESKTOP)
   ========================================================= */
function buildPreviewMarkup() {
  const d = state.data;
  const polImg = d.photo
    ? `<img src="${escapeHtml(d.photo)}" alt="Foto polaroid" style="width:100%;height:100%;object-fit:cover;border-radius:4px;" />`
    : `📸`;

  if (state.previewDevice === 'mobile') {
    if (state.previewPhase === 'gate') {
      return `
        <div class="preview-phone-mock">
          <span class="pill">Hai, ${escapeHtml(d.recipient)} ${d.game === 'catch' ? '💖' : '💌'}</span>
          <b style="font-size:16px;">${
            d.game === 'catch' ? `Tangkap 8 Hati dari ${escapeHtml(d.sender)}!` : `Ada kejutan dari ${escapeHtml(d.sender)}!`
          }</b>
          <div style="width:100%;height:230px;border-radius:16px;background:linear-gradient(135deg,var(--accent2),var(--accent));display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:18px;box-shadow:0 10px 24px -8px rgba(0,0,0,0.3);">
            ${d.game === 'catch' ? '💖 💕 🩷 Catch Hearts Arena' : 'Gosok di sini ✨'}
          </div>
          <div class="meter"><i style="width:${d.game === 'catch' ? '62%' : '45%'}"></i></div>
          <small class="hint">${d.game === 'catch' ? '5 / 8 Love Meter' : '45% tergosok (auto-unlock 55%)'}</small>
        </div>
      `;
    }
    return `
      <div class="preview-phone-mock">
        <span class="pill">Special For You ✨</span>
        <div style="font-family:'Caveat',cursive;font-size:30px;color:var(--accent);line-height:1.05;">${escapeHtml(d.title)}</div>
        <small class="hint">Untuk <b>${escapeHtml(d.recipient)}</b> dari <b>${escapeHtml(d.sender)}</b></small>
        <div style="width:185px;background:#fff;color:#333;padding:10px 10px 12px;border-radius:6px;box-shadow:0 10px 22px -6px rgba(0,0,0,0.28);">
          <div style="width:100%;height:140px;border-radius:4px;background:linear-gradient(135deg,var(--accent2),var(--accent));display:flex;align-items:center;justify-content:center;font-size:44px;overflow:hidden;">
            ${polImg}
          </div>
          <div style="font-family:'Caveat',cursive;font-size:19px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(d.caption)}</div>
        </div>
        <div style="width:210px;background:var(--accent);color:#fff;border-radius:10px;padding:14px 10px;font-size:11px;font-weight:600;box-shadow:0 10px 20px -8px rgba(0,0,0,0.3);">
          💌 Ketuk amplop untuk membuka surat dari ${escapeHtml(d.sender)}
        </div>
      </div>
    `;
  }

  // Desktop Device Preview
  if (state.previewPhase === 'gate') {
    return `
      <div class="preview-desktop-mock" style="text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px;">
        <span class="pill">Hai, ${escapeHtml(d.recipient)} ${d.game === 'catch' ? '💖' : '💌'}</span>
        <b style="font-size:17px;">${
          d.game === 'catch' ? `Tangkap 8 Hati dari ${escapeHtml(d.sender)}!` : `Ada kejutan dari ${escapeHtml(d.sender)}!`
        }</b>
        <small class="hint">🖱️ Klik &amp; geser mouse/trackpad pada showcase card</small>
        <div style="width:100%;height:230px;border-radius:16px;background:linear-gradient(135deg,var(--accent2),var(--accent));display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:19px;">
          ${d.game === 'catch' ? '💖 💕 Wide Catch-the-Hearts Arena 🩷' : 'Wide Scratch Card Canvas ✨'}
        </div>
        <div class="meter"><i style="width:60%"></i></div>
      </div>
    `;
  }

  return `
    <div class="preview-desktop-mock">
      <div class="preview-desktop-spread">
        <div style="display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;">
          <span class="pill">Special For You ✨</span>
          <div style="position:relative;width:100%;max-width:170px;background:#fff;color:#333;padding:8px 8px 10px;border-radius:6px;box-shadow:0 10px 24px -8px rgba(0,0,0,0.3);">
            <div style="width:100%;height:125px;border-radius:4px;background:linear-gradient(135deg,var(--accent2),var(--accent));display:flex;align-items:center;justify-content:center;font-size:38px;overflow:hidden;">
              ${polImg}
            </div>
            <div style="font-family:'Caveat',cursive;font-size:16px;margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(d.caption)}</div>
          </div>
          <small class="hint" style="font-size:10px;">Back note: "${escapeHtml(d.secret.slice(0, 44))}${d.secret.length > 44 ? '...' : ''}"</small>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;text-align:left;">
          <div style="font-family:'Caveat',cursive;font-size:26px;color:var(--accent);line-height:1.05;">${escapeHtml(d.title)}</div>
          <small class="hint">Untuk <b>${escapeHtml(d.recipient)}</b> dari <b>${escapeHtml(d.sender)}</b></small>
          <div style="background:#FFFAF0;color:#3B2A2A;border-radius:8px;padding:10px;font-family:'Caveat',cursive;font-size:14px;line-height:1.35;max-height:110px;overflow:hidden;box-shadow:0 6px 14px -6px rgba(0,0,0,0.2);">
            ${escapeHtml(d.letter.slice(0, 120))}${d.letter.length > 120 ? '...' : ''}
          </div>
          <div style="display:flex;gap:4px;font-size:13px;">
            <span>❤️</span><span>💖</span><span>🥰</span><span>✨</span><span>🌹</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function updateBuilderLivePreview() {
  const stage = document.getElementById('live-preview-stage');
  if (stage) {
    stage.innerHTML = buildPreviewMarkup();
  }
}

function renderBuilder() {
  const d = state.data;
  const isSplitDesktop = getEffectiveShellMode() === 'desktop';

  const formHtml = `
    <div class="topbar">
      <button type="button" class="back" id="back-home-btn">← Beranda</button>
      <span style="font-weight:700;font-size:14px;">Interactive Card Builder</span>
      <button type="button" class="back" id="live-preview-btn">Fullscreen Preview ⛶</button>
    </div>

    <form class="form" id="builder-form">
      <div class="row">
        <label>
          Nama Penerima
          <input type="text" name="recipient" required maxlength="40" placeholder="Misal: Aya" value="${escapeHtml(d.recipient)}" />
        </label>
        <label>
          Nama Pengirim
          <input type="text" name="sender" required maxlength="40" placeholder="Misal: Reyza" value="${escapeHtml(d.sender)}" />
        </label>
      </div>

      <div class="row">
        <label>
          Pilihan Minigame
          <select name="game">
            <option value="scratch" ${d.game === 'scratch' ? 'selected' : ''}>🪙 Scratch Card (Gosok)</option>
            <option value="catch" ${d.game === 'catch' ? 'selected' : ''}>💖 Catch the Hearts (8 Hati)</option>
          </select>
        </label>
        <label>
          Tema Visual
          <select name="theme">
            <option value="rose" ${d.theme === 'rose' ? 'selected' : ''}>🌸 Sweet Rose</option>
            <option value="midnight" ${d.theme === 'midnight' ? 'selected' : ''}>🌙 Midnight Aesthetic</option>
          </select>
        </label>
      </div>

      <label>
        Default Tampilan Penerima (Bisa diubah kapan saja)
        <select name="defaultView">
          <option value="auto" ${d.defaultView === 'auto' ? 'selected' : ''}>✨ Otomatis (sesuai ukuran layar penerima)</option>
          <option value="desktop" ${d.defaultView === 'desktop' ? 'selected' : ''}>💻 Desktop Wide Scrapbook</option>
          <option value="mobile" ${d.defaultView === 'mobile' ? 'selected' : ''}>📱 Mobile Frame (390px)</option>
        </select>
      </label>

      <label>
        Hero Title
        <input type="text" name="title" required maxlength="80" placeholder="Happy Birthday / Happy Anniversary!" value="${escapeHtml(d.title)}" />
      </label>

      <label>
        Upload Foto Kenangan (Opsional)
        <input type="file" id="photo-input" accept="image/*" />
        <span class="hint" id="photo-hint">${
          d.photoStats
            ? escapeHtml(d.photoStats)
            : 'Otomatis dikompres ke WebP (max-width 800px, quality 0.75)'
        }</span>
        <img id="photo-preview" class="thumb ${d.photo ? 'show' : ''}" src="${escapeHtml(d.photo)}" alt="Preview foto polaroid" />
      </label>

      <label>
        Caption Depan Polaroid
        <input type="text" name="caption" maxlength="60" placeholder="Our favorite moment 💕" value="${escapeHtml(d.caption)}" />
      </label>

      <label>
        Catatan Rahasia Belakang Polaroid
        <textarea name="secret" maxlength="220" placeholder="Tulis pesan rahasia saat polaroid dibalik...">${escapeHtml(d.secret)}</textarea>
      </label>

      <label>
        Surat Cinta Lengkap (Di dalam Amplop)
        <textarea name="letter" rows="4" maxlength="1200" placeholder="Tulis surat cinta panjang untuk dia...">${escapeHtml(d.letter)}</textarea>
      </label>

      <div class="row">
        <button type="submit" class="btn" id="generate-link-btn">Generate Link Kejutan 🔗</button>
        <button type="button" class="btn ghost" id="toggle-preview-bottom">Live Preview Fullscreen ⛶</button>
      </div>

      <span class="hint" id="backend-mode-hint">${
        isSupabaseConfigured()
          ? '☁️ Supabase Backend aktif — foto & pesan akan tersimpan di cloud dengan link pendek.'
          : '🔗 Mode Stateless aktif — isi VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY untuk simpan foto & link pendek ke Supabase.'
      }</span>

      <div class="link-box ${state.shareUrl ? 'show' : ''}" id="share-box">
        <small id="share-box-title"><b>Link siap dikirim!</b> ${
          state.data.cardId
            ? '(Tersimpan di Supabase Cloud ☁️)'
            : '(Teks terkompresi via LZ-String di URL hash)'
        }</small>
        <input type="text" id="share-url-input" readonly value="${escapeHtml(state.shareUrl)}" />
        <div class="row">
          <button type="button" class="btn" id="copy-link-btn">Salin Link 📋</button>
          <button type="button" class="btn ghost" id="open-link-btn">Buka Link 🚀</button>
        </div>
        <span class="hint" id="copy-status"></span>
      </div>
    </form>
  `;

  if (isSplitDesktop) {
    renderShell(`
      <section class="builder-split">
        <div class="builder-form-panel glass-panel">
          ${formHtml}
        </div>
        <aside class="builder-preview-panel glass-panel">
          <div class="preview-controls">
            <span class="section-label">Real-Time Preview</span>
            <div class="view-switcher" role="group" aria-label="Device Preview Switcher">
              <button type="button" class="${state.previewDevice === 'mobile' ? 'active' : ''}" data-preview-device="mobile">📱 Mobile</button>
              <button type="button" class="${state.previewDevice === 'desktop' ? 'active' : ''}" data-preview-device="desktop">💻 Desktop</button>
            </div>
          </div>
          <div class="preview-controls">
            <div class="view-switcher" role="group" aria-label="Phase Preview Switcher">
              <button type="button" class="${state.previewPhase === 'gate' ? 'active' : ''}" data-preview-phase="gate">🎮 Phase 1: Gate</button>
              <button type="button" class="${state.previewPhase === 'reveal' ? 'active' : ''}" data-preview-phase="reveal">💌 Phase 2: Reveal</button>
            </div>
            <button type="button" class="btn ghost sm" id="expand-preview-btn">Fullscreen ⛶</button>
          </div>
          <div class="preview-stage-box" id="live-preview-stage">
            ${buildPreviewMarkup()}
          </div>
        </aside>
      </section>
    `);
  } else {
    renderShell(formHtml);
  }

  const form = document.getElementById('builder-form');

  const syncFromForm = () => {
    if (!form) return;
    const fd = new FormData(form);
    state.data.recipient = String(fd.get('recipient') || '').trim() || DEFAULT_DATA.recipient;
    state.data.sender = String(fd.get('sender') || '').trim() || DEFAULT_DATA.sender;
    state.data.game = fd.get('game') === 'catch' ? 'catch' : 'scratch';
    state.data.theme = fd.get('theme') === 'midnight' ? 'midnight' : 'rose';
    const dv = fd.get('defaultView');
    state.data.defaultView = dv === 'mobile' || dv === 'desktop' ? dv : 'auto';
    state.data.title = String(fd.get('title') || '').trim() || DEFAULT_DATA.title;
    state.data.caption = String(fd.get('caption') || '').trim() || DEFAULT_DATA.caption;
    state.data.secret = String(fd.get('secret') || '').trim() || DEFAULT_DATA.secret;
    state.data.letter = String(fd.get('letter') || '').trim() || DEFAULT_DATA.letter;
  };

  form?.addEventListener('input', () => {
    syncFromForm();
    updateBuilderLivePreview();
  });

  form?.addEventListener('change', (e) => {
    syncFromForm();
    if (e.target?.name === 'theme') {
      document.querySelector('.app-shell')?.setAttribute('data-theme', state.data.theme);
      const chip = document.getElementById('nav-theme-btn');
      if (chip) chip.textContent = state.data.theme === 'midnight' ? '🌙' : '🌸';
    }
    if (e.target?.name === 'defaultView' && (state.data.defaultView === 'mobile' || state.data.defaultView === 'desktop')) {
      state.previewDevice = state.data.defaultView;
      document.querySelectorAll('[data-preview-device]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-preview-device') === state.previewDevice);
      });
      document.querySelectorAll('[data-switch-mode]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-switch-mode') === state.previewDevice);
      });
    }
    updateBuilderLivePreview();
  });

  document.querySelectorAll('[data-preview-device]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.previewDevice = btn.getAttribute('data-preview-device');
      document.querySelectorAll('[data-preview-device]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-preview-device') === state.previewDevice);
      });
      document.querySelectorAll('[data-switch-mode]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-switch-mode') === state.previewDevice);
      });
      updateBuilderLivePreview();
    });
  });

  document.querySelectorAll('[data-preview-phase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.previewPhase = btn.getAttribute('data-preview-phase');
      document.querySelectorAll('[data-preview-phase]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-preview-phase') === state.previewPhase);
      });
      updateBuilderLivePreview();
    });
  });

  document.getElementById('photo-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const hintEl = document.getElementById('photo-hint');
    if (hintEl) hintEl.textContent = 'Mengompresi gambar ke WebP...';
    try {
      const compressed = await compressImageToWebP(file);
      const photoId = Math.random().toString(36).slice(2, 10);
      state.data.photo = compressed.dataUrl;
      state.data.photoId = photoId;
      state.data.photoStats = `Terkompresi: ${compressed.width}×${compressed.height}px WebP (~${compressed.kb} KB)`;
      try {
        localStorage.setItem(`loveyleta_photo_${photoId}`, compressed.dataUrl);
      } catch {
        // Ignore storage quota errors
      }
      const previewImg = document.getElementById('photo-preview');
      if (previewImg) {
        previewImg.src = compressed.dataUrl;
        previewImg.classList.add('show');
      }
      if (hintEl) hintEl.textContent = state.data.photoStats;
      updateBuilderLivePreview();
    } catch (err) {
      if (hintEl) hintEl.textContent = err.message || 'Gagal memproses gambar.';
    }
  });

  const openFullPreview = async () => {
    syncFromForm();
    state.modeLocked = true;
    state.viewMode = state.previewDevice;
    state.previewMode = true;
    state.recipientPhase = 'gate';
    state.view = 'recipient';
    render();
    await setFullscreen(true);
  };

  document.getElementById('back-home-btn')?.addEventListener('click', () => {
    syncFromForm();
    state.view = 'landing';
    render();
  });

  document.getElementById('live-preview-btn')?.addEventListener('click', openFullPreview);
  document.getElementById('toggle-preview-bottom')?.addEventListener('click', openFullPreview);
  document.getElementById('expand-preview-btn')?.addEventListener('click', openFullPreview);

  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    syncFromForm();

    const genBtn = document.getElementById('generate-link-btn');
    const box = document.getElementById('share-box');
    const titleEl = document.getElementById('share-box-title');
    const urlInput = document.getElementById('share-url-input');
    const statusEl = document.getElementById('copy-status');

    if (isSupabaseConfigured()) {
      if (genBtn) {
        genBtn.disabled = true;
        genBtn.textContent = 'Menyimpan ke Supabase... ⏳';
      }
      try {
        const saved = await saveCardToSupabase(state.data);
        state.data.cardId = saved.cardId;
        state.data.reactionsCount = 0;
        if (saved.photoUrl) {
          state.data.photo = saved.photoUrl;
        }
        state.shareUrl = buildCloudShareUrl(saved.cardId);
        window.history.replaceState(null, '', `?c=${encodeURIComponent(saved.cardId)}`);
        if (titleEl) {
          titleEl.innerHTML = '<b>Link Cloud Supabase siap dikirim! ☁️</b>';
        }
        if (statusEl) {
          statusEl.textContent = 'Kartu & foto tersimpan aman di Supabase.';
        }
      } catch (err) {
        state.data.cardId = '';
        state.shareUrl = buildShareUrl(state.data);
        window.history.replaceState(null, '', `#d=${encodePayload(state.data)}`);
        if (titleEl) {
          titleEl.innerHTML = '<b>Link fallback siap dikirim!</b> (Gagal simpan ke Supabase)';
        }
        if (statusEl) {
          statusEl.textContent = err.message || 'Gagal menghubungi Supabase; memakai URL hash.';
        }
      } finally {
        if (genBtn) {
          genBtn.disabled = false;
          genBtn.textContent = 'Generate Link Kejutan 🔗';
        }
      }
    } else {
      state.data.cardId = '';
      state.shareUrl = buildShareUrl(state.data);
      window.history.replaceState(null, '', `#d=${encodePayload(state.data)}`);
      if (titleEl) {
        titleEl.innerHTML = '<b>Link siap dikirim!</b> (Teks terkompresi via LZ-String di URL hash)';
      }
    }

    if (urlInput) urlInput.value = state.shareUrl;
    box?.classList.add('show');
    box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  document.getElementById('copy-link-btn')?.addEventListener('click', async () => {
    const url = document.getElementById('share-url-input')?.value || state.shareUrl;
    const statusEl = document.getElementById('copy-status');
    try {
      await navigator.clipboard.writeText(url);
      if (statusEl) statusEl.textContent = 'Link berhasil disalin! Siap dikirim ✨';
    } catch {
      const inp = document.getElementById('share-url-input');
      inp?.select();
      if (statusEl) statusEl.textContent = 'Silakan salin link dari kotak di atas.';
    }
  });

  document.getElementById('open-link-btn')?.addEventListener('click', () => {
    syncFromForm();
    if (state.data.cardId) {
      window.history.replaceState(null, '', `?c=${encodeURIComponent(state.data.cardId)}`);
    } else {
      window.location.hash = `d=${encodePayload(state.data)}`;
    }
    state.previewMode = false;
    state.recipientPhase = 'gate';
    state.view = 'recipient';
    applyDefaultViewFromData(state.data);
    render();
  });
}

/* =========================================================
   VIEW 3: RECIPIENT PHASE 1 — MINIGAME GATE
   ========================================================= */
function renderRecipientGate() {
  const d = state.data;
  const isScratch = d.game !== 'catch';
  const isDesktop = state.viewMode === 'desktop';

  const photoMarkup = d.photo
    ? `<img src="${escapeHtml(d.photo)}" alt="Foto kenangan untuk ${escapeHtml(d.recipient)}" />`
    : `<div class="ph">🫶</div>`;

  const interactionHint = isDesktop
    ? isScratch
      ? '🖱️ Klik & geser mouse/trackpad di atas foil untuk menggosok (min. 55%)'
      : '🖱️ Klik hati yang berjatuhan dengan mouse/trackpad sampai Love Meter penuh!'
    : isScratch
    ? 'Gosok area foil di bawah sampai terbuka (min. 55%)'
    : 'Tap hati yang berjatuhan untuk membuka kejutan';

  const gateContent = isScratch
    ? `
      <span class="pill">Hai, ${escapeHtml(d.recipient)} 💌</span>
      <h2 style="font-size:${isDesktop ? '28px' : '20px'};">Ada kejutan dari ${escapeHtml(d.sender)}!</h2>
      <p class="sub">${interactionHint}</p>
      <div class="photo-wrap" id="scratch-wrap">
        ${photoMarkup}
        <canvas class="scratch" id="scratch-canvas"></canvas>
      </div>
      <div class="progress-wrap">
        <div class="meter"><i id="scratch-bar" style="width:0%"></i></div>
        <small class="hint" id="scratch-pct">0% tergosok</small>
      </div>
    `
    : `
      <span class="pill">Hai, ${escapeHtml(d.recipient)} 💖</span>
      <h2 style="font-size:${isDesktop ? '28px' : '20px'};">Tangkap 8 Hati dari ${escapeHtml(d.sender)}!</h2>
      <p class="sub">${interactionHint}</p>
      <div class="progress-wrap">
        <div class="meter"><i id="love-bar" style="width:0%"></i></div>
        <small class="hint" id="love-count">0 / 8 Love Meter</small>
      </div>
      <div class="arena" id="hearts-arena"></div>
    `;

  const wrappedGate = isDesktop
    ? `<section class="gate-desktop-card glass-panel" id="gate-container">${gateContent}</section>`
    : `<div class="gate-mobile" id="gate-container">${gateContent}</div>`;

  renderShell(wrappedGate, { showPreviewBar: state.previewMode });

  const unlockGreeting = () => {
    vibrate([60, 40, 120]);
    if (state.data.cardId && !state.previewMode) {
      markCardOpenedInSupabase(state.data.cardId);
    }
    const container = document.getElementById('gate-container');
    container?.classList.add('fade-out');
    setTimeout(() => {
      state.recipientPhase = 'reveal';
      renderRecipientReveal();
    }, 550);
  };

  if (isScratch) {
    activeCleanup = initScratchCard(unlockGreeting);
  } else {
    activeCleanup = initCatchHearts(unlockGreeting);
  }
}

function initScratchCard(onUnlock) {
  const canvas = document.getElementById('scratch-canvas');
  const wrap = document.getElementById('scratch-wrap');
  const bar = document.getElementById('scratch-bar');
  const pctEl = document.getElementById('scratch-pct');
  if (!canvas || !wrap) return () => {};

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let width = 0;
  let height = 0;
  let drawing = false;
  let unlocked = false;
  let strokeCount = 0;

  function drawFoil() {
    const rect = wrap.getBoundingClientRect();
    width = Math.max(240, Math.round(rect.width));
    height = Math.max(260, Math.round(rect.height));
    canvas.width = width;
    canvas.height = height;

    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#F43F5E');
    grad.addColorStop(0.5, '#FB7185');
    grad.addColorStop(1, '#E11D48');
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    for (let y = 20; y < height; y += 36) {
      for (let x = 20; x < width; x += 36) {
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Gosok di sini ✨', width / 2, height / 2);
  }

  drawFoil();

  const onWrapResize = () => {
    if (!unlocked && strokeCount === 0) {
      const rect = wrap.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && (Math.round(rect.width) !== width || Math.round(rect.height) !== height)) {
        drawFoil();
      }
    }
  };

  let resizeObserver = null;
  if (typeof ResizeObserver === 'function') {
    resizeObserver = new ResizeObserver(onWrapResize);
    resizeObserver.observe(wrap);
  }
  const rafResizeId = requestAnimationFrame(onWrapResize);

  function getPos(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * width,
      y: ((clientY - rect.top) / rect.height) * height,
    };
  }

  function scratchAt(x, y) {
    if (unlocked) return;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(26, Math.round(width * 0.08)), 0, Math.PI * 2);
    ctx.fill();

    strokeCount += 1;
    if (strokeCount % 6 === 0) {
      checkProgress();
    }
  }

  function checkProgress() {
    if (unlocked) return;
    const data = ctx.getImageData(0, 0, width, height).data;
    let cleared = 0;
    let total = 0;
    for (let i = 3; i < data.length; i += 64) {
      total += 1;
      if (data[i] < 128) cleared += 1;
    }
    const pct = total ? Math.round((cleared / total) * 100) : 0;
    const displayPct = Math.min(100, pct);
    if (bar) bar.style.width = `${displayPct}%`;
    if (pctEl) pctEl.textContent = `${displayPct}% tergosok`;

    if (pct >= 55) {
      unlocked = true;
      if (bar) bar.style.width = '100%';
      if (pctEl) pctEl.textContent = 'Terbuka! ✨';
      canvas.classList.add('gone');
      onUnlock();
    }
  }

  const onMouseDown = (e) => {
    drawing = true;
    const p = getPos(e.clientX, e.clientY);
    scratchAt(p.x, p.y);
  };
  const onMouseMove = (e) => {
    if (!drawing) return;
    const p = getPos(e.clientX, e.clientY);
    scratchAt(p.x, p.y);
  };
  const onMouseUp = () => {
    if (drawing) {
      drawing = false;
      checkProgress();
    }
  };

  const onTouchStart = (e) => {
    e.preventDefault();
    drawing = true;
    const t = e.touches[0];
    if (t) {
      const p = getPos(t.clientX, t.clientY);
      scratchAt(p.x, p.y);
    }
  };
  const onTouchMove = (e) => {
    e.preventDefault();
    if (!drawing) return;
    const t = e.touches[0];
    if (t) {
      const p = getPos(t.clientX, t.clientY);
      scratchAt(p.x, p.y);
    }
  };
  const onTouchEnd = (e) => {
    e.preventDefault();
    if (drawing) {
      drawing = false;
      checkProgress();
    }
  };

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  canvas.addEventListener('touchstart', onTouchStart, { passive: false });
  canvas.addEventListener('touchmove', onTouchMove, { passive: false });
  canvas.addEventListener('touchend', onTouchEnd, { passive: false });

  return () => {
    cancelAnimationFrame(rafResizeId);
    resizeObserver?.disconnect();
    canvas.removeEventListener('mousedown', onMouseDown);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    canvas.removeEventListener('touchstart', onTouchStart);
    canvas.removeEventListener('touchmove', onTouchMove);
    canvas.removeEventListener('touchend', onTouchEnd);
  };
}

function initCatchHearts(onUnlock) {
  const arena = document.getElementById('hearts-arena');
  const bar = document.getElementById('love-bar');
  const countEl = document.getElementById('love-count');
  if (!arena) return () => {};

  const TARGET = 8;
  let caught = 0;
  let unlocked = false;
  let rafId = 0;
  let spawnTimer = 0;
  const hearts = [];
  const emojis = ['❤️', '💖', '💕', '💗', '🩷'];

  function spawnHeart() {
    if (unlocked) return;
    const arenaWidth = arena.clientWidth || 300;
    const el = document.createElement('span');
    el.className = 'fh';
    el.textContent = emojis[Math.floor(Math.random() * emojis.length)];
    const x = Math.random() * Math.max(40, arenaWidth - 56) + 10;
    el.style.left = `${x}px`;

    const item = {
      el,
      y: -46,
      speed: 1.55 + Math.random() * 1.9,
      hit: false,
    };

    const catchHandler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (item.hit || unlocked) return;
      item.hit = true;
      caught += 1;
      el.classList.add('pop');
      vibrate(25);

      const clientX = e.touches?.[0]?.clientX ?? e.clientX;
      const clientY = e.touches?.[0]?.clientY ?? e.clientY;
      if (clientX && clientY) spawnHeartParticle(clientX, clientY);

      const pct = Math.min(100, Math.round((caught / TARGET) * 100));
      if (bar) bar.style.width = `${pct}%`;
      if (countEl) countEl.textContent = `${Math.min(caught, TARGET)} / ${TARGET} Love Meter`;

      setTimeout(() => el.remove(), 300);

      if (caught >= TARGET) {
        unlocked = true;
        onUnlock();
      }
    };

    el.addEventListener('mousedown', catchHandler);
    el.addEventListener('touchstart', catchHandler, { passive: false });

    arena.appendChild(el);
    hearts.push(item);
  }

  let lastTime = performance.now();
  function tick(now) {
    if (unlocked) return;
    const dt = Math.min(40, now - lastTime) / 16.67;
    lastTime = now;

    const limitY = (arena.clientHeight || 360) + 20;
    for (let i = hearts.length - 1; i >= 0; i -= 1) {
      const h = hearts[i];
      if (h.hit) {
        hearts.splice(i, 1);
        continue;
      }
      h.y += h.speed * dt;
      h.el.style.transform = `translateY(${h.y}px)`;
      if (h.y > limitY) {
        h.el.remove();
        hearts.splice(i, 1);
      }
    }
    rafId = requestAnimationFrame(tick);
  }

  spawnHeart();
  spawnTimer = window.setInterval(spawnHeart, 620);
  rafId = requestAnimationFrame(tick);

  return () => {
    clearInterval(spawnTimer);
    cancelAnimationFrame(rafId);
  };
}

/* =========================================================
   VIEW 4: RECIPIENT PHASE 2 — GREETING REVEAL
   ========================================================= */
function renderRecipientReveal() {
  const d = state.data;
  const isDesktop = state.viewMode === 'desktop';
  const polPhoto = d.photo
    ? `<img src="${escapeHtml(d.photo)}" alt="Foto polaroid" />`
    : `<div class="ph">📸</div>`;

  const polaroidMarkup = `
    <div class="polaroid-stage">
      <div class="washi-tape"></div>
      <div class="sticker-badge">✨</div>
      <div class="pol-scene" id="pol-scene" role="button" tabindex="0" aria-label="Balik kartu polaroid">
        <div class="pol-tilt" id="pol-tilt">
          <div class="pol" id="pol-card">
            <div class="face front">
              ${polPhoto}
              <div class="cap">${escapeHtml(d.caption)}</div>
            </div>
            <div class="face back">
              <p>${escapeHtml(d.secret)}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
    <span class="hint">Tap/klik foto polaroid untuk membalik 🔄</span>
  `;

  const envelopeMarkup = `
    <div class="env" id="env-box" role="button" tabindex="0" aria-label="Buka amplop surat cinta">
      <div class="body"></div>
      <div class="flap"></div>
      <div class="seal">💌</div>
      <div class="letter">Ketuk untuk membaca surat...</div>
    </div>
    <span class="hint" id="env-hint">Ketuk amplop untuk membuka surat cinta ✉️</span>

    <div class="letter-full hidden" id="letter-full">
      <div>${escapeHtml(d.letter)}</div>
      <div class="from">— ${escapeHtml(d.sender)} ❤️</div>
    </div>
  `;

  const reactionBarMarkup = `
    <div class="reaction-bar" id="reaction-bar">
      <span>Kirim reaksi:</span>
      <button type="button" class="reaction-btn" data-react="❤️">❤️</button>
      <button type="button" class="reaction-btn" data-react="💖">💖</button>
      <button type="button" class="reaction-btn" data-react="🥰">🥰</button>
      <button type="button" class="reaction-btn" data-react="✨">✨</button>
      <button type="button" class="reaction-btn" data-react="🌹">🌹</button>
      <span class="pill" id="reaction-count-badge" style="margin-left:4px;padding:4px 10px;">
        💕 <b id="reaction-count-val">${Number(d.reactionsCount || 0)}</b>
      </span>
    </div>
  `;

  if (isDesktop) {
    renderShell(
      `
      <section class="reveal-desktop-spread glass-panel" id="reveal-stage">
        <div class="reveal-left-col">
          <span class="pill">Special For You ✨</span>
          ${polaroidMarkup}
        </div>

        <div class="reveal-right-col">
          <h1 class="hero-title">${escapeHtml(d.title)}</h1>
          <p class="sub">Untuk <b>${escapeHtml(d.recipient)}</b> dari <b>${escapeHtml(d.sender)}</b></p>
          ${envelopeMarkup}
          ${reactionBarMarkup}
          ${
            state.previewMode
              ? ''
              : `<button type="button" class="btn ghost sm" id="make-own-btn">Buat Kartu Sendiri 💌</button>`
          }
        </div>
      </section>
      `,
      { showPreviewBar: state.previewMode }
    );
  } else {
    renderShell(
      `
      <div class="reveal-mobile" id="reveal-stage">
        <span class="pill">Special For You ✨</span>
        <h1 class="hero-title">${escapeHtml(d.title)}</h1>
        <p class="sub">Untuk <b>${escapeHtml(d.recipient)}</b> dari <b>${escapeHtml(d.sender)}</b></p>
        ${polaroidMarkup}
        ${envelopeMarkup}
        ${reactionBarMarkup}
        ${
          state.previewMode
            ? ''
            : `<button type="button" class="btn ghost" id="make-own-btn" style="margin-top:6px;">Buat Kartu Sendiri 💌</button>`
        }
      </div>
      `,
      { showPreviewBar: state.previewMode }
    );
  }

  const polScene = document.getElementById('pol-scene');
  const polTilt = document.getElementById('pol-tilt');
  const polCard = document.getElementById('pol-card');

  const toggleFlip = (e) => {
    e.stopPropagation();
    polCard?.classList.toggle('flipped');
    vibrate(20);
  };
  polScene?.addEventListener('click', toggleFlip);
  polScene?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      toggleFlip(e);
    }
  });

  const onPolMove = (e) => {
    if (!polTilt || !polScene) return;
    const rect = polScene.getBoundingClientRect();
    const rx = ((e.clientY - rect.top) / rect.height - 0.5) * -12;
    const ry = ((e.clientX - rect.left) / rect.width - 0.5) * 12;
    polTilt.style.transform = `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
  };
  const onPolLeave = () => {
    if (polTilt) polTilt.style.transform = '';
  };
  polScene?.addEventListener('mousemove', onPolMove);
  polScene?.addEventListener('mouseleave', onPolLeave);

  const envBox = document.getElementById('env-box');
  const envHint = document.getElementById('env-hint');
  const letterFull = document.getElementById('letter-full');
  let envelopeOpened = false;

  const openEnvelope = (e) => {
    e.stopPropagation();
    if (envelopeOpened) return;
    envelopeOpened = true;
    envBox?.classList.add('open');
    vibrate([30, 30, 50]);
    setTimeout(() => {
      envBox?.classList.add('hidden');
      envHint?.classList.add('hidden');
      letterFull?.classList.remove('hidden');
    }, 620);
  };
  envBox?.addEventListener('click', openEnvelope);
  envBox?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openEnvelope(e);
    }
  });

  document.querySelectorAll('.reaction-btn').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const emoji = btn.getAttribute('data-react');
      const rect = btn.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      for (let i = 0; i < 4; i += 1) {
        setTimeout(() => spawnHeartParticle(cx + (Math.random() - 0.5) * 20, cy, emoji), i * 65);
      }
      vibrate(15);

      state.data.reactionsCount = Number(state.data.reactionsCount || 0) + 1;
      const countEl = document.getElementById('reaction-count-val');
      if (countEl) countEl.textContent = String(state.data.reactionsCount);

      if (state.data.cardId && !state.previewMode) {
        const persisted = await incrementCardReactionInSupabase(state.data.cardId);
        if (typeof persisted === 'number' && countEl) {
          state.data.reactionsCount = persisted;
          countEl.textContent = String(persisted);
        }
      }
    });
  });

  document.getElementById('make-own-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    window.history.replaceState(null, '', window.location.pathname);
    state.view = 'landing';
    if (state.isFullscreen) {
      await setFullscreen(false);
    }
    render();
  });

  const shell = document.querySelector('.app-shell');
  const onAmbient = (e) => {
    if (
      e.target.closest(
        'button, a, input, textarea, select, .pol-scene, .env, .letter-full, .reaction-bar, .topnav, .preview-bar'
      )
    ) {
      return;
    }
    const clientX = e.touches?.[0]?.clientX ?? e.clientX;
    const clientY = e.touches?.[0]?.clientY ?? e.clientY;
    if (clientX && clientY) {
      spawnHeartParticle(clientX, clientY);
    }
  };
  shell?.addEventListener('mousedown', onAmbient);
  shell?.addEventListener('touchstart', onAmbient, { passive: true });

  activeCleanup = () => {
    polScene?.removeEventListener('mousemove', onPolMove);
    polScene?.removeEventListener('mouseleave', onPolLeave);
    shell?.removeEventListener('mousedown', onAmbient);
    shell?.removeEventListener('touchstart', onAmbient);
  };
}

function renderStatusCard(icon, title, message, showRetryHome = true) {
  const isDesktop = state.viewMode === 'desktop';
  const hasCloudParam =
    window.location.search.includes('c=') || window.location.hash.startsWith('#c=');
  const inner = `
    <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:14px;width:100%;">
      <div class="hero-emoji">${icon}</div>
      <h2 style="font-size:${isDesktop ? '24px' : '19px'};">${escapeHtml(title)}</h2>
      <p class="sub">${escapeHtml(message)}</p>
      ${
        showRetryHome
          ? `<div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;">
              ${
                hasCloudParam
                  ? `<button type="button" class="btn" id="status-retry-btn">🔄 Coba Muat Ulang</button>`
                  : ''
              }
              <button type="button" class="btn ${hasCloudParam ? 'ghost' : ''}" id="status-home-btn">Buat Kartu Kejutan Baru 💌</button>
            </div>`
          : ''
      }
    </div>
  `;
  renderShell(
    isDesktop ? `<section class="gate-desktop-card glass-panel">${inner}</section>` : inner
  );
  document.getElementById('status-retry-btn')?.addEventListener('click', () => {
    initRoute();
  });
  document.getElementById('status-home-btn')?.addEventListener('click', () => {
    window.history.replaceState(null, '', window.location.pathname);
    state.loadError = '';
    state.loadingCard = false;
    state.data = { ...DEFAULT_DATA };
    state.view = 'landing';
    render();
  });
}

function render() {
  if (state.view === 'recipient') {
    if (state.loadingCard) {
      renderStatusCard('💌', 'Membuka Kejutan...', 'Mengambil kartu spesial dari Supabase Cloud.', false);
      return;
    }
    if (state.loadError) {
      renderStatusCard('💔', 'Kartu Tidak Dapat Dimuat', state.loadError, true);
      return;
    }
    if (state.recipientPhase === 'reveal') {
      renderRecipientReveal();
    } else {
      renderRecipientGate();
    }
  } else if (state.view === 'builder') {
    renderBuilder();
  } else {
    renderLanding();
  }
}

let resizeTimer = 0;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(() => {
    if (!state.modeLocked) {
      const next = detectViewportMode();
      if (next !== state.viewMode) {
        state.viewMode = next;
        state.previewDevice = next;
        render();
      }
    }
  }, 150);
});

window.addEventListener('hashchange', () => {
  initRoute();
});

window.addEventListener('error', (event) => {
  if (!appEl.innerHTML.trim()) {
    state.view = 'recipient';
    state.loadingCard = false;
    state.loadError = `Terjadi kendala saat membuka halaman: ${event.message || 'Unknown error'}`;
    render();
  }
});

initRoute();
