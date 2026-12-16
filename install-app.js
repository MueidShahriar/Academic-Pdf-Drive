(() => {
  const button = document.querySelector("#installApp");
  const help = document.querySelector("#installHelp");
  const standalone = window.matchMedia("(display-mode: standalone)");
  let installPrompt;

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
  });

  window.addEventListener("appinstalled", () => {
    installPrompt = undefined;
    button.hidden = true;
  });

  button.hidden = standalone.matches || navigator.standalone === true;
  button.addEventListener("click", async () => {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = undefined;
      try {
        await prompt.prompt();
        return;
      } catch {
        // If the browser cannot show its prompt, the manual steps still work.
      }
    }
    if (!help.open) help.showModal();
  });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch((error) => {
        console.warn("Offline page setup failed:", error.name);
      });
    }, { once: true });
  }
})();
