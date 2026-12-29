import type { GrpcMethod, RequestSpec } from '../../shared/api/types';

/** Methods loaded from servers, so that the request bar knows which of them stream. */
export const grpcCatalog = new Map<string, GrpcMethod[]>();
export const catalogKey = (projectId: string, url: string) => `${projectId} ${url}`;

export function isSubscription({ protocol, body }: RequestSpec): boolean {
  if (protocol !== 'http' || body.mode !== 'graphql') return false;
  const text = body.text.replace(/#.*$/gm, '');
  const name = body.operation.replace(/\W/g, '');
  if (name) return new RegExp(`\\bsubscription\\s+${name}\\b`).test(text);
  return /^\s*subscription\b/.test(text);
}

export function operationNames(query: string): string[] {
  const text = query.replace(/#.*$/gm, '');
  return Array.from(
    text.matchAll(/\b(?:query|mutation|subscription)\s+([A-Za-z_]\w*)/g),
    (m) => m[1],
  );
}

/** A server stream takes the one message that is sent on connecting. */
export function takesOneMessage(spec: RequestSpec, projectId: string): boolean {
  if (spec.protocol !== 'grpc') return false;
  const methods = grpcCatalog.get(catalogKey(projectId, spec.url));
  return methods?.find((item) => item.name === spec.grpc.method)?.client_streaming === false;
}

/** The header that a browser's EventSource sends: the answer is a stream of events. */
export function wantsEvents({ protocol, headers }: RequestSpec): boolean {
  return (
    protocol === 'http' &&
    headers.some(
      (row) =>
        row.enabled &&
        row.key.trim().toLowerCase() === 'accept' &&
        row.value.toLowerCase().includes('text/event-stream'),
    )
  );
}

/** Whether the request needs an open connection instead of one answer. */
export function isStreaming(spec: RequestSpec, projectId: string): boolean {
  if (spec.protocol === 'websocket') return true;
  if (spec.protocol === 'grpc') {
    const methods = grpcCatalog.get(catalogKey(projectId, spec.url));
    const method = methods?.find((item) => item.name === spec.grpc.method);
    return !!method && (method.client_streaming || method.server_streaming);
  }
  return wantsEvents(spec) || isSubscription(spec);
}
