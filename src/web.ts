/* ============================================================
   Web app (PWA): install the app + work offline
   ============================================================ */
interface BeforeInstallPromptEvent extends Event {
    prompt(): Promise<void> | void;
    userChoice?: Promise<unknown>;
}

(function () {
    "use strict";

    const installBtn = document.getElementById("installBtn") as HTMLButtonElement | null;
    let deferredPrompt: BeforeInstallPromptEvent | null = null;

    window.addEventListener("beforeinstallprompt", function (event) {
        event.preventDefault();
        deferredPrompt = event as BeforeInstallPromptEvent;
        if (installBtn) {
            installBtn.hidden = false;
        }
    });

    if (installBtn) {
        installBtn.addEventListener("click", function () {
            if (!deferredPrompt) return;

            const promptEvent = deferredPrompt;
            deferredPrompt = null;
            installBtn.hidden = true;

            promptEvent.prompt();
            if (promptEvent.userChoice && typeof promptEvent.userChoice.then === "function") {
                promptEvent.userChoice.catch(function () {});
            }
        });
    }

    window.addEventListener("appinstalled", function () {
        deferredPrompt = null;
        if (installBtn) {
            installBtn.hidden = true;
        }
    });

    // The service worker only runs on HTTPS or localhost (or 127.0.0.1).
    // When the file is opened directly through file://, the app still works normally without caching.
    if ("serviceWorker" in navigator) {
        const host = location.hostname;
        const canRegister = location.protocol === "https:" || host === "localhost" || host === "127.0.0.1";

        if (canRegister) {
            window.addEventListener("load", function () {
                navigator.serviceWorker.register("./sw.js").catch(function () {
                    // Do not show an error to the user; the app works even without a service worker.
                });
            });
        }
    }
})();
