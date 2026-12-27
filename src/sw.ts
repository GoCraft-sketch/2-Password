/* ============================================================
   Service Worker for the 2 Password web app
   Caches the app files so it works offline.
   ============================================================ */
interface SwEvent {
    waitUntil(promise: Promise<unknown>): void;
}

interface FetchEventLike extends SwEvent {
    request: Request;
    respondWith(response: Promise<Response> | Response): void;
}

interface SwGlobal {
    addEventListener(type: "install" | "activate", listener: (event: SwEvent) => void): void;
    addEventListener(type: "fetch", listener: (event: FetchEventLike) => void): void;
    skipWaiting(): Promise<void>;
    clients: { claim(): Promise<void> };
    location: Location;
}

(function () {
    "use strict";

    const sw = self as unknown as SwGlobal;
    const CACHE_NAME = "twopassword-web-v5";
    const APP_SHELL = [
        "./",
        "./index.html",
        "./styles.css",
        "./core/constants.js",
        "./core/secure-random.js",
        "./core/charset-policy.js",
        "./core/entropy-calculator.js",
        "./core/password-generator.js",
        "./core/passphrase-generator.js",
        "./core/strength-estimator.js",
        "./core.js",
        "./clipboard-policy.js",
        "./i18n.js",
        "./wordlist.js",
        "./renderer.js",
        "./web.js",
        "./manifest.webmanifest",
        "./icon-192.png",
        "./icon-512.png",
        "./apple-touch-icon.png",
        "./flags/eg.svg",
        "./flags/us.svg",
        "./flags/cn.svg",
        "./flags/de.svg",
        "./flags/tr.svg",
        "./flags/fr.svg",
        "./flags/tn.svg",
        "./flags/es.svg",
        "./flags/in.svg",
        "./flags/eo.svg"
    ];

    sw.addEventListener("install", function (event) {
        event.waitUntil(
            caches
                .open(CACHE_NAME)
                .then(function (cache) {
                    return cache.addAll(APP_SHELL);
                })
                .then(function () {
                    return sw.skipWaiting();
                })
        );
    });

    sw.addEventListener("activate", function (event) {
        event.waitUntil(
            caches
                .keys()
                .then(function (keys) {
                    return Promise.all(
                        keys.map(function (key) {
                            return key === CACHE_NAME ? null : caches.delete(key);
                        })
                    );
                })
                .then(function () {
                    return sw.clients.claim();
                })
        );
    });

    sw.addEventListener("fetch", function (event) {
        if (event.request.method !== "GET") return;

        const requestUrl = new URL(event.request.url);
        if (requestUrl.origin !== sw.location.origin) return;

        event.respondWith(
            caches.match(event.request).then(function (cached) {
                if (cached) return cached;

                return fetch(event.request)
                    .then(function (response) {
                        if (response && response.ok) {
                            const copy = response.clone();
                            caches.open(CACHE_NAME).then(function (cache) {
                                cache.put(event.request, copy);
                            });
                        }
                        return response;
                    })
                    .catch(function () {
                        return caches.match("./index.html") as Promise<Response>;
                    });
            })
        );
    });
})();
