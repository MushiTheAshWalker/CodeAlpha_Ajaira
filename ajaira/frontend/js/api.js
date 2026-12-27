export class ApiError extends Error { constructor(message, status, data) { super(message); this.status = status; this.data = data || {}; } }
const OFFLINE = 'You appear to be offline. Check your connection and try again.';

export async function api(path, { method = 'GET', body, signal } = {}) {
  const form = body instanceof FormData;
  let res;
  try {
    res = await fetch('/api' + path, { method, signal, credentials: 'same-origin', headers: { 'X-Ajaira': '1', ...(body && !form && { 'Content-Type': 'application/json' }) }, body: body && (form ? body : JSON.stringify(body)) });
  } catch (e) { if (e.name === 'AbortError') throw e; throw new ApiError(OFFLINE, 0); }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/login')) window.dispatchEvent(new CustomEvent('session-expired'));
    throw new ApiError(data?.error || 'Something went wrong. Please try again.', res.status, data);
  }
  return data;
}
// XMLHttpRequest, because fetch cannot report upload progress or be cancelled mid-upload as simply.
export function upload(path, form, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    xhr.open('POST', '/api' + path);
    xhr.setRequestHeader('X-Ajaira', '1');
    xhr.upload.onprogress = e => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      let data; try { data = JSON.parse(xhr.responseText); } catch { data = null; }
      xhr.status < 300 ? resolve(data) : reject(new ApiError(data?.error || 'Upload failed. Please try again.', xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError(OFFLINE, 0));
    xhr.onabort = () => reject(new ApiError('Upload cancelled.', -1));
    xhr.send(form);
  });
  return { promise, cancel: () => xhr.abort() };
}
export const post = (p, body) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const patch = (p, body) => api(p, { method: 'PATCH', body });
export const del = (p, body) => api(p, { method: 'DELETE', body });
