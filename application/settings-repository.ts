"use strict";

/**
 * Application-layer settings repository.
 *
 * Strangler-pattern facade over the existing validated `SettingsStore`
 * implementation in `settings-store.js`. Main-process code depends on this
 * repository while the proven atomic store and its public API remain intact.
 */

import { createSettingsStore } from "../settings-store.js";
import type { UserSettings } from "../types/shared/settings.js";

export class SettingsRepository {
    #store: ReturnType<typeof createSettingsStore>;

    constructor(userDataDir: string) {
        this.#store = createSettingsStore(userDataDir);
    }

    get filePath(): string {
        return this.#store.filePath;
    }

    get(): UserSettings {
        return this.#store.get();
    }

    load(): UserSettings {
        return this.get();
    }

    set(patch?: unknown, options?: { immediate?: boolean }): UserSettings {
        return this.#store.set(patch, options);
    }

    update(patch?: unknown, options?: { immediate?: boolean }): UserSettings {
        return this.set(patch, options);
    }

    save(patch?: unknown, options?: { immediate?: boolean }): UserSettings {
        return this.set(patch, options);
    }

    reset(): UserSettings {
        return this.#store.reset();
    }

    flush(): void {
        this.#store.flush();
    }
}

export function createSettingsRepository(userDataDir: string): SettingsRepository {
    return new SettingsRepository(userDataDir);
}
