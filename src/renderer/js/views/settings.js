import { esc, kbdHtml, fmtBytes, timeAgo } from '../lib.js';

const LINKS = {
  repository: '', // set once the GitHub repo exists
  support: '' // optional Buy Me a Coffee URL
};

const HOTKEY_LABELS = {
  toggleClickThrough: 'Toggle click-through',
  toggleVisibility: 'Show / hide overlay',
  refresh: 'Refresh log',
  priceCheck: 'Price check item',
  screenCheck: 'Screen check (select area)'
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

function logLine(ctx) {
  const log = ctx.log;
  if (!log) return `<span class="faint">Not tested in this session.</span>`;
  if (!log.ok) {
    const reason = {
      'no-path': 'No path set.',
      missing: 'File not found at that path.',
      denied: 'Windows denied access to that file.',
      'not-a-file': 'That path is a folder.'
    }[log.reason] || `Could not read (${log.reason}).`;
    return `<span data-tone="error">${esc(reason)}</span>`;
  }
  return `<span data-tone="good">Read ${esc(fmtBytes(log.sizeBytes))} · ${esc(log.lineCount)} tail lines · ${esc(timeAgo(log.mtime))}</span>`;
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

function sessionTestLine(ctx) {
  const test = ctx.sessionTest;
  if (!test) return `<span class="faint">Not checked yet.</span>`;
  if (!test.ok) return `<span data-tone="error">${esc(test.message || 'Could not reach the trade API.')}</span>`;

  const detail = Object.entries(test.limits || {})
    .map(([scope, raw]) => {
      const first = String(raw || '').split(',')[0] || '';
      const [hits, period] = first.split(':');
      return hits && period ? `${scope} ${hits}/${period}s` : scope;
    })
    .join(' · ');

  const account = (test.scopes || []).includes('Account');
  const scopes = (test.scopes || []).join(', ') || 'none';
  const configured = Boolean(ctx.state && ctx.state.session && ctx.state.session.configured);

  if (account) {
    return `<span data-tone="good">${esc(scopes)} — account limits active (${esc(detail)}).</span>`;
  }

  return configured
    ? `<span data-tone="error">${esc(scopes)} — the session was not accepted; it may be expired.</span>`
    : `<span>${esc(scopes)} — IP limits (${esc(detail)}). A session is optional.</span>`;
}

export function render(ctx) {
  const { state } = ctx;
  const settings = state.settings;
  const failures = state.hotkeyFailures || [];
  const path = settings.clientLogPath;

  const about = `
    <div class="about">
      <span><strong>Sarn</strong> v${esc(state.version)} · Electron ${esc(state.electron || '')} · GPL-3.0</span>
      <span>This product isn't affiliated with or endorsed by Grinding Gear Games in any way.</span>
      <span>Sarn reads only <strong>logs/Client.txt</strong> (when you press Refresh) and your clipboard (when you press the hotkey). It never reads game memory or game files, and it never sends input to the game.</span>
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
          Profile switches campaign data, the log path and later the trade endpoint (PoE 2 uses <span class="mono">/api/trade2</span>).
        </p>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Client.txt</span>
          <button class="btn btn-ghost" data-action="test-log">Test read</button>
        </div>
        <div class="path-line">
          <div class="path-value ${path ? '' : 'is-unset'}" title="${esc(path)}">${path ? esc(path) : 'No path set yet'}</div>
          <button class="btn" data-action="pick-log">Browse</button>
        </div>
        <div class="log-result small" style="margin-top:6px">${logLine(ctx)}</div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Price check</span>
        </div>
        <div class="row-between">
          <div>
            <div>Copy item on hotkey</div>
            <div class="muted small">Sends Ctrl+C to the game, then reads the clipboard once. Off = copy the item yourself first.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="auto-copy" ${settings.trade.autoCopy ? 'checked' : ''} />
            <span class="track"></span>
          </label>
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
            <div class="muted small">Clicking in the game hides the panel. Off = only S, Esc or Hide close it.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="close-on-click-away" ${(settings.companion?.closeOnClickAway ?? true) ? 'checked' : ''} />
            <span class="track"></span>
          </label>
        </div>
      </section>

      <section class="card">
        <div class="card-head">
          <span class="eyebrow">Trade session</span>
          <span class="chip ${state.session && state.session.configured ? 'chip-good' : ''}">${state.session && state.session.configured ? 'set' : 'not set'}</span>
        </div>
        <p class="muted small" style="margin:0 0 8px">
          Optional. With your POESESSID, GGG applies your <strong>account's</strong> trade limits instead of the
          shared per-IP bucket — the same trick Awakened uses.
        </p>
        <div class="row">
          <input class="input" id="poesessid" type="password" placeholder="POESESSID" autocomplete="off" spellcheck="false" />
          <button class="btn" data-action="save-session">Save</button>
        </div>
        <p class="muted small" style="margin:8px 0 0">
          Encrypted with Windows DPAPI, stored only in this Windows profile, sent only to pathofexile.com.
          It is never logged and never leaves your machine otherwise. Treat it like a password.
        </p>
        ${state.session && state.session.configured
          ? `<button class="btn btn-ghost" data-action="clear-session" style="margin-top:8px">Remove session</button>`
          : ''}
        <div class="row" style="margin-top:10px">
          <button class="btn" data-action="test-session" title="Makes one real trade search to read GGG's rate-limit headers">
            Check limits (1 search)
          </button>
        </div>
        <div class="session-test small" id="session-test-line">${sessionTestLine(ctx)}</div>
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
        <div class="card-head"><span class="eyebrow">Appearance</span></div>
        <div class="row-between">
          <div>
            <div>Native Windows acrylic</div>
            <div class="muted small">Attempts real DWM blur behind the overlay. Off = the faked glass. Restart required.</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="acrylic" ${settings.appearance.nativeAcrylic ? 'checked' : ''} />
            <span class="track"></span>
          </label>
        </div>
        <div style="margin-top:14px">
          <div>Lens opacity</div>
          <div class="muted small">How solid the S is. Lower = more see-through.</div>
          <div class="opacity-control">
            <input type="range" id="icon-opacity" min="30" max="100" step="5"
              value="${Math.round((settings.appearance.iconOpacity ?? 1) * 100)}" />
            <span id="icon-opacity-label">${Math.round((settings.appearance.iconOpacity ?? 1) * 100)}%</span>
          </div>
        </div>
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

  panel.querySelectorAll('[data-action="pick-log"]').forEach((button) => {
    button.addEventListener('click', () => ctx.pickLog());
  });

  panel.querySelectorAll('[data-action="test-log"]').forEach((button) => {
    button.addEventListener('click', () => ctx.refresh());
  });

  panel.querySelectorAll('[data-action="open-link"]').forEach((link) => {
    link.addEventListener('click', () => ctx.openExternal(link.dataset.url));
  });

  const saveSession = panel.querySelector('[data-action="save-session"]');
  if (saveSession) {
    saveSession.addEventListener('click', () => {
      const input = panel.querySelector('#poesessid');
      ctx.saveSession(input ? input.value : '');
    });
  }

  const clearSession = panel.querySelector('[data-action="clear-session"]');
  if (clearSession) {
    clearSession.addEventListener('click', () => ctx.clearSession());
  }

  const testSession = panel.querySelector('[data-action="test-session"]');
  if (testSession) {
    testSession.addEventListener('click', () => ctx.testSession());
  }

  panel.querySelectorAll('[data-rebind]').forEach((button) => {
    button.addEventListener('click', () => ctx.startCapture(button.dataset.rebind));
  });

  const opacity = panel.querySelector('#icon-opacity');
  const opacityLabel = panel.querySelector('#icon-opacity-label');
  if (opacity) {
    opacity.addEventListener('input', () => {
      if (opacityLabel) opacityLabel.textContent = `${opacity.value}%`;
    });
    opacity.addEventListener('change', () => {
      ctx.save({ appearance: { iconOpacity: Number(opacity.value) / 100 } });
    });
  }

  const closeAway = panel.querySelector('#close-on-click-away');
  if (closeAway) {
    closeAway.addEventListener('change', () => {
      ctx.save({ companion: { closeOnClickAway: closeAway.checked } });
    });
  }

  const acrylic = panel.querySelector('#acrylic');
  if (acrylic) {
    acrylic.addEventListener('change', () => {
      ctx.save({ appearance: { nativeAcrylic: acrylic.checked } });
      ctx.toast('Restart Sarn to apply the acrylic change.');
    });
  }

  const autoCopy = panel.querySelector('#auto-copy');
  if (autoCopy) {
    autoCopy.addEventListener('change', () => ctx.save({ trade: { autoCopy: autoCopy.checked } }));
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
}
