import { API } from './config.js';

export class ApiError extends Error {
  constructor(code, params) {
    super(code);
    Object.assign(this, { code, params });
  }
}

// "Remember me" keeps the sign-in on the device. Without it, it lasts until the app is closed.
export const session = {
  get token() {
    return localStorage.token || sessionStorage.token || null;
  },
  get remembered() {
    return !!localStorage.token;
  },
  save(token, remember) {
    this.clear();
    (remember ? localStorage : sessionStorage).token = token;
  },
  clear() {
    delete localStorage.token;
    delete sessionStorage.token;
  },
};

export const api = async (method, path, body) => {
  let res, data;
  try {
    res = await fetch(API + path, {
      method,
      headers: session.token ? { authorization: `Bearer ${session.token}` } : {},
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    data = await res.json();
  } catch {
    throw new ApiError('offline');
  }
  if (!res.ok) throw new ApiError(data.error, data.params);
  return data;
};
