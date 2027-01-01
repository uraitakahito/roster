// CDP（Chrome DevTools Protocol）の browser の道に WebSocket で繋ぐ小さい client（roster chrome shot。local-102）。
// 依存を足さず、Node の global の WebSocket を使う。HTTP の /json/* は使わない（PUT /json/new が guard に当たった台帳 #3231）。
/** 1 つの要求の答えを待つ長さ（ms）。 */
export const CDP_TIMEOUT_MS = 30_000;

/** CDP の口。sessionId は Target.attachToTarget（flatten）で得た page の session。 */
export interface Cdp {
  /** 要求を送り、答えの result を返す（誤り・切れ・CDP_TIMEOUT_MS の越えは誤りで落ちる）。 */
  send(method: string, params?: Record<string, unknown>, sessionId?: string): Promise<Record<string, unknown>>
  /** 繋ぎを閉じる。 */
  close(): void
}

/** 答えの形（id の在る物だけを読む）。 */
interface Reply { id?: number, result?: Record<string, unknown>, error?: { message?: string } }

/** browser の道に繋ぐ。繋げなければ誤りで落ちる。切れたら、待っている要求を全て誤りで終える。 */
export function openCdp(url: string): Promise<Cdp> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let next = 1;
    let opened = false;
    const waiting = new Map<number, { ok: (r: Record<string, unknown>) => void, no: (e: Error) => void, timer: NodeJS.Timeout }>();
    const failAll = (why: string): void => {
      for (const w of waiting.values()) {
        clearTimeout(w.timer);
        w.no(new Error(why));
      }
      waiting.clear();
    };
    ws.addEventListener('open', () => {
      opened = true;
      resolve({
        send(method, params = {}, sessionId) {
          const id = next;
          next += 1;
          return new Promise((ok, no) => {
            const timer = setTimeout(() => {
              waiting.delete(id);
              no(new Error(`CDP の ${method} が ${CDP_TIMEOUT_MS / 1000} 秒応えない`));
            }, CDP_TIMEOUT_MS);
            waiting.set(id, { ok, no, timer });
            ws.send(JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) }));
          });
        },
        close: () => ws.close(),
      });
    });
    ws.addEventListener('message', (event) => {
      let reply: Reply;
      try {
        reply = JSON.parse(String(event.data)) as Reply;
      }
      catch {
        return;
      }
      if (typeof reply.id !== 'number') return;
      const w = waiting.get(reply.id);
      if (w === undefined) return;
      waiting.delete(reply.id);
      clearTimeout(w.timer);
      if (reply.error !== undefined) w.no(new Error(`CDP: ${reply.error.message ?? '誤り'}`));
      else w.ok(reply.result ?? {});
    });
    ws.addEventListener('error', () => {
      if (!opened) reject(new Error(`CDP（${url}）に繋げない`));
      failAll('CDP が切れた');
    });
    ws.addEventListener('close', () => failAll('CDP が切れた'));
  });
}
