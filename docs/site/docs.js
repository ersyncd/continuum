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

  document.addEventListener('DOMContentLoaded', () => {
    const offlineLinks = [];
    if (offline) {
      for (const link of document.querySelectorAll('a[href]')) {
        const href = link.getAttribute('href');
        if (/^[a-z-]+\.html(?:[?#]|$)/i.test(href)) offlineLinks.push(link);
      }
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
      for (const link of offlineLinks) {
        const url = new URL(link.href);
        for (const kind of Object.keys(state)) url.searchParams.set(kind, state[kind]);
        link.href = url.href;
      }
    }

    for (const kind of Object.keys(state)) {
      for (const button of document.querySelectorAll(`[data-${kind}-choice]`)) {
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
    window.addEventListener('storage', ({ key, newValue }) => {
      for (const kind of Object.keys(state)) {
        if (key === keys[kind] && options[kind].includes(newValue)) state[kind] = newValue;
      }
      renderPreferences();
    });
    renderPreferences();
    for (const picker of document.querySelectorAll('[data-theme-picker], .shell-picker')) picker.hidden = false;

    const sectionLinks = document.querySelectorAll('.page-nav a');
    const showCurrentSection = () => {
      for (const link of sectionLinks) {
        if (link.hash === location.hash) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      }
    };
    if (sectionLinks.length) {
      showCurrentSection();
      window.addEventListener('hashchange', showCurrentSection);
    }

    const copyIcon = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5"/><path d="M10 4V3.5A1.5 1.5 0 0 0 8.5 2H3.5A1.5 1.5 0 0 0 2 3.5v5A1.5 1.5 0 0 0 3.5 10H4"/></svg>';
    const doneIcon = '<svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m3.5 8 3 3 6-6"/></svg>';

    for (const block of document.querySelectorAll('.command')) {
      const code = block.querySelector('code');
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
      block.querySelector('.command-head').append(actions);
    }
  });
})();
