function bindContexts(root, request, chat) {
  const doc = root.ownerDocument ?? root;
  const get = (id) => root.querySelector("#" + id);
  const list = get("context-list");
  let selectedId;
  let renamingId;
  const contextStatus = get("context-status");
  const questions = get("context-requests");
  const rename = get("rename-project");
  const removal = get("remove-context");
  const removeError = get("remove-context-error");
  const removeButton = removal.querySelector(".danger");
  let removalId;
  let removing = false;
  let source;
  let projects = [];
  let requestSequence = 0;

  async function refreshSource() {
    source = await chat.refreshSource(request);
  }

  async function refreshProjects(preferSource = false) {
    const loaded = [];
    let after;
    do {
      const { projects: page } = await request({ op: "list_projects", include_access: true,
        ...(after && { after }) });
      loaded.push(...page);
      after = page.length === 50 ? page.at(-1).id : undefined;
    } while (after);
    projects = loaded;
    if (preferSource && source) selectedId = source.project_id;
    if (!projects.some(({ id }) => selectedId === id)) selectedId = projects[0]?.id;
    renderProjects();
    await refreshRequests();
  }

  function renderProjects() {
    list.replaceChildren();
    get("context-empty").hidden = projects.length > 0;
    for (const { id, name, enabled } of projects) {
      const row = doc.createElement("li");
      row.dataset.contextId = id;
      const select = doc.createElement("button");
      select.className = "context-name";
      select.textContent = name;
      select.title = name;
      select.setAttribute("aria-pressed", String(selectedId === id));
      select.onclick = () => {
        selectedId = id;
        renderProjects();
        list.querySelector('[aria-pressed="true"]').focus();
        void refreshRequests();
      };
      const toggle = doc.createElement("button");
      toggle.className = "access-switch";
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-label", `Agent access for ${name}`);
      toggle.setAttribute("aria-checked", String(enabled));
      toggle.title = enabled ? "Turn agent access off" : "Turn agent access on";
      toggle.textContent = enabled ? "On" : "Off";
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          await request({ op: "context_access", project_id: id, enabled: !enabled });
          await refreshSource();
          await refreshProjects();
          list.querySelector(`[data-context-id="${id}"] .access-switch`)?.focus();
        } catch (error) {
          contextStatus.textContent = error.message;
          get("request-panel").open = true;
        } finally {
          toggle.disabled = false;
        }
      };
      const pencil = doc.createElement("button");
      pencil.className = "rename-icon";
      pencil.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6 4 4M4 20l1.2-4.8L16 4.4a2.8 2.8 0 0 1 4 4L9.2 19.2 4 20Z"/></svg>';
      pencil.title = "Rename context";
      pencil.setAttribute("aria-label", `Rename ${name}`);
      pencil.onclick = () => {
        renamingId = id;
        rename.hidden = false;
        rename.elements.name.value = name;
        rename.elements.name.focus();
        rename.elements.name.select();
      };
      const remove = doc.createElement("button");
      remove.className = "remove-icon";
      remove.innerHTML = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>';
      remove.title = "Remove context";
      remove.setAttribute("aria-label", `Remove ${name}`);
      remove.onclick = () => {
        removalId = id;
        get("remove-context-title").textContent = `Remove “${name}”?`;
        removeError.textContent = "";
        removal.showModal();
      };
      row.append(select, toggle, pencil, remove);
      list.append(row);
    }
  }

  function renderRequests(entries, projectId) {
    questions.replaceChildren();
    for (const entry of entries) {
      const item = doc.createElement("li");
      const question = doc.createElement("p");
      question.textContent = entry.question;
      item.append(question);
      if (entry.answer !== null && entry.answer !== undefined) {
        const answer = doc.createElement("p");
        answer.textContent = entry.answer;
        item.append(answer);
      } else if (entry.requested_by === "agent" && chat.prepareDraft) {
        const insert = doc.createElement("button");
        insert.className = "request-action";
        insert.textContent = `Prepare for ${chat.name}`;
        insert.disabled = source?.project_id !== projectId || !source.sync_enabled;
        insert.addEventListener("click", async () => {
          insert.disabled = true;
          try {
            const current = await chat.refreshSource(request);
            if (selectedId !== projectId || current?.project_id !== projectId ||
                !current.enabled || !current.sync_enabled) {
              throw new Error("Open a linked chat with sync on for this context.");
            }
            await chat.prepareDraft(entry);
            contextStatus.textContent = `Review and send the draft in ${chat.name}. Bridge saves the matching reply automatically.`;
          } catch (error) {
            contextStatus.textContent = error.message;
          } finally {
            insert.disabled = false;
          }
        });
        item.append(insert);
      }
      questions.append(item);
    }
  }

  async function refreshRequests() {
    const sequence = ++requestSequence;
    questions.replaceChildren();
    const selected = projects.find(({ id }) => id === selectedId);
    contextStatus.textContent = !selected ? "Connect a chat to start a context." :
      selected.enabled ? "" : "This context is unavailable to coding agents while access is off.";
    if (!selected?.enabled) return;
    try {
      const { requests } = await request({ op: "context_requests", project_id: selected.id });
      if (sequence !== requestSequence) return;
      renderRequests(requests, selected.id);
      if (!requests.length) contextStatus.textContent = "No requests for this context.";
    } catch (error) {
      if (sequence === requestSequence) contextStatus.textContent = error.message;
    }
  }

  get("refresh-requests").addEventListener("click", () => void refreshRequests());
  get("cancel-rename").addEventListener("click", () => {
    rename.reset();
    rename.hidden = true;
    list.querySelector(`[data-context-id="${renamingId}"] .rename-icon`)?.focus();
    renamingId = undefined;
  });
  rename.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      await request({ op: "rename_project", project_id: renamingId, name: rename.elements.name.value });
      rename.reset();
      rename.hidden = true;
      await refreshSource();
      await refreshProjects();
    } catch (error) {
      contextStatus.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });

  removal.addEventListener("cancel", (event) => {
    if (removing) event.preventDefault();
  });
  removal.querySelector("form").addEventListener("submit", async (event) => {
    if (event.submitter !== removeButton && !removing) return;
    event.preventDefault();
    if (removing || !removalId) return;
    removing = true;
    const id = removalId;
    for (const button of removal.querySelectorAll("button")) button.disabled = true;
    removeError.textContent = "";
    try {
      await request({ op: "delete_project", project_id: id, confirm: true });
      if (renamingId === id) {
        renamingId = undefined;
        rename.reset();
        rename.hidden = true;
      }
      removal.close("remove");
      projects = projects.filter(project => project.id !== id);
      if (selectedId === id) {
        selectedId = projects[0]?.id;
      }
      renderProjects();
      await refreshSource();
      await refreshProjects();
    } catch (error) {
      if (removal.open) removeError.textContent = error.message;
      else contextStatus.textContent = error.message;
    } finally {
      removing = false;
      for (const button of removal.querySelectorAll("button")) button.disabled = false;
    }
  });

  void (async () => {
    try {
      await refreshSource();
    } catch (error) {
      contextStatus.textContent = error.message;
    }
    await refreshProjects(true).catch((error) => { contextStatus.textContent = error.message; });
  })();
}

export function bindBridgeControls(root, extensionId, send, chat) {
  const get = (id) => root.querySelector("#" + id);
  async function request(payload) {
    let response;
    try {
      response = await send(payload);
    } catch (error) {
      if (/host not found/i.test(error.message)) {
        throw new Error("Continuum host not found. Run the installer’s doctor command for this browser.");
      }
      if (/forbidden|not allowed/i.test(error.message)) {
        throw new Error("The browser refused access. Load the Bridge folder printed by the installer, then try again.");
      }
      throw new Error("Unable to connect to the Continuum host. Check installation and database access with installer doctor.");
    }
    if (!response?.ok) throw new Error(response?.error ?? "No response from Continuum.");
    return response;
  }

  const checkHost = get("check-host");
  const hostStatus = get("host-status");
  get("extension-id").textContent = `Extension ID: ${extensionId ?? "unavailable"}`;
  const bridgeState = get("bridge-state");
  function showConnection(state, label) {
    bridgeState.dataset.state = state;
    bridgeState.textContent = label;
    bridgeState.setAttribute("aria-label", `Local bridge: ${label}`);
  }
  async function verifyHost() {
    showConnection("connecting", "Connecting");
    hostStatus.textContent = "";
    checkHost.disabled = true;
    try {
      const { version, protocol, schema, database_id } = await request({ op: "health" });
      if (protocol !== 1) throw new Error("The native host uses an unsupported protocol version.");
      showConnection("connected", "Connected");
      hostStatus.textContent = `Connected. Host ${version}, protocol ${protocol}, schema ${schema}. Database ID: ${database_id}.`;
    } catch (error) {
      showConnection("disconnected", "Disconnected");
      hostStatus.textContent = error.message;
      get("diagnostics").open = true;
    } finally {
      checkHost.disabled = false;
    }
  }
  checkHost.addEventListener("click", verifyHost);
  void verifyHost();
  bindContexts(root, request, chat);
}
