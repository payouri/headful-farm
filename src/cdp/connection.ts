/**
 * Client CDP minimal, sans dépendance (WebSocket natif de Node >= 22).
 * Volontairement bas niveau : on n'active que les domaines nécessaires.
 * En particulier, jamais `Runtime.enable` : c'est le marqueur CDP le plus détecté.
 */

type Handler = (params: any, sessionId?: string) => void;

interface Pending {
  resolve: (v: any) => void;
  reject: (e: Error) => void;
  method: string;
  timer: NodeJS.Timeout;
}

export class CDPError extends Error {
  constructor(
    public method: string,
    public code: number,
    message: string,
  ) {
    super(`${method}: ${message} (${code})`);
  }
}

export class Connection {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private handlers = new Map<string, Set<Handler>>();
  private closed = false;

  private constructor(private ws: WebSocket) {
    ws.addEventListener("message", (ev) => this.onMessage(String(ev.data)));
    ws.addEventListener("close", () => {
      this.closed = true;
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error(`connexion CDP fermée pendant ${p.method}`));
      }
      this.pending.clear();
      this.emit("__close__", {});
    });
  }

  static connect(wsUrl: string, timeoutMs = 10_000): Promise<Connection> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`timeout de connexion à ${wsUrl}`));
      }, timeoutMs);
      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(new Connection(ws));
      });
      ws.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error(`impossible de se connecter à ${wsUrl}`));
      });
    });
  }

  send<T = any>(method: string, params: object = {}, sessionId?: string, timeoutMs = 30_000): Promise<T> {
    if (this.closed) return Promise.reject(new Error("connexion CDP fermée"));
    const id = this.nextId++;
    const msg: Record<string, unknown> = { id, method, params };
    if (sessionId) msg.sessionId = sessionId;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`timeout CDP sur ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, method, timer });
      this.ws.send(JSON.stringify(msg));
    });
  }

  /** Écoute un événement. `sessionId` limite aux événements d'une page. Renvoie la fonction de désabonnement. */
  on(event: string, handler: Handler, sessionId?: string): () => void {
    const key = sessionId ? `${sessionId}:${event}` : event;
    let set = this.handlers.get(key);
    if (!set) this.handlers.set(key, (set = new Set()));
    set.add(handler);
    return () => set!.delete(handler);
  }

  /** Attend un événement (avec filtre optionnel). */
  waitFor(event: string, sessionId?: string, timeoutMs = 30_000, filter?: (p: any) => boolean): Promise<any> {
    return new Promise((resolve, reject) => {
      const off = this.on(
        event,
        (p) => {
          if (filter && !filter(p)) return;
          clearTimeout(timer);
          off();
          resolve(p);
        },
        sessionId,
      );
      const timer = setTimeout(() => {
        off();
        reject(new Error(`timeout en attendant ${event}`));
      }, timeoutMs);
    });
  }

  close() {
    this.ws.close();
  }

  private emit(key: string, params: any, sessionId?: string) {
    for (const h of this.handlers.get(key) ?? []) h(params, sessionId);
  }

  private onMessage(raw: string) {
    const msg = JSON.parse(raw);
    if (typeof msg.id === "number") {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new CDPError(p.method, msg.error.code, msg.error.message));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) {
      if (msg.sessionId) this.emit(`${msg.sessionId}:${msg.method}`, msg.params, msg.sessionId);
      this.emit(msg.method, msg.params, msg.sessionId);
    }
  }
}

/** Récupère l'URL WebSocket du navigateur à partir de http://127.0.0.1:PORT. */
export async function browserWsUrl(endpoint: string): Promise<string> {
  if (endpoint.startsWith("ws://") || endpoint.startsWith("wss://")) return endpoint;
  const res = await fetch(new URL("/json/version", endpoint));
  if (!res.ok) throw new Error(`${endpoint}/json/version a répondu ${res.status}`);
  const json = (await res.json()) as { webSocketDebuggerUrl: string };
  return json.webSocketDebuggerUrl;
}
