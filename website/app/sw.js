/* ============================================================
   Service Worker for the 2 Password web app
   Caches the app files so it works offline.
   ============================================================ */
"use strict";

var CACHE_NAME = "twopassword-web-v5";
var APP_SHELL = [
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

self.addEventListener("install", function (event) {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(function (cache) { return cache.addAll(APP_SHELL); })
            .then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener("activate", function (event) {
    event.waitUntil(
        caches.keys()
            .then(function (keys) {
                return Promise.all(keys.map(function (key) {
                    return key === CACHE_NAME ? null : caches.delete(key);
                }));
            })
            .then(function () { return self.clients.claim(); })
    );
});

self.addEventListener("fetch", function (event) {
    if (event.request.method !== "GET") return;

    var requestUrl = new URL(event.request.url);
    if (requestUrl.origin !== self.location.origin) return;

    event.respondWith(
        caches.match(event.request).then(function (cached) {
            if (cached) return cached;

            return fetch(event.request).then(function (response) {
                if (response && response.ok) {
                    var copy = response.clone();
                    caches.open(CACHE_NAME).then(function (cache) {
                        cache.put(event.request, copy);
                    });
                }
                return response;
            }).catch(function () {
                return caches.match("./index.html");
            });
        })
    );
});
