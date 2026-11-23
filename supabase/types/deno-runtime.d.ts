declare namespace Deno {
  export interface ServeHandlerInfo {
    remoteAddr?: {
      transport?: string;
      hostname?: string;
      port?: number;
    };
  }

  export type ServeHandler = (
    request: Request,
    info?: ServeHandlerInfo
  ) => Response | Promise<Response>;

  export function serve(handler: ServeHandler): unknown;
  export function serve(
    options: { port?: number; hostname?: string; signal?: AbortSignal },
    handler: ServeHandler
  ): unknown;

  export const env: {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
    toObject(): Record<string, string>;
  };
}
