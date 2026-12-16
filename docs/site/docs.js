(() => {
  const keys = { theme: 'continuum-docs-theme', shell: 'continuum-docs-shell' };
  const options = { theme: ['light', 'dark'], shell: ['bash', 'zsh', 'fish'] };
  const offline = location.protocol === 'file:';
  const state = { theme: 'light', shell: 'bash' };
  const query = new URLSearchParams(location.search);
  for (const kind of Object.keys(state)) {
    let value = offline ? query.get(kind) : null;
    try {
      value ??= localStorage.getItem(keys[kind]);
    } catch {
      // Some browsers limit storage for local files.
    }
    if (options[kind].includes(value)) state[kind] = value;
  }

  document.documentElement.dataset.theme = state.theme;
  document.documentElement.dataset.shellPreference = state.shell;

  const wiredChoices = new WeakSet();
  const shellLanguages = new Set(['shell', 'bash', 'zsh', 'fish', 'powershell']);
  const shellKeywords = new Set([
    'case', 'do', 'done', 'else', 'elif', 'end', 'esac', 'fi', 'for', 'function', 'if', 'in',
    'return', 'set', 'switch', 'then', 'while'
  ]);
  const shellTokens = /(?<comment>(?<!\S)#[^\r\n]*)|(?<string>'[^'\r\n]*'|"(?:[^"\\\x60\r\n]|[\\\x60][^\r\n])*")|(?<variable>\$\{[^}\r\n]+\}|\$[\w]+(?::[\w]+)?)|(?<option>(?<!\S)--?[A-Za-z0-9][\w-]*)|(?<word>[\w./\\-]+)|(?<operator>[|&=<>;]+)/g;

  function highlightShell(code) {
    if (!shellLanguages.has(code.dataset.language)) return;
    const source = code.textContent;
    const markup = document.createDocumentFragment();
    let offset = 0;
    for (const match of source.matchAll(shellTokens)) {
      const [value] = match;
      let kind = Object.keys(match.groups).find(key => match.groups[key] !== undefined);
      if (kind === 'word') {
        const leading = source.slice(source.lastIndexOf('\n', match.index - 1) + 1, match.index);
        if (shellKeywords.has(value)) kind = 'keyword';
        else if (!leading.trim() && source[match.index + value.length] !== '=') kind = 'command';
        else continue;
      }
      markup.append(source.slice(offset, match.index));
      const token = document.createElement('span');
      token.className = `syntax-${kind}`;
      token.textContent = value;
      markup.append(token);
      offset = match.index + value.length;
    }
    if (offset === 0) return;
    markup.append(source.slice(offset));
    code.replaceChildren(markup);
  }

  function renderPreferences() {
    document.documentElement.dataset.theme = state.theme;
    document.documentElement.dataset.shellPreference = state.shell;
    for (const kind of Object.keys(state)) {
      for (const button of document.querySelectorAll(`[data-${kind}-choice]`)) {
        button.setAttribute('aria-pressed', String(button.dataset[`${kind}Choice`] === state[kind]));
      }
    }
    for (const command of document.querySelectorAll('[data-shell-examples] [data-shell]')) {
      command.hidden = command.dataset.shell !== state.shell;
    }
    if (!offline) return;
    for (const link of document.querySelectorAll('a[href]')) {
      if (!/^[a-z-]+\.html(?:[?#]|$)/i.test(link.getAttribute('href')) &&
          !link.hasAttribute('data-offline-link')) continue;
      link.setAttribute('data-offline-link', '');
      const url = new URL(link.href);
      for (const kind of Object.keys(state)) url.searchParams.set(kind, state[kind]);
      link.href = url.href;
    }
  }

  function showCurrentSection() {
    for (const link of document.querySelectorAll('.page-nav a')) {
      if (link.hash === location.hash) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
  }

  function refreshPage() {
    for (const kind of Object.keys(state)) {
      for (const button of document.querySelectorAll(`[data-${kind}-choice]`)) {
        if (wiredChoices.has(button)) continue;
        wiredChoices.add(button);
        button.addEventListener('click', () => {
          state[kind] = button.dataset[`${kind}Choice`];
          try {
            localStorage.setItem(keys[kind], state[kind]);
          } catch {
            // Apply the selection on this page and keep offline navigation usable.
          }
          if (offline) {
            const url = new URL(location.href);
            for (const name of Object.keys(state)) url.searchParams.set(name, state[name]);
            try {
              history.replaceState(null, '', url);
            } catch {
              // Some file origins only allow changing the fragment.
            }
          }
          renderPreferences();
        });
      }
    }
    renderPreferences();
    for (const picker of document.querySelectorAll('[data-theme-picker], .shell-picker')) picker.hidden = false;
    showCurrentSection();

    const copyIcon = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5"/><path d="M10 4V3.5A1.5 1.5 0 0 0 8.5 2H3.5A1.5 1.5 0 0 0 2 3.5v5A1.5 1.5 0 0 0 3.5 10H4"/></svg>';
    const doneIcon = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8 3 3 6-6"/></svg>';

    for (const block of document.querySelectorAll('.command')) {
      const heading = block.querySelector('.command-head');
      if (!heading || heading.querySelector('.copy-actions')) continue;
      const code = block.querySelector('code');
      highlightShell(code);
      const button = document.createElement('button');
      const actions = document.createElement('div');
      const status = document.createElement('span');
      const label = block.dataset.copyLabel ?? 'Copy';
      let reset;
      actions.className = 'copy-actions';
      status.setAttribute('role', 'status');
      button.type = 'button';
      button.setAttribute('aria-label', label);
      const showCopy = (text, icon) => {
        button.innerHTML = icon;
        button.append(text);
      };
      showCopy(label, copyIcon);
      button.addEventListener('click', async () => {
        clearTimeout(reset);
        try {
          await navigator.clipboard.writeText(code.textContent);
          button.dataset.copied = '';
          showCopy('Copied', doneIcon);
          status.textContent = 'Copied to clipboard.';
        } catch {
          const selection = window.getSelection();
          if (selection) {
            const range = document.createRange();
            range.selectNodeContents(code);
            selection.removeAllRanges();
            selection.addRange(range);
          }
          status.textContent = 'Use your copy shortcut.';
          status.classList.add('copy-fallback');
        }
        reset = setTimeout(() => {
          delete button.dataset.copied;
          showCopy(label, copyIcon);
          status.classList.remove('copy-fallback');
          status.textContent = '';
        }, 2200);
      });
      actions.append(status, button);
      heading.append(actions);
    }
  }

  window.addEventListener('storage', ({ key, newValue }) => {
    for (const kind of Object.keys(state)) {
      if (key === keys[kind] && options[kind].includes(newValue)) state[kind] = newValue;
    }
    renderPreferences();
  });
  window.addEventListener('hashchange', showCurrentSection);
  window.addEventListener('continuum:docs-navigated', refreshPage);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', refreshPage, { once: true });
  } else {
    refreshPage();
  }
})();
