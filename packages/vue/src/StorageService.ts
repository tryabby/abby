import Cookies from "js-cookie";

export interface StorageService {
  get(projectId: string, key: string): string | undefined;
  set(projectId: string, key: string, value: string): void;
  remove(projectId: string, key: string): void;
}

const isBrowser = () => typeof window !== "undefined";

const cookieKey = (projectId: string, key: string) => `abby_${projectId}_${key}`;

export class TestStorageService implements StorageService {
  get(projectId: string, key: string): string | undefined {
    if (!isBrowser()) return undefined;
    return Cookies.get(cookieKey(projectId, key));
  }

  set(projectId: string, key: string, value: string): void {
    if (!isBrowser()) return;
    Cookies.set(cookieKey(projectId, key), value, { expires: 365 });
  }

  remove(projectId: string, key: string): void {
    if (!isBrowser()) return;
    Cookies.remove(cookieKey(projectId, key));
  }
}

export class FlagStorageService implements StorageService {
  get(projectId: string, key: string): string | undefined {
    if (!isBrowser()) return undefined;
    return Cookies.get(cookieKey(projectId, key));
  }

  set(projectId: string, key: string, value: string): void {
    if (!isBrowser()) return;
    Cookies.set(cookieKey(projectId, key), value, { expires: 365 });
  }

  remove(projectId: string, key: string): void {
    if (!isBrowser()) return;
    Cookies.remove(cookieKey(projectId, key));
  }
}

export class RemoteConfigStorageService implements StorageService {
  get(projectId: string, key: string): string | undefined {
    if (!isBrowser()) return undefined;
    return Cookies.get(cookieKey(projectId, key));
  }

  set(projectId: string, key: string, value: string): void {
    if (!isBrowser()) return;
    Cookies.set(cookieKey(projectId, key), value, { expires: 365 });
  }

  remove(projectId: string, key: string): void {
    if (!isBrowser()) return;
    Cookies.remove(cookieKey(projectId, key));
  }
}

/**
 * Wraps a storage service so that writes are skipped when
 * `cookies.disableByDefault` is set on the Abby config.
 */
export function withDisableByDefault(
  storage: StorageService,
  disable: boolean
): StorageService {
  if (!disable) return storage;
  return {
    get: (projectId, key) => storage.get(projectId, key),
    set: () => {
      /* disabled by config */
    },
    remove: (projectId, key) => storage.remove(projectId, key),
  };
}
