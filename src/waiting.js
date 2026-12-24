import { createArchiveClient, parseChessComGameUrl } from './archive.js';
import { prepareImport, preparePgn } from './library.js';
import { initTheme } from './theme.js';

export async function initWaitingView(key, start) {
  const view = document.getElementById('waiting-view');
  const loading = document.getElementById('loading-view');
  const theme = initTheme(/** @type {HTMLSelectElement} */ (document.getElementById('waiting-theme-select')));
  const input = /** @type {HTMLTextAreaElement} */ (document.getElementById('waiting-pgn-input'));
  const file = /** @type {HTMLInputElement} */ (document.getElementById('waiting-file-input'));
  const retry = /** @type {HTMLButtonElement} */ (document.getElementById('waiting-retry-btn'));
  const open = document.getElementById('waiting-archive-open-btn');
  const error = document.getElementById('waiting-error');
  const drop = document.getElementById('waiting-drop-zone');
  const client = createArchiveClient();
  const sessionKey = 'waiting:' + key;
  const snapshot = await chrome.storage.session.get(sessionKey).catch(() => ({}));
  const pending = snapshot[sessionKey];
  const target = parseChessComGameUrl(pending?.url);
  let busy = false;
  let found = null;

  loading.hidden = true;
  view.hidden = false;
  if (target) {
    const meta = document.getElementById('waiting-meta');
    meta.textContent = target.type.toUpperCase() + ' #' + target.id;
    meta.hidden = false;
  }

  function status(state, message) {
    document.getElementById('waiting-archive').dataset.state = state;
    document.getElementById('waiting-archive-text').textContent = message;
    document.getElementById('waiting-archive-spinner').hidden = state !== 'checking';
    document.getElementById('waiting-archive-dot').hidden = state === 'checking';
    retry.hidden = state !== 'error' && state !== 'not-found';
    open.hidden = state !== 'ready';
  }

  // Take ownership before awaiting the clipboard, a file read, or storage.
  // A late archive response must never replace the user's import or draft.
  async function review(prepare) {
    if (busy) return;
    busy = true;
    error.hidden = true;
    const buttons = view.querySelectorAll('button');
    buttons.forEach(button => button.disabled = true);
    let id;
    try {
      id = await prepare();
    } catch (err) {
      busy = false;
      buttons.forEach(button => button.disabled = false);
      document.getElementById('waiting-error-text').textContent = err.message || 'Could not import this PGN.';
      error.hidden = false;
      return;
    }
    if (pending) {
      await chrome.runtime.sendMessage({ type: 'dismiss', key }).catch(() => {});
      await chrome.storage.session.remove(sessionKey).catch(() => {});
    }
    history.replaceState(null, '', '#' + id);
    theme.destroy();
    view.hidden = true;
    loading.hidden = false;
    start();
  }

  const useArchive = () => review(() => preparePgn(found.pgn, found.url));
  async function checkArchive() {
    status('checking', 'Checking your public archive…');
    try {
      found = await client.findPendingGame(pending);
      if (!found) {
        status('not-found', 'This game hasn’t appeared in your archive yet.');
      } else if (busy || input.value.trim() || document.activeElement === input || !error.hidden) {
        status('ready', 'Your game is available in the archive.');
      } else {
        status('ready', 'Opening your game…');
        await useArchive();
      }
    } catch (err) {
      status('error', err.message || 'Could not check your archive.');
    }
  }

  retry.onclick = checkArchive;
  open.onclick = useArchive;
  document.getElementById('waiting-clipboard-btn').onclick = () => review(async () => {
    let text;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      input.focus();
      throw Error('Clipboard access unavailable. Paste the PGN in the box below.');
    }
    return prepareImport(text, pending);
  });
  const form = input.form;
  form.onsubmit = event => {
    event.preventDefault();
    review(() => prepareImport(input.value, pending));
  };
  input.onkeydown = event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      form.requestSubmit();
    }
  };
  function importFile(files) {
    review(async () => {
      if (files.length !== 1 || !/\.pgn$/i.test(files[0].name) || files[0].size > 100000) {
        throw Error('Choose one .pgn file up to 100 KB.');
      }
      return prepareImport(await files[0].text(), pending);
    });
  }
  document.getElementById('waiting-file-btn').onclick = () => file.click();
  file.onchange = () => {
    if (file.files.length) importFile(Array.from(file.files));
    file.value = '';
  };
  view.ondragover = event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    drop.classList.add('is-dragover');
  };
  view.ondragleave = () => drop.classList.remove('is-dragover');
  view.ondrop = event => {
    event.preventDefault();
    drop.classList.remove('is-dragover');
    if (event.dataTransfer.files.length) importFile(event.dataTransfer.files);
  };

  if (!pending?.username || !target) {
    status('skipped', 'Import the finished game below to review it locally.');
  } else if (Date.now() - pending.checkedAt < 5000 &&
             new Date(pending.at).toISOString().slice(0, 7) === new Date().toISOString().slice(0, 7)) {
    // Reuse the popup's just-completed miss rather than downloading the same month twice.
    status('not-found', 'This game hasn’t appeared in your archive yet.');
  } else {
    checkArchive();
  }
}
