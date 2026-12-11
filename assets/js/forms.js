(function () {
  function setFeedback(feedbackEl, message, type) {
    if (!feedbackEl) return;
    feedbackEl.hidden = !message;
    feedbackEl.textContent = message || "";
    feedbackEl.className = type ? `feedback ${type}` : "feedback";
  }

  function getErrorMessage(error, fallbackMessage) {
    if (!error) return fallbackMessage;
    if (typeof error === "string") return error;
    const message = String(error.message || "");
    const normalizedMessage = message.toLowerCase();

    if (error.code === "42501" || normalizedMessage.includes("row-level security") || normalizedMessage.includes("permission denied")) {
      return "Sua conta não tem permissão para concluir este cadastro. Saia, entre novamente e confira se o perfil é Administrador ou Funcionário.";
    }

    if (normalizedMessage.includes("failed to fetch") || normalizedMessage.includes("network") || normalizedMessage.includes("timeout")) {
      return "Não foi possível conectar ao banco agora. Confira a internet e tente novamente em alguns instantes.";
    }

    if (error.code === "23503" || normalizedMessage.includes("foreign key constraint")) {
      return "Este registro ainda possui vínculos no sistema. Remova os vínculos relacionados ou tente novamente pela tela correspondente.";
    }

    if (message) return message;
    return fallbackMessage;
  }

  function setSubmittingState(submitButton, isSubmitting, idleLabel) {
    if (!submitButton) return;
    submitButton.disabled = isSubmitting;
    submitButton.textContent = isSubmitting ? "Salvando..." : idleLabel;
  }

  function escapeAttribute(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function canResendAccessInvite(item) {
    const status = String(item?.access_status || "").trim().toLowerCase();
    return Boolean(item?.email) && (status.includes("convite") || status.includes("pendente"));
  }

  async function resendAccessInvite(item, role) {
    if (!(await window.AgendaGamaAuth.isSupabaseEnabled())) {
      throw new Error("O reenvio de e-mail esta disponivel apenas no sistema publicado.");
    }

    const siteUrl = await window.AgendaGamaSupabase.getSiteUrl();
    return await window.AgendaGamaSupabase.invokeFunction("resend-access-invite", {
      record: item,
      role,
      siteUrl
    });
  }

  async function mountCrud(config) {
    const form = config.formId ? document.getElementById(config.formId) : null;
    const tableBody = config.tableBodyId ? document.getElementById(config.tableBodyId) : null;
    const searchInput = config.searchInputId ? document.getElementById(config.searchInputId) : null;

    if (!form && !tableBody) {
      window.addEventListener("agenda-shell-ready", function handleReady() {
        window.removeEventListener("agenda-shell-ready", handleReady);
        mountCrud(config);
      });
      return;
    }

    const mountFlagEl = form || tableBody;
    if (mountFlagEl?.dataset.crudMounted === "true") {
      return;
    }

    if (mountFlagEl) {
      mountFlagEl.dataset.crudMounted = "true";
    }

    const emptyState = config.emptyStateId ? document.getElementById(config.emptyStateId) : null;
    const totalEl = config.totalId ? document.getElementById(config.totalId) : null;
    const feedbackEl = config.feedbackId ? document.getElementById(config.feedbackId) : null;
    const table = tableBody ? tableBody.closest("table") : null;
    const headerRow = table?.querySelector("thead tr");
    const submitButton = form ? form.querySelector('button[type="submit"]') : null;
    const defaultSubmitText = submitButton ? submitButton.textContent : "Salvar";
    let cancelButton = form ? form.querySelector(".crud-cancel") : null;
    let editingId = null;
    let items = [];

    if (headerRow && !headerRow.querySelector(".crud-actions-header")) {
      const th = document.createElement("th");
      th.textContent = "Acoes";
      th.className = "crud-actions-header";
      headerRow.appendChild(th);
    }

    if (submitButton && form && !cancelButton) {
      cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.textContent = "Cancelar edicao";
      cancelButton.className = "btn btn-secondary full crud-cancel";
      cancelButton.hidden = true;
      submitButton.insertAdjacentElement("afterend", cancelButton);
    }

    async function refreshItems() {
      items = await window.AgendaGamaDataStore.list(config.storageKey, config.seedData || []);
      if (totalEl) {
        totalEl.textContent = String(items.length).padStart(2, "0");
      }
    }

    function populateForm(item) {
      if (!form || !item) return;

      if (config.populateForm) {
        config.populateForm(form, item);
        return;
      }

      Object.entries(item).forEach(([key, value]) => {
        if (key === "id") return;
        const field = form.elements.namedItem(key);
        if (field) {
          field.value = value;
        }
      });
    }

    function resetEditingState() {
      editingId = null;
      try {
        const cachedEdit = JSON.parse(window.sessionStorage.getItem("agenda-gama-crud-edit") || "null");
        if (cachedEdit?.storageKey === config.storageKey) window.sessionStorage.removeItem("agenda-gama-crud-edit");
      } catch (_) {
        window.sessionStorage.removeItem("agenda-gama-crud-edit");
      }
      if (submitButton) {
        submitButton.textContent = config.submitLabel || defaultSubmitText;
      }
      if (cancelButton) {
        cancelButton.hidden = true;
      }
      form?.reset();
      if (config.afterSubmit) {
        config.afterSubmit(form);
      }
      config.onEditingStateChange?.({ editing: false, item: null, form });

      if (form) {
        const url = new URL(window.location.href);
        url.searchParams.delete("id");
        url.searchParams.delete("edit");
        window.history.replaceState({}, "", url.toString());
      }
    }

    function renderColumn(column, item) {
      if (typeof column.render === "function") {
        return column.render(item[column.key], item);
      }

      const value = item[column.key];
      if (column.type === "tag") {
        return `<span class="tag">${value || "-"}</span>`;
      }

      return value || "-";
    }

    function getVisibleItems() {
      const query = searchInput ? searchInput.value.trim().toLowerCase() : "";
      if (!query) return items;

      return items.filter((item) => {
        const keys = config.searchKeys || Object.keys(item);
        return keys.some((key) => String(item[key] || "").toLowerCase().includes(query));
      });
    }

    function render() {
      if (!tableBody) return;

      const visibleItems = getVisibleItems();
      const headerLabels = Array.from(table?.querySelectorAll("thead th") || []).map(function (header) {
        return header.textContent.trim();
      });
      tableBody.innerHTML = visibleItems.map((item) => `
        <tr data-id="${item.id || ""}">
          ${config.columns.map((column, index) => `<td data-label="${escapeAttribute(column.label || headerLabels[index] || column.key)}">${renderColumn(column, item)}</td>`).join("")}
          <td data-label="${escapeAttribute(headerLabels[config.columns.length] || "Acoes")}">
            <div class="table-actions">
              ${config.viewPageUrl ? '<button type="button" class="btn btn-primary btn-sm crud-view">Ver perfil</button>' : ""}
              ${(config.rowActions || []).filter(function (action) {
                return typeof action.show !== "function" || action.show(item);
              }).map(function (action) {
                return `<button type="button" class="btn btn-secondary btn-sm crud-row-action ${escapeAttribute(action.className || "")}" data-crud-action="${escapeAttribute(action.key)}">${action.label}</button>`;
              }).join("")}
              <button type="button" class="btn btn-secondary btn-sm crud-edit">Editar</button>
              <button type="button" class="btn btn-secondary btn-sm crud-delete">Excluir</button>
            </div>
          </td>
        </tr>
      `).join("");

      if (emptyState) {
        emptyState.hidden = visibleItems.length > 0;
        if (!visibleItems.length && searchInput?.value.trim()) {
          emptyState.textContent = config.searchEmptyMessage || "Nenhum registro encontrado para a busca informada.";
        } else if (config.emptyMessage) {
          emptyState.textContent = config.emptyMessage;
        }
      }
    }

    async function loadEditingStateFromUrl() {
      if (!form) return;

      const params = new URLSearchParams(window.location.search);
      const editingParam = params.get("id") || params.get("edit");
      let cachedEdit = null;
      try {
        const parsed = JSON.parse(window.sessionStorage.getItem("agenda-gama-crud-edit") || "null");
        if (parsed?.storageKey === config.storageKey && parsed?.item?.id) cachedEdit = parsed.item;
      } catch (_) {
        cachedEdit = null;
      }
      if (!editingParam && !cachedEdit) return;

      let item = editingParam
        ? items.find(function (candidate) { return String(candidate.id) === String(editingParam); }) || cachedEdit
        : cachedEdit;
      if (editingParam && !item) {
        try {
          item = await window.AgendaGamaDataStore.getById(config.storageKey, editingParam, config.seedData || []) || cachedEdit;
        } catch (error) {
          if (!cachedEdit) throw error;
        }
      }
      if (!item) return;

      editingId = item.id;
      populateForm(item);
      if (submitButton) {
        submitButton.textContent = config.editSubmitLabel || "Salvar alteracoes";
      }
      if (cancelButton) {
        cancelButton.hidden = false;
      }
      config.onEditingStateChange?.({ editing: true, item, form });
    }

    try {
      await refreshItems();
      await loadEditingStateFromUrl();
      render();
    } catch (error) {
      items = [];
      render();
      setFeedback(feedbackEl, getErrorMessage(error, "Nao foi possivel carregar os dados desta tela agora."), "error");
    }

    form?.addEventListener("submit", async function (event) {
      event.preventDefault();
      setFeedback(feedbackEl, "", "");
      setSubmittingState(submitButton, true, config.submitLabel || defaultSubmitText);

      try {
        let data = config.getFormData
          ? config.getFormData(form)
          : Object.fromEntries(new FormData(form).entries());

        if (editingId) {
          data.id = editingId;
        }

        const previousItem = editingId ? items.find((item) => item.id === editingId) : null;
        let meta = null;

        if (config.beforeSave) {
          const result = await config.beforeSave({
            data,
            editingId,
            items: [...items],
            previousItem,
            form
          });

          if (result?.error) {
            setFeedback(feedbackEl, result.error, "error");
            return;
          }

          if (result && Object.prototype.hasOwnProperty.call(result, "data")) {
            data = result.data;
          }

          if (result?.meta) {
            meta = result.meta;
          }
        }

        let savedItem = null;

        if (config.customSave) {
          const customSaveResult = await config.customSave({
            data,
            editingId,
            items: [...items],
            previousItem,
            form
          });

          if (customSaveResult?.error) {
            setFeedback(feedbackEl, customSaveResult.error, "error");
            return;
          }

          savedItem = customSaveResult?.item || data;
          meta = customSaveResult?.meta || meta;
        } else {
          savedItem = await window.AgendaGamaDataStore.save(config.storageKey, data, config.seedData || []);
        }

        if (config.afterSave) {
          await config.afterSave({
            data,
            item: savedItem,
            editingId,
            previousItem,
            items: [...items],
            meta,
            form
          });
        }

        const redirectAfterSubmit = meta?.redirectAfterSubmit || config.redirectAfterSubmit;
        resetEditingState();

        if (redirectAfterSubmit) {
          window.location.href = redirectAfterSubmit;
          return;
        }

        await refreshItems();
        render();

        if (config.successMessage) {
          setFeedback(feedbackEl, config.successMessage, "success");
        }
      } catch (error) {
        setFeedback(feedbackEl, getErrorMessage(error, "Nao foi possivel salvar este cadastro agora."), "error");
      } finally {
        setSubmittingState(submitButton, false, editingId ? (config.editSubmitLabel || "Salvar alteracoes") : (config.submitLabel || defaultSubmitText));
      }
    });

    cancelButton?.addEventListener("click", function () {
      setFeedback(feedbackEl, "", "");
      resetEditingState();
      if (config.cancelRedirect) {
        window.location.href = config.cancelRedirect;
      }
    });

    searchInput?.addEventListener("input", render);

    tableBody?.addEventListener("click", async function (event) {
      const row = event.target.closest("tr");
      if (!row) return;

      const id = row.dataset.id;
      if (!id) return;
      const item = items.find((currentItem) => currentItem.id === id);
      if (!item) return;

      if (event.target.closest(".crud-view") && config.viewPageUrl) {
        window.location.href = `${config.viewPageUrl}?id=${encodeURIComponent(id)}`;
        return;
      }

      const rowActionButton = event.target.closest(".crud-row-action");
      if (rowActionButton) {
        const action = (config.rowActions || []).find((candidate) => candidate.key === rowActionButton.dataset.crudAction);
        if (!action?.onClick) return;

        setFeedback(feedbackEl, "", "");
        const idleLabel = rowActionButton.textContent;
        rowActionButton.disabled = true;
        rowActionButton.textContent = action.loadingLabel || "Aguarde...";

        try {
          const result = await action.onClick({ item, items: [...items], button: rowActionButton });
          if (result?.message) {
            setFeedback(feedbackEl, result.message, "success");
          }
        } catch (error) {
          setFeedback(feedbackEl, getErrorMessage(error, "Nao foi possivel concluir esta acao agora."), "error");
        } finally {
          rowActionButton.disabled = false;
          rowActionButton.textContent = idleLabel;
        }
        return;
      }

      if (event.target.closest(".crud-delete")) {
        setFeedback(feedbackEl, "", "");

        try {
          if (config.beforeDelete) {
            const result = await config.beforeDelete({
              id,
              item,
              items: [...items]
            });

            if (result?.error) {
              setFeedback(feedbackEl, result.error, "error");
              return;
            }

            if (result?.cancel) {
              return;
            }
          }

          if (config.customDelete) {
            const deleteResult = await config.customDelete({
              id,
              item,
              items: [...items]
            });

            if (deleteResult?.error) {
              setFeedback(feedbackEl, deleteResult.error, "error");
              return;
            }
          } else {
            await window.AgendaGamaDataStore.remove(config.storageKey, id, config.seedData || []);
          }

          if (config.afterDelete) {
            await config.afterDelete({
              id,
              item,
              items: [...items]
            });
          }

          await refreshItems();
          render();
        } catch (error) {
          setFeedback(feedbackEl, getErrorMessage(error, "Nao foi possivel excluir este registro agora."), "error");
        }
        return;
      }

      if (event.target.closest(".crud-edit")) {
        setFeedback(feedbackEl, "", "");
        if (config.editPageUrl) {
          window.sessionStorage.setItem("agenda-gama-crud-edit", JSON.stringify({
            storageKey: config.storageKey,
            item,
            savedAt: Date.now()
          }));
          window.location.href = `${config.editPageUrl}?id=${encodeURIComponent(id)}`;
          return;
        }

        editingId = id;
        populateForm(item);
        if (submitButton) {
          submitButton.textContent = config.editSubmitLabel || "Salvar alteracoes";
        }
        if (cancelButton) {
          cancelButton.hidden = false;
        }
        form?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  window.AgendaGamaForms = {
    mountCrud,
    canResendAccessInvite,
    resendAccessInvite
  };
})();
