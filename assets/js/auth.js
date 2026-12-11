(function () {
  const LOCAL_SYSTEM_USERS = Array.isArray(window.AgendaGamaConfig?.demoUsers)
    ? window.AgendaGamaConfig.demoUsers
    : [];

  const LOCAL_USERS_KEY = "agenda-gama-users";
  const LOCAL_SESSION_KEY = "agenda-gama-session";
  const ROLE_LABELS = {
    administrador: "Administrador",
    funcionarios: "Funcionário",
    professores: "Professor",
    responsaveis: "Responsável"
  };
  let cachedSession = null;
  let cachedUsers = [];

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function roleLabel(role) {
    return ROLE_LABELS[role] || role;
  }

  function normalizeRoleOptions(profile, activeRole) {
    const source = Array.isArray(profile?.roles) ? profile.roles : [];
    const options = source.map(function (item) {
      const role = typeof item === "string" ? item : item?.role;
      return role ? {
        role,
        roleLabel: (typeof item === "object" && item?.role_label) || roleLabel(role)
      } : null;
    }).filter(Boolean);

    if (activeRole && !options.some((item) => item.role === activeRole)) {
      options.unshift({ role: activeRole, roleLabel: roleLabel(activeRole) });
    }

    return options;
  }

  function readJson(key, fallback) {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;

    try {
      return JSON.parse(raw);
    } catch (error) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function isOrganizationPage() {
    return window.location.href.includes("/app/organizacao/");
  }

  function isFirstAccessPage() {
    return window.location.href.includes("/app/criar-senha.html");
  }

  function loginPath() {
    return isOrganizationPage() ? "../../index.html" : "../index.html";
  }

  function dashboardPath() {
    return isOrganizationPage() ? "../dashboard.html" : "dashboard.html";
  }

  function enrollmentPath() {
    return isOrganizationPage() ? "../minha-matricula.html" : "minha-matricula.html";
  }

  function firstAccessPath() {
    return isOrganizationPage() ? "../criar-senha.html" : "criar-senha.html";
  }

  function roleCanAccessPage(role, pageRoles) {
    if (!pageRoles || pageRoles === "all") return true;
    return pageRoles.split(",").map((item) => item.trim()).includes(role);
  }

  function localSeedUsers() {
    const savedUsers = readJson(LOCAL_USERS_KEY, null);
    if (Array.isArray(savedUsers) && savedUsers.length) {
      return savedUsers;
    }

    writeJson(LOCAL_USERS_KEY, LOCAL_SYSTEM_USERS);
    return LOCAL_SYSTEM_USERS;
  }

  function getLocalUsers() {
    return localSeedUsers();
  }

  function getLocalSession() {
    return enforceSessionPermissions(readJson(LOCAL_SESSION_KEY, null));
  }

  function saveLocalSession(user) {
    const safeSession = enforceSessionPermissions(user);
    writeJson(LOCAL_SESSION_KEY, safeSession);
    cachedSession = safeSession;
  }

  function clearLocalSession() {
    localStorage.removeItem(LOCAL_SESSION_KEY);
    cachedSession = null;
  }

  function updateLocalAccessStatus(tableKey, email, nextStatus) {
    const storageKey = `agenda-gama-${tableKey}`;
    const records = readJson(storageKey, null);
    if (!Array.isArray(records) || !records.length) {
      return;
    }

    const normalizedEmail = normalizeEmail(email);
    const nextRecords = records.map((item) => (
      normalizeEmail(item?.email) === normalizedEmail
        ? { ...item, access_status: nextStatus }
        : item
    ));

    writeJson(storageKey, nextRecords);
  }

  function mapProfileToSession(user, profile) {
    const role = profile?.role || user.user_metadata?.role || "responsaveis";
    const roleOptions = normalizeRoleOptions(profile, role);
    return {
      userId: user.id,
      name: profile?.full_name || user.user_metadata?.full_name || user.user_metadata?.name || user.email,
      email: normalizeEmail(profile?.email || user.email),
      role: role,
      roleLabel: profile?.role_label || user.user_metadata?.role_label || "Responsavel",
      roles: roleOptions.map((item) => item.role),
      roleOptions,
      canApprove: role !== "responsaveis" && Boolean(profile?.can_approve ?? user.user_metadata?.can_approve ?? false),
      firstAccessPending: Boolean(profile?.first_access_pending ?? user.user_metadata?.first_access_pending ?? false),
      enrollmentAccessStage: profile?.enrollment_access_stage || "active",
      authProvider: "supabase"
    };
  }

  function mapProfileToUser(profile) {
    const role = profile.role || "responsaveis";
    const roleOptions = normalizeRoleOptions(profile, role);
    return {
      userId: profile.id,
      name: profile.full_name,
      email: normalizeEmail(profile.email),
      role: role,
      roleLabel: profile.role_label,
      roles: roleOptions.map((item) => item.role),
      roleOptions,
      canApprove: role !== "responsaveis" && Boolean(profile.can_approve),
      firstAccessPending: Boolean(profile.first_access_pending),
      enrollmentAccessStage: profile.enrollment_access_stage || "active"
    };
  }

  function enforceSessionPermissions(session) {
    if (session && !Array.isArray(session.roles)) {
      const roleOptions = normalizeRoleOptions(session, session.role);
      session = {
        ...session,
        roles: roleOptions.map((item) => item.role),
        roleOptions
      };
    }

    if (!session || session.role !== "responsaveis" || !session.canApprove) {
      return session;
    }

    return { ...session, canApprove: false };
  }

  async function isSupabaseEnabled() {
    return Boolean(window.AgendaGamaSupabase) && await window.AgendaGamaSupabase.isConfigured();
  }

  function isDemoModeEnabled() {
    return window.AgendaGamaConfig?.demoMode === true && LOCAL_SYSTEM_USERS.length > 0;
  }

  async function refreshSupabaseUsers() {
    if (!(await isSupabaseEnabled())) {
      cachedUsers = getLocalUsers();
      return cachedUsers;
    }

    try {
      const profiles = await window.AgendaGamaSupabase.listProfiles();
      cachedUsers = profiles.map(mapProfileToUser);
    } catch (error) {
      cachedUsers = [];
    }

    return cachedUsers;
  }

  function getPersistedSupabaseSession() {
    const session = getLocalSession();
    return session?.authProvider === "supabase" ? session : null;
  }

  async function loadSupabaseSession(options) {
    if (!(await isSupabaseEnabled())) {
      cachedSession = getLocalSession();
      cachedUsers = getLocalUsers();
      return cachedSession;
    }

    const timeoutMs = Number(options?.timeoutMs || 6000);
    const allowFallback = options?.allowFallback !== false;
    const session = await window.AgendaGamaSupabase.waitForSession(timeoutMs);
    if (!session?.user) {
      const fallbackSession = allowFallback ? getPersistedSupabaseSession() : null;
      cachedSession = fallbackSession;
      return fallbackSession;
    }

    const profile = await window.AgendaGamaSupabase.getProfile(session.user.id);
    cachedSession = mapProfileToSession(session.user, profile);
    saveLocalSession(cachedSession);
    await refreshSupabaseUsers();
    return cachedSession;
  }

  async function clearSession() {
    if (await isSupabaseEnabled()) {
      await window.AgendaGamaSupabase.signOut();
      clearLocalSession();
      cachedSession = null;
      cachedUsers = [];
      return;
    }

    clearLocalSession();
  }

  function getSession() {
    return enforceSessionPermissions(cachedSession || getLocalSession());
  }

  function getUsers() {
    return cachedUsers.length ? cachedUsers : getLocalUsers();
  }

  async function switchProfileRole(nextRole) {
    const session = getSession();
    if (!session || !session.roles?.includes(nextRole)) {
      throw new Error("Este perfil nao esta vinculado a sua conta.");
    }

    if (session.role === nextRole) return session;

    if (await isSupabaseEnabled()) {
      await window.AgendaGamaSupabase.setActiveProfileRole(nextRole);
      const authSession = await window.AgendaGamaSupabase.waitForSession(4000);
      if (!authSession?.user) throw new Error("Nao foi possivel atualizar o perfil ativo.");
      const profile = await window.AgendaGamaSupabase.getProfile(authSession.user.id);
      cachedSession = mapProfileToSession(authSession.user, profile);
      saveLocalSession(cachedSession);
      return cachedSession;
    }

    const users = getLocalUsers();
    const userIndex = users.findIndex((item) => normalizeEmail(item.email) === normalizeEmail(session.email));
    if (userIndex === -1) throw new Error("Nao foi possivel localizar esta conta.");

    users[userIndex] = {
      ...users[userIndex],
      role: nextRole,
      roleLabel: roleLabel(nextRole)
    };
    writeJson(LOCAL_USERS_KEY, users);
    saveLocalSession(users[userIndex]);
    return getSession();
  }

  async function redirectAfterLogin(session) {
    window.location.href = session.firstAccessPending ? "app/criar-senha.html" : "app/dashboard.html";
  }

  function syncLoginModeUi(useSupabase) {
    const helperText = document.getElementById("login-helper-text");
    const demoUsers = document.getElementById("demo-users");

    if (helperText) {
      helperText.textContent = useSupabase
        ? "Entre na sua conta."
        : isDemoModeEnabled()
          ? "Acesso demonstrativo."
          : "Acesso temporariamente indisponível.";
    }

    if (demoUsers) {
      demoUsers.hidden = useSupabase || !isDemoModeEnabled();
    }
  }

  async function showLoginFeedbackFromQuery(feedback) {
    if (!feedback) return;

    const url = new URL(window.location.href);
    const shouldForceLogout = url.searchParams.get("force-logout") === "1";

    if (shouldForceLogout) {
      await clearSession();
      url.searchParams.delete("force-logout");
    }

    if (url.searchParams.get("password-created") !== "1") {
      if (shouldForceLogout) {
        window.history.replaceState({}, "", url.toString());
      }
      return;
    }

    feedback.textContent = "Senha criada com sucesso. Entre com seu e-mail e a nova senha para acessar o Agenda Gama.";
    feedback.className = "feedback success";
    url.searchParams.delete("password-created");
    window.history.replaceState({}, "", url.toString());
  }

  function mountLocalLogin(form, feedback) {
    localSeedUsers();

    form?.addEventListener("submit", function (event) {
      event.preventDefault();

      const formData = new FormData(form);
      const email = normalizeEmail(formData.get("email"));
      const password = String(formData.get("password") || "").trim();
      const user = getLocalUsers().find((item) => normalizeEmail(item.email) === email && item.password === password);

      if (!user) {
        feedback.textContent = "Credenciais invalidas. Verifique o e-mail e a senha.";
        feedback.className = "feedback error";
        return;
      }

      saveLocalSession(user);
      feedback.textContent = "Acesso liberado. Redirecionando...";
      feedback.className = "feedback success";

      setTimeout(function () {
        redirectAfterLogin(user);
      }, 400);
    });
  }

  async function mountSupabaseLogin(form, feedback) {
    const session = await loadSupabaseSession({ timeoutMs: 8000, allowFallback: false });
    if (session) {
      feedback.textContent = "Sessao encontrada. Redirecionando...";
      feedback.className = "feedback success";
      form.hidden = true;
      redirectAfterLogin(session);
      return;
    }

    form?.addEventListener("submit", async function (event) {
      event.preventDefault();

      const formData = new FormData(form);
      const email = normalizeEmail(formData.get("email"));
      const password = String(formData.get("password") || "").trim();
      const response = await window.AgendaGamaSupabase.signInWithPassword(email, password);

      if (response.error) {
        feedback.textContent = response.error.message || "Nao foi possivel autenticar no Supabase.";
        feedback.className = "feedback error";
        return;
      }

      let nextSession = await loadSupabaseSession({ timeoutMs: 8000, allowFallback: false });
      if (!nextSession) {
        feedback.textContent = "Autenticacao realizada, mas nao foi possivel carregar o perfil do usuario.";
        feedback.className = "feedback error";
        return;
      }

      if (nextSession.firstAccessPending) {
        feedback.textContent = "Antes de continuar, defina sua senha pessoal.";
        feedback.className = "feedback success";
        redirectAfterLogin(nextSession);
        return;
      }

      feedback.textContent = "Acesso liberado. Redirecionando...";
      feedback.className = "feedback success";

      setTimeout(function () {
        redirectAfterLogin(nextSession);
      }, 400);
    });
  }

  async function mountLogin() {
    const form = document.getElementById("login-form");
    const feedback = document.getElementById("login-feedback");
    const activeSession = document.getElementById("active-session");
    const recoveryForm = document.getElementById("password-recovery-form");
    const recoveryLink = document.getElementById("show-password-recovery");
    const cancelRecovery = document.getElementById("cancel-password-recovery");

    if (!form || !feedback) {
      return;
    }

    recoveryLink?.addEventListener("click", function () {
      const loginEmail = form.elements.email;
      const recoveryEmail = recoveryForm?.elements.email;
      if (recoveryEmail && loginEmail?.value) recoveryEmail.value = loginEmail.value;
      form.hidden = true;
      recoveryLink.hidden = true;
      if (recoveryForm) recoveryForm.hidden = false;
      feedback.textContent = "";
      feedback.className = "feedback";
      recoveryEmail?.focus();
    });

    cancelRecovery?.addEventListener("click", function () {
      if (recoveryForm) recoveryForm.hidden = true;
      form.hidden = false;
      if (recoveryLink) recoveryLink.hidden = false;
      feedback.textContent = "";
      feedback.className = "feedback";
    });

    recoveryForm?.addEventListener("submit", async function (event) {
      event.preventDefault();
      const submitButton = recoveryForm.querySelector('[type="submit"]');
      const email = normalizeEmail(new FormData(recoveryForm).get("email"));
      submitButton.disabled = true;
      feedback.textContent = "Enviando solicitação...";
      feedback.className = "feedback";

      try {
        const response = await window.AgendaGamaSupabase.requestPasswordRecovery(email);
        if (response.error) throw response.error;
        feedback.textContent = "Se esse e-mail estiver cadastrado, enviaremos um link para redefinir a senha. Confira também o spam.";
        feedback.className = "feedback success";
      } catch (error) {
        feedback.textContent = error?.message || "Não foi possível enviar o link agora. Tente novamente mais tarde.";
        feedback.className = "feedback error";
      } finally {
        submitButton.disabled = false;
      }
    });

    if (activeSession) {
      activeSession.hidden = true;
      activeSession.innerHTML = "";
    }

    const supabaseEnabled = await isSupabaseEnabled();
    syncLoginModeUi(supabaseEnabled);
    await showLoginFeedbackFromQuery(feedback);

    if (supabaseEnabled) {
      await mountSupabaseLogin(form, feedback);
      return;
    }

    if (!isDemoModeEnabled()) {
      feedback.textContent = "Não foi possível conectar ao serviço de acesso. Atualize a página e tente novamente.";
      feedback.className = "feedback error";
      Array.from(form.elements).forEach(function (element) {
        element.disabled = true;
      });
      return;
    }

    const session = getLocalSession();
    if (session) {
      feedback.textContent = "Sessao encontrada. Redirecionando...";
      feedback.className = "feedback success";
      form.hidden = true;
      redirectAfterLogin(session);
      return;
    }

    mountLocalLogin(form, feedback);
  }

  async function mountFirstAccess() {
    const summary = document.getElementById("first-access-user");
    const form = document.getElementById("first-access-form");
    const feedback = document.getElementById("first-access-feedback");
    const logoutButton = document.getElementById("first-access-logout");
    const pageEyebrow = document.getElementById("password-page-eyebrow");
    const pageTitle = document.getElementById("password-page-title");
    const pageDescription = document.getElementById("password-page-description");
    const formTitle = document.getElementById("password-form-title");
    const formDescription = document.getElementById("password-form-description");
    const savePasswordButton = document.getElementById("save-password-button");

    if (!summary || !form || !feedback) {
      return;
    }

    let session = null;
    const recoveryMode = new URLSearchParams(window.location.search).get("password-recovery") === "1";
    const changePasswordMode = new URLSearchParams(window.location.search).get("change-password") === "1";
    const openedFromInvite = window.AgendaGamaSupabase?.hasAuthRedirectParameters?.() || false;
    if (recoveryMode) {
      if (pageEyebrow) pageEyebrow.textContent = "Recuperação de acesso";
      if (pageTitle) pageTitle.textContent = "Redefina sua senha";
      if (pageDescription) pageDescription.textContent = "Crie uma nova senha para voltar a acessar o Agenda Gama.";
      if (formTitle) formTitle.textContent = "Nova senha";
      if (formDescription) formDescription.textContent = "Escolha a senha que você usará nos próximos acessos.";
      if (savePasswordButton) savePasswordButton.textContent = "Redefinir senha";
    }
    if (changePasswordMode) {
      if (pageEyebrow) pageEyebrow.textContent = "Segurança da conta";
      if (pageTitle) pageTitle.textContent = "Altere sua senha";
      if (pageDescription) pageDescription.textContent = "Defina uma senha nova para proteger seu acesso ao Agenda Gama.";
      if (formTitle) formTitle.textContent = "Nova senha";
      if (formDescription) formDescription.textContent = "A alteração vale somente para sua conta do Agenda Gama.";
      if (savePasswordButton) savePasswordButton.textContent = "Alterar senha";
    }
    summary.innerHTML = recoveryMode
      ? "<p><strong>Validando link de recuperação...</strong></p>"
      : "<p><strong>Validando convite...</strong></p>";
    form.hidden = true;

    if (await isSupabaseEnabled()) {
      try {
        session = await window.AgendaGamaSupabase.recoverSessionFromUrl();
        if (!session?.user) {
          session = await window.AgendaGamaSupabase.waitForSession(15000);
        }
      } catch (error) {
        summary.innerHTML = recoveryMode
          ? "<p><strong>Não foi possível validar este link.</strong></p>"
          : "<p><strong>Não foi possível validar este convite.</strong></p>";
        feedback.textContent = error?.message || (recoveryMode
          ? "O link pode ter expirado. Solicite uma nova recuperação de senha."
          : "O link pode ter expirado. Solicite o reenvio do convite à escola.");
        feedback.className = "feedback error";
        return;
      }
      if (!session?.user) {
        summary.innerHTML = recoveryMode
          ? "<p><strong>Link de recuperação inválido ou expirado.</strong></p>"
          : "<p><strong>Convite ainda não confirmado.</strong></p>";
        feedback.textContent = recoveryMode
          ? "Volte ao login e solicite um novo link de recuperação."
          : "Abra novamente o link recebido por e-mail. Se o problema continuar, peça à escola para reenviar o convite.";
        feedback.className = "feedback error";
        return;
      }

      const profile = await window.AgendaGamaSupabase.getProfile(session.user.id);
      cachedSession = mapProfileToSession(session.user, profile);
      await refreshSupabaseUsers();

      if (!cachedSession.firstAccessPending && !openedFromInvite && !recoveryMode && !changePasswordMode) {
        await clearSession();
        window.location.href = "../index.html?password-created=1";
        return;
      }
    } else {
      session = getLocalSession();
      if (!session) {
        window.location.href = "../index.html";
        return;
      }

      cachedSession = session;
      if (!session.firstAccessPending && !changePasswordMode) {
        clearLocalSession();
        window.location.href = "../index.html?password-created=1";
        return;
      }
    }

    summary.innerHTML = `
      <p><strong>Conta:</strong> ${cachedSession.name}</p>
      <p><strong>E-mail:</strong> ${cachedSession.email}</p>
    `;
    form.hidden = false;

    form.addEventListener("submit", async function (event) {
      event.preventDefault();

      const formData = new FormData(form);
      const password = String(formData.get("password") || "").trim();
      const confirmPassword = String(formData.get("confirmPassword") || "").trim();

      if (password.length < 6) {
        feedback.textContent = "A nova senha precisa ter pelo menos 6 caracteres.";
        feedback.className = "feedback error";
        return;
      }

      if (password !== confirmPassword) {
        feedback.textContent = "As senhas informadas nao coincidem.";
        feedback.className = "feedback error";
        return;
      }

      try {
        if (await isSupabaseEnabled()) {
          const passwordResult = await window.AgendaGamaSupabase.updatePassword(
            password,
            recoveryMode || changePasswordMode ? undefined : { first_access_pending: false }
          );
          if (passwordResult.error) {
            feedback.textContent = /auth session missing/i.test(passwordResult.error.message || "")
              ? recoveryMode
                ? "O link de recuperação expirou. Volte ao login e solicite um novo link."
                : "Sua sessão de convite expirou. Abra novamente o link recebido por e-mail ou solicite um novo convite à escola."
              : passwordResult.error.message || "Não foi possível salvar a nova senha.";
            feedback.className = "feedback error";
            return;
          }

          if (recoveryMode) {
            await clearSession();
          } else if (changePasswordMode) {
            // Keep the signed-in session after changing the password from account settings.
          } else {
            await window.AgendaGamaSupabase.completeFirstAccess();

            try {
              const [responsaveis, professores, equipe] = await Promise.all([
                window.AgendaGamaSupabase.fetchTable("responsaveis"),
                window.AgendaGamaSupabase.fetchTable("professores"),
                window.AgendaGamaSupabase.fetchTable("equipe")
              ]);

              const nextResponsaveis = responsaveis
                .filter((item) => item.auth_user_id === cachedSession.userId)
                .map((item) => window.AgendaGamaSupabase.saveRow("responsaveis", {
                  ...item,
                  access_status: "Acesso ativo"
                }));

              const nextProfessores = professores
                .filter((item) => item.auth_user_id === cachedSession.userId)
                .map((item) => window.AgendaGamaSupabase.saveRow("professores", {
                  ...item,
                  access_status: "Acesso ativo"
                }));

              const nextEquipe = equipe
                .filter((item) => item.auth_user_id === cachedSession.userId)
                .map((item) => window.AgendaGamaSupabase.saveRow("equipe", {
                  ...item,
                  access_status: "Acesso ativo"
                }));

              await Promise.all([...nextResponsaveis, ...nextProfessores, ...nextEquipe]);
            } catch (error) {
              // Silencioso para nao bloquear a troca de senha caso a tabela ainda nao esteja populada.
            }

            cachedSession.firstAccessPending = false;
            await clearSession();
          }
        } else {
          const users = getLocalUsers();
          const userIndex = users.findIndex((item) => normalizeEmail(item.email) === normalizeEmail(cachedSession.email));
          if (userIndex === -1) {
            feedback.textContent = "Nao foi possivel localizar essa conta local.";
            feedback.className = "feedback error";
            return;
          }

          users[userIndex] = {
            ...users[userIndex],
            password,
            firstAccessPending: false
          };
          writeJson(LOCAL_USERS_KEY, users);
          cachedSession = users[userIndex];
          updateLocalAccessStatus("responsaveis", cachedSession.email, "Acesso ativo");
          updateLocalAccessStatus("professores", cachedSession.email, "Acesso ativo");
          updateLocalAccessStatus("equipe", cachedSession.email, "Acesso ativo");
          if (!changePasswordMode) clearLocalSession();
        }

        feedback.textContent = changePasswordMode
          ? "Senha alterada com sucesso. Voltando ao Agenda Gama..."
          : recoveryMode
          ? "Senha redefinida com sucesso. Redirecionando para o login..."
          : "Senha criada com sucesso. Redirecionando para a tela de login...";
        feedback.className = "feedback success";

        setTimeout(function () {
          window.location.href = changePasswordMode
            ? "./dashboard.html"
            : "../index.html?password-created=1&force-logout=1";
        }, 700);
      } catch (error) {
        feedback.textContent = /auth session missing/i.test(error?.message || "")
          ? "Sua sessão de convite expirou. Abra novamente o link recebido por e-mail ou solicite um novo convite à escola."
          : error?.message || "Não foi possível concluir a criação da senha agora.";
        feedback.className = "feedback error";
      }
    });

    logoutButton?.addEventListener("click", async function () {
      await clearSession();
      window.location.href = "../index.html";
    });
  }

  async function protectPage() {
    const session = await loadSupabaseSession({ timeoutMs: 8000, allowFallback: false });
    if (!session) {
      window.location.href = loginPath();
      return null;
    }

    if (session.firstAccessPending && !isFirstAccessPage()) {
      window.location.href = firstAccessPath();
      return null;
    }

    const pageRoles = document.body.dataset.roles || "all";
    if (!roleCanAccessPage(session.role, pageRoles)) {
      window.location.href = dashboardPath();
      return null;
    }

    if (session.role === "responsaveis" && session.enrollmentAccessStage === "pre_enrollment") {
      const allowedPages = new Set(["dashboard", "enrollment", "first-access"]);
      const currentPage = document.body.dataset.page || "";
      if (!allowedPages.has(currentPage)) {
        window.location.href = enrollmentPath();
        return null;
      }
    }

    return session;
  }

  function provisionLocalRoleAccess(record, options) {
    const normalizedEmail = normalizeEmail(record.email);
    if (!normalizedEmail) {
      return { ok: false, error: "Informe um e-mail valido para esse cadastro." };
    }

    const previousRecord = options?.previousRecord || null;
    const role = options?.role || "responsaveis";
    const roleLabel = options?.roleLabel || "Responsavel";
    const accessTitle = options?.accessTitle || "Acesso preparado em modo local";
    const users = getLocalUsers();
    const existingUser = users.find((user) => normalizeEmail(user.email) === normalizedEmail);
    const temporaryPassword = `gama${Math.floor(100000 + Math.random() * 900000)}!`;
    const nextUser = existingUser || {
      name: record.nome,
      email: normalizedEmail,
      role,
      roleLabel,
      roles: [role],
      roleOptions: [{ role, roleLabel }],
      canApprove: false,
      password: temporaryPassword,
      firstAccessPending: true
    };
    const roleOptions = normalizeRoleOptions(nextUser, nextUser.role);
    if (!roleOptions.some((item) => item.role === role)) {
      roleOptions.push({ role, roleLabel });
    }

    const nextUsers = users.filter((user) => normalizeEmail(user.email) !== normalizedEmail);
    nextUsers.unshift({
      ...nextUser,
      name: record.nome,
      email: normalizedEmail,
      roles: roleOptions.map((item) => item.role),
      roleOptions
    });
    writeJson(LOCAL_USERS_KEY, nextUsers);

    return {
      ok: true,
      user: { ...nextUser, name: record.nome, email: normalizedEmail },
      accessStatus: nextUser.firstAccessPending ? "Convite pendente" : "Acesso ativo",
      notice: {
        to: normalizedEmail,
        deliveryStatus: "registrada-no-sistema",
        title: existingUser ? "Perfil vinculado a conta existente" : accessTitle,
        body: existingUser
          ? `O novo perfil foi vinculado a conta de ${record.nome}. O mesmo e-mail e a mesma senha continuam validos.`
          : `Conta local criada para ${record.nome}. Senha temporaria: ${temporaryPassword}`
      }
    };
  }

  function provisionResponsibleAccess(record, options) {
    return provisionLocalRoleAccess(record, {
      ...options,
      role: "responsaveis",
      roleLabel: "Responsavel",
      accessTitle: "Acesso de responsavel preparado em modo local"
    });
  }

  function provisionProfessorAccess(record, options) {
    return provisionLocalRoleAccess(record, {
      ...options,
      role: "professores",
      roleLabel: "Professor",
      accessTitle: "Acesso de professor preparado em modo local"
    });
  }

  function provisionFuncionarioAccess(record, options) {
    return provisionLocalRoleAccess(record, {
      ...options,
      role: "funcionarios",
      roleLabel: "Funcionario",
      accessTitle: "Acesso de funcionario preparado em modo local"
    });
  }

  function removeLocalRoleAccess(email, remainingRecords, role) {
    const normalizedEmail = normalizeEmail(email);
    const stillInUse = (remainingRecords || []).some((item) => normalizeEmail(item.email) === normalizedEmail);
    if (stillInUse) return;

    const users = getLocalUsers();
    const account = users.find((user) => normalizeEmail(user.email) === normalizedEmail);
    if (!account) return;

    const remainingRoles = normalizeRoleOptions(account, account.role).filter((item) => item.role !== role);
    const nextUsers = users.filter((user) => normalizeEmail(user.email) !== normalizedEmail);
    if (remainingRoles.length) {
      const activeRole = account.role === role ? remainingRoles[0].role : account.role;
      nextUsers.unshift({
        ...account,
        role: activeRole,
        roleLabel: roleLabel(activeRole),
        roles: remainingRoles.map((item) => item.role),
        roleOptions: remainingRoles
      });
    }
    writeJson(LOCAL_USERS_KEY, nextUsers);

    if (cachedSession && normalizeEmail(cachedSession.email) === normalizedEmail) {
      const updatedAccount = nextUsers.find((user) => normalizeEmail(user.email) === normalizedEmail);
      if (updatedAccount) saveLocalSession(updatedAccount);
      else clearLocalSession();
    }
  }

  function removeResponsibleAccess(email, remainingRecords) {
    removeLocalRoleAccess(email, remainingRecords, "responsaveis");
  }

  function removeProfessorAccess(email, remainingRecords) {
    removeLocalRoleAccess(email, remainingRecords, "professores");
  }

  function removeFuncionarioAccess(email, remainingRecords) {
    removeLocalRoleAccess(email, remainingRecords, "funcionarios");
  }

  window.AgendaGamaAuth = {
    mountLogin,
    mountFirstAccess,
    protectPage,
    getSession,
    clearSession,
    getUsers,
    switchProfileRole,
    provisionResponsibleAccess,
    removeResponsibleAccess,
    provisionProfessorAccess,
    removeProfessorAccess,
    provisionFuncionarioAccess,
    removeFuncionarioAccess,
    isSupabaseEnabled
  };
})();
