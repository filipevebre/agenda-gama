(function () {
  const button = document.getElementById("confirm-access-button");
  const feedback = document.getElementById("confirm-access-feedback");
  const title = document.getElementById("confirm-access-title");
  const description = document.getElementById("confirm-access-description");
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const query = new URLSearchParams(window.location.search);
  const tokenHash = hash.get("token_hash") || query.get("token_hash") || "";
  const type = hash.get("type") || query.get("type") || "invite";
  const allowedTypes = new Set(["invite", "recovery"]);

  if (type === "recovery") {
    title.textContent = "Confirmar recuperação";
    description.textContent = "Toque no botão abaixo para validar o pedido e definir uma nova senha.";
    button.textContent = "Confirmar e redefinir senha";
  }

  if (!tokenHash || !allowedTypes.has(type)) {
    feedback.textContent = "Este link está incompleto. Peça à escola para reenviar o e-mail de acesso.";
    feedback.className = "feedback error";
    button.hidden = true;
    return;
  }

  button.addEventListener("click", async function () {
    button.disabled = true;
    feedback.textContent = "Validando seu acesso...";
    feedback.className = "feedback";

    try {
      const auth = window.AgendaGamaSupabase;
      if (!auth?.recoverSessionFromUrl) throw new Error("Não foi possível iniciar a validação. Abra o convite novamente.");
      const session = await auth.recoverSessionFromUrl();
      if (!session?.user) throw new Error("Não foi possível confirmar este acesso.");

      const destination = new URL("./criar-senha.html", window.location.href);
      if (type === "recovery") destination.searchParams.set("password-recovery", "1");
      window.location.replace(destination.href);
    } catch (error) {
      const expired = /expired|one.time token not found|invalid token|otp_expired/i.test(error?.message || "");
      feedback.textContent = expired
        ? "Este link já foi usado ou expirou. Peça à escola para reenviar o convite e abra o novo link uma única vez."
        : error?.message || "Não foi possível confirmar o acesso. Tente novamente ou peça um novo convite à escola.";
      feedback.className = "feedback error";
      button.disabled = false;
    }
  });
})();
