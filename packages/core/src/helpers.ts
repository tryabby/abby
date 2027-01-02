// taken from https://stackoverflow.com/questions/3393854/get-and-set-a-single-cookie-with-node-js-http-server
export function parseCookies(cookieHeader: string) {
  const cookieRegexp = /([^;=\s]*)=([^;]*)/g;
  const cookies: Record<string, string> = {};
  // biome-ignore lint/suspicious/noAssignInExpressions:>
  // biome-ignore lint/suspicious/noImplicitAnyLet:>
  for (let m; (m = cookieRegexp.exec(cookieHeader)); ) {
    const [, cookieName, cookieValue] = m;
    // A malformed %-escape in any cookie must not throw and abort the
    // caller (e.g. setLocalOverrides during init); keep the raw value.
    const safeDecode = (value: string) => {
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    };
    cookies[safeDecode(cookieName)] = safeDecode(cookieValue);
  }

  return cookies;
}
