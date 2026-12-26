import {
  type IStorageService,
  type StorageServiceOptions,
  getABStorageKey,
  getFFStorageKey,
  getRCStorageKey,
} from "@tryabby/core";
import Cookie from "js-cookie";

const DEFAULT_COOKIE_AGE = 365;

class ABStorageService implements IStorageService {
  get(projectId: string, testName: string): string | null {
    try {
      const retrievedValue = Cookie.get(getABStorageKey(projectId, testName));
      return retrievedValue ?? null;
    } catch {
      return null;
    }
  }

  set(
    projectId: string,
    testName: string,
    value: string,
    options?: StorageServiceOptions
  ): void {
    try {
      Cookie.set(getABStorageKey(projectId, testName), value, {
        expires: options?.expiresInDays ?? DEFAULT_COOKIE_AGE,
      });
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }

  remove(projectId: string, testName: string): void {
    try {
      Cookie.remove(getABStorageKey(projectId, testName));
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }
}

class FFStorageService implements IStorageService {
  get(projectId: string, flagName: string): string | null {
    try {
      const retrievedValue = Cookie.get(getFFStorageKey(projectId, flagName));
      return retrievedValue ?? null;
    } catch {
      return null;
    }
  }

  set(projectId: string, flagName: string, value: string): void {
    try {
      Cookie.set(getFFStorageKey(projectId, flagName), value, {
        expires: DEFAULT_COOKIE_AGE,
      });
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }

  remove(projectId: string, flagName: string): void {
    try {
      Cookie.remove(getFFStorageKey(projectId, flagName));
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }
}

class RCStorageService implements IStorageService {
  get(projectId: string, key: string): string | null {
    try {
      const retrievedValue = Cookie.get(getRCStorageKey(projectId, key));
      return retrievedValue ?? null;
    } catch {
      return null;
    }
  }

  set(projectId: string, key: string, value: string): void {
    try {
      Cookie.set(getRCStorageKey(projectId, key), value, {
        expires: DEFAULT_COOKIE_AGE,
      });
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }

  remove(projectId: string, key: string): void {
    try {
      Cookie.remove(getRCStorageKey(projectId, key));
    } catch {
      // Ignore storage errors in restricted browser environments
    }
  }
}

export const TestStorageService = new ABStorageService();
export const FlagStorageService = new FFStorageService();
export const RemoteConfigStorageService = new RCStorageService();
