"use strict";

/**
 * Application-layer settings repository.
 *
 * Strangler-pattern facade over the existing validated `SettingsStore`
 * implementation in `settings-store.js`. Main-process code depends on this
 * repository while the proven atomic store and its public API remain intact.
 */

const { createSettingsStore } = require("../settings-store.js");

/**
 * @typedef {import("../types/shared/settings").UserSettings} UserSettings
 * @typedef {ReturnType<typeof createSettingsStore>} SettingsStoreInstance
 */

class SettingsRepository {
    /** @type {SettingsStoreInstance} */
    #store;

    /**
     * @param {string} userDataDir
     */
    constructor(userDataDir) {
        this.#store = createSettingsStore(userDataDir);
    }

    /** @returns {string} */
    get filePath() {
        return this.#store.filePath;
    }

    /** @returns {UserSettings} */
    get() {
        return this.#store.get();
    }

    /** @returns {UserSettings} */
    load() {
        return this.get();
    }

    /**
     * @param {unknown} [patch]
     * @param {{ immediate?: boolean }} [options]
     * @returns {UserSettings}
     */
    set(patch, options) {
        return this.#store.set(patch, options);
    }

    /**
     * @param {unknown} [patch]
     * @param {{ immediate?: boolean }} [options]
     * @returns {UserSettings}
     */
    update(patch, options) {
        return this.set(patch, options);
    }

    /**
     * @param {unknown} [patch]
     * @param {{ immediate?: boolean }} [options]
     * @returns {UserSettings}
     */
    save(patch, options) {
        return this.set(patch, options);
    }

    /** @returns {UserSettings} */
    reset() {
        return this.#store.reset();
    }

    /** @returns {void} */
    flush() {
        this.#store.flush();
    }
}

/**
 * @param {string} userDataDir
 * @returns {SettingsRepository}
 */
function createSettingsRepository(userDataDir) {
    return new SettingsRepository(userDataDir);
}

module.exports = {
    SettingsRepository,
    createSettingsRepository
};
