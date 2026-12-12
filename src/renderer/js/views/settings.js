import { esc, kbdHtml } from '../lib.js';

const LINKS = {
  repository: 'https://github.com/Kyro-Sohlen/sarn',
  support: ''
};

const HOTKEY_LABELS = {
  toggleClickThrough: 'Toggle click-through',
  toggleVisibility: 'Show / hide overlay',
  refresh: 'Refresh log',
  priceCheck: 'Price check item',
  screenCheck: 'Screen check (select area)',
  regexSearch: 'Regex palette'
};

let updateUnsubscribe = null;
let updateSnapshot = null;

function updateCard(state) {
  return `
    <section class="card" id="update-card">
      <div class="card-head">
        <span class="eyebrow">Updates</span>
        <span class="chip" id="update-version">v${esc(state.version)}</span>
      </div>
      <p class="small" id="update-status" style="margin:0">Checking for updates…</p>
      <div class="row" style="margin-top:10px">
        <button class="btn" id="update-button" type="button">Check for updates</button>
      </div>
    </section>`;
}

function hotkeyRow(action, accelerator, failures, capturing) {
  const failure = failures.find((item) => item.action === action);
  const isCapturing = capturing === action;
  return `
    <div class="hotkey-row">
      <span>${esc(HOTKEY_LABELS[action] || action)}${failure ? ` <span class="chip chip-warn">${esc(failure.error)}</span>` : ''}</span>
      <span class="kbd-row">
        ${isCapturing ? `<span class="chip chip-brass">press keys…</span>` : kbdHtml(accelerator)}
        <button class="btn btn-ghost" data-rebind="${esc(action)}" title="Set a new shortcut">Change</button>
      </span>
    </div>`;
}

export function render(ctx) {
  const { state } = ctx;
  const settings = state.settings;
  const failures = state.hotkeyFailures || [];

  const about = `
    <div class="about">
      <span><strong>Sarn</strong> v${esc(state.version)} · Electron ${esc(state.electron || '')} · GPL-3.0</span>
      <span>This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</span>
      <span>Sarn reads Path of Exile's <strong>Client.txt</strong> automatically to track your current area, and your clipboard when you press the hotkey. It never reads game memory or game files, and it never sends input to the game.</span>
      ${LINKS.repository ? `<span><a data-action="open-link" data-url="${esc(LINKS.repository)}">Repository</a></span>` : `<span class="faint">Repository not published yet.</span>`}
      ${LINKS.support ? `<span><a data-action="open-link" data-url="${esc(LINKS.support)}">Buy me a coffee</a></span>` : ''}
    </div>`;

  return `
    <div class="stack settings-group">
      ${updateCard(state)}
      <section class="card">
        <div class="card-head"><span class="eyebrow">Game profile</span></div>
        <div class="segmented" role="tablist" aria-label="Game profile">
          <button class="seg" role="tab" data-game="poe1" aria-selected="${settings.gameProfile === 'poe1'}">Path of Exile 1</button>
          <button class="seg" role="tab" data-game="poe2" aria-selected="${settings.gameProfile === 'poe2'}">Path of Exile 2</button>
        </div>
        <p class="muted small" style="margin:8px 0 0">
          Profile switches campaign data and the trade endpoint (PoE 2 uses <span class="mono">/api/trade2</span>).
        </p>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Price check</span>
        </div>
        <div class="row-between" style="margin-top:10px">
          <div>
            <div>Restore clipboard afterwards</div>
            <div class="muted small">Puts your previous clipboard text back once the item has been read.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="restore-clipboard" ${settings.trade.restoreClipboard ? 'checked' : ''} />
            <span class="track"></span>
          </label>
        </div>
        <div class="row-between" style="margin-top:10px">
          <div>
            <div>Hide when you click away</div>
            <div class="muted small">On: the popup closes as soon as you click outside it. Off: it stays until you press X.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="hide-on-blur" ${settings.trade.hideOnBlur !== false ? 'checked' : ''} />
            <span class="track"></span>
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head"><span class="eyebrow">Companion</span></div>
        <div class="row-between">
          <div>
            <div>Close when clicking away</div>
            <div class="muted small">Clicking in the game hides the panel. Off = only S, Esc, Hide or X close it.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="close-on-click-away" ${(settings.companion?.closeOnClickAway ?? true) ? 'checked' : ''} />
            <span class="track"></span>
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Notes &amp; regex files</span>
          <span class="chip">plain files</span>
        </div>
        <div class="row-between" style="margin-top:9px;align-items:flex-start">
          <div style="min-width:0">
            <div>Save folder</div>
            <div class="muted small library-path-label" id="library-path">${esc(settings.libraryPath || 'Documents\\Sarn')}</div>
          </div>
          <div class="row" style="flex:none;gap:4px">
            <button class="btn btn-ghost" type="button" id="library-choose">Change…</button>
            <button class="btn btn-ghost" type="button" id="library-default">Default</button>
          </div>
        </div>
        <p class="muted small" style="margin:8px 0 0">Notes and regex stay as ordinary files under Notes/ and Regex/. Changing the folder does not move existing files.</p>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Hotkeys</span>
          <span class="chip">global</span>
        </div>
        <div class="hotkey-list">
          ${Object.entries(settings.hotkeys).map(([action, accel]) => hotkeyRow(action, accel, failures, ctx.capturing)).join('')}
        </div>
        <p class="muted small" style="margin:8px 0 0">Press Change, then the keys. If a combo shows "already in use", another app owns it — pick another.</p>
      </section>

      <section class="card">
        <div class="card-head"><span class="eyebrow">About</span></div>
        ${about}
      </section>
    </div>`;
}

export function bind(panel, ctx) {
  const updateButton = panel.querySelector('#update-button');
  const updateStatus = panel.querySelector('#update-status');

  const drawUpdate = (update) => {
    updateSnapshot = update || updateSnapshot;
    if (!updateStatus || !updateButton || !updateSnapshot) return;
    const current = updateSnapshot;
    const version = current.availableVersion ? `v${current.availableVersion}` : '';
    const labels = {
      dev: ['Installed build only', 'Updates apply to the installed version.'],
      idle: ['Check for updates', 'Not checked yet.'],
      checking: ['Checking…', 'Checking for updates…'],
      available: ['Downloading…', `Update ${version} is available — downloading…`],
      downloading: [
        'Downloading…',
        `Downloading ${version}… ${current.percent || 0}%`
      ],
      downloaded: ['Restart & update', `Update ${version} is ready — restart to install.`],
      current: ['Check again', `You are up to date (v${current.currentVersion}).`],
      error: ['Try again', current.message || 'Update check failed.']
    };
    const [label, status] = labels[current.status] || ['Check for updates', current.message || ''];
    updateButton.textContent = label;
    updateButton.disabled = current.status === 'checking' || current.status === 'downloading' || current.status === 'available' || current.status === 'dev';
    updateStatus.textContent = status;
  };

  if (updateUnsubscribe) updateUnsubscribe();
  updateUnsubscribe = window.sarn.onUpdate(drawUpdate);
  if (updateSnapshot) drawUpdate(updateSnapshot);
  window.sarn.updateState().then(drawUpdate).catch(() => {});

  if (updateButton) {
    updateButton.addEventListener('click', async () => {
      const current = updateSnapshot || {};
      if (current.status === 'downloaded') {
        await window.sarn.updateInstall();
        return;
      }
      if (current.status === 'checking' || current.status === 'downloading' || current.status === 'available') return;
      try {
        drawUpdate(await window.sarn.updateCheck());
      } catch (error) {
        drawUpdate({ ...current, status: 'error', message: error.message });
      }
    });
  }

  panel.querySelectorAll('[data-game]').forEach((button) => {
    button.addEventListener('click', () => ctx.setGame(button.dataset.game));
  });

  panel.querySelectorAll('[data-action="open-link"]').forEach((link) => {
    link.addEventListener('click', () => ctx.openExternal(link.dataset.url));
  });

  panel.querySelectorAll('[data-rebind]').forEach((button) => {
    button.addEventListener('click', () => ctx.startCapture(button.dataset.rebind));
  });

  const closeAway = panel.querySelector('#close-on-click-away');
  if (closeAway) {
    closeAway.addEventListener('change', () => {
      ctx.save({ companion: { closeOnClickAway: closeAway.checked } });
    });
  }

  const restoreClipboard = panel.querySelector('#restore-clipboard');
  if (restoreClipboard) {
    restoreClipboard.addEventListener('change', () =>
      ctx.save({ trade: { restoreClipboard: restoreClipboard.checked } })
    );
  }

  const hideOnBlur = panel.querySelector('#hide-on-blur');
  if (hideOnBlur) {
    hideOnBlur.addEventListener('change', () => ctx.save({ trade: { hideOnBlur: hideOnBlur.checked } }));
  }

  const libraryPath = panel.querySelector('#library-path');
  const libraryChoose = panel.querySelector('#library-choose');
  const libraryDefault = panel.querySelector('#library-default');
  const paintLibraryPath = async () => {
    if (!libraryPath || !window.sarn.libraryRoot) return;
    try {
      const current = await window.sarn.libraryRoot();
      if (current && current.path) libraryPath.textContent = current.path;
    } catch {
      /* leave the placeholder */
    }
  };
  void paintLibraryPath();
  if (libraryChoose) {
    libraryChoose.addEventListener('click', async () => {
      try {
        const chosen = await window.sarn.libraryChoose();
        if (!chosen || !chosen.ok) return;
        await paintLibraryPath();
      } catch (error) {
        if (libraryPath) libraryPath.textContent = error.message;
      }
    });
  }
  if (libraryDefault) {
    libraryDefault.addEventListener('click', async () => {
      await ctx.save({ libraryPath: '' });
      await paintLibraryPath();
    });
  }
}
