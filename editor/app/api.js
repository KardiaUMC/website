// Talking to the editor's Worker.

export class ApiError extends Error {
  constructor(status, data) {
    super(data.error || 'Something went wrong. Please try again.');
    this.status = status;
    this.data = data;
  }
}

// raw: body is sent as it is (text or a file), with type as its Content-Type.
export const api = async (method, path, body, { raw = false, type = 'text/plain', keepalive = false } = {}) => {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      keepalive,
      headers: body === undefined ? {} : { 'Content-Type': raw ? type : 'application/json' },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, { error: 'The editor could not reach the internet. Check the connection and try again.' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
};
