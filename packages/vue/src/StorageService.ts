import {
  type IStorageService,
  type StorageServiceOptions,
  getABStorageKey,
  getFFStorageKey,
  getRCStorageKey,
} from "@tryabby/core";
import Cookies from "js-cookie";

const DEFAULT_COOKIE_AGE = 365;

const isBrowser = () => typeof window !== "undefined";

/**
 * Cookie storage for A/B test variants.
 *
 * Implements core's `IStorageService` contract
 * (`get(projectId, key)` / `set(projectId, key, value, options?)`), the same
 * shape `@tryabby/react` uses. Cookie names come from core's key helpers so
 * local overrides written by other Abby packages (devtools,
 * `setLocalOverrides`) are read here and vice versa.
 */
export class TestStorageService implements IStorageService {
  get(projectId: string, testName: string): string | null {
    if (!isBrowser()) return null;
    return Cookies.get(getABStorageKey(projectId, testName)) ?? null;
  }

  set(
    projectId: string,
    testName: string,
    value: string,
    options?: StorageServiceOptions
  ): void {
    if (!isBrowser()) return;
    Cookies.set(getABStorageKey(projectId, testName), value, {
      expires: options?.expiresInDays ?? DEFAULT_COOKIE_AGE,
    });
  }

  remove(projectId: string, testName: string): void {
    if (!isBrowser()) return;
    Cookies.remove(getABStorageKey(projectId, testName));
  }
}

/** Cookie storage for feature-flag overrides. See {@link TestStorageService}. */
export class FlagStorageService implements IStorageService {
  get(projectId: string, flagName: string): string | null {
    if (!isBrowser()) return null;
    return Cookies.get(getFFStorageKey(projectId, flagName)) ?? null;
  }

  set(
    projectId: string,
    flagName: string,
    value: string,
    options?: StorageServiceOptions
  ): void {
    if (!isBrowser()) return;
    Cookies.set(getFFStorageKey(projectId, flagName), value, {
      expires: options?.expiresInDays ?? DEFAULT_COOKIE_AGE,
    });
  }

  remove(projectId: string, flagName: string): void {
    if (!isBrowser()) return;
    Cookies.remove(getFFStorageKey(projectId, flagName));
  }
}

/** Cookie storage for remote-config overrides. See {@link TestStorageService}. */
export class RemoteConfigStorageService implements IStorageService {
  get(projectId: string, key: string): string | null {
    if (!isBrowser()) return null;
    return Cookies.get(getRCStorageKey(projectId, key)) ?? null;
  }

  set(
    projectId: string,
    key: string,
    value: string,
    options?: StorageServiceOptions
  ): void {
    if (!isBrowser()) return;
    Cookies.set(getRCStorageKey(projectId, key), value, {
      expires: options?.expiresInDays ?? DEFAULT_COOKIE_AGE,
    });
  }

  remove(projectId: string, key: string): void {
    if (!isBrowser()) return;
    Cookies.remove(getRCStorageKey(projectId, key));
  }
}
