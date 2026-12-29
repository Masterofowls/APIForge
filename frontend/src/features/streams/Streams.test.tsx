import { describe, expect, it } from 'vitest';
import { emptySpec } from '../requests/spec';
import { isStreaming, isSubscription, operationNames, wantsEvents } from './protocol';

const graphql = (text: string, operation = '') => {
  const spec = emptySpec();
  return { ...spec, body: { ...spec.body, mode: 'graphql' as const, text, operation } };
};

describe('protocol', () => {
  it('opens a connection when the request asks for events', () => {
    const row = { key: 'accept', value: 'text/event-stream', enabled: true };
    const spec = { ...emptySpec(), headers: [row] };
    expect(isStreaming(spec, 'p')).toBe(true);
    expect(wantsEvents({ ...spec, headers: [{ ...row, enabled: false }] })).toBe(false);
  });

  it('opens a connection for subscriptions and WebSockets only', () => {
    expect(isSubscription(graphql('# note\nsubscription { tick }'))).toBe(true);
    expect(isSubscription(graphql('query { a }'))).toBe(false);
    const two = 'query A { a } subscription B { b }';
    expect(isSubscription(graphql(two, 'B'))).toBe(true);
    expect(isSubscription(graphql(two, 'A'))).toBe(false);
    expect(operationNames(two)).toEqual(['A', 'B']);
    expect(isStreaming({ ...emptySpec(), protocol: 'websocket' }, 'p')).toBe(true);
    expect(isStreaming({ ...emptySpec(), protocol: 'grpc' }, 'p')).toBe(false);
  });
});
