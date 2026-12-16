export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Calls the backend. `json` sets the body and its content type. */
export async function api<T = void>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(path, {
      ...rest,
      headers: json === undefined ? headers : { 'content-type': 'application/json', ...headers },
      body: json === undefined ? rest.body : JSON.stringify(json),
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check that the PC is on and you are connected.');
  }

  if (response.ok) {
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && !location.pathname.startsWith('/login')) location.assign('/login');
  throw new ApiError(response.status, body.error ?? `The server answered ${response.status}`, body);
}
