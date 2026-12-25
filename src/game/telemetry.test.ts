import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  detectDevice,
  detectPlatform,
  installErrorTelemetry,
  trackEvent,
} from './telemetry';

describe('telemetry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('skips sending in Node/localhost when no custom endpoint is passed', () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', mockFetch);

    trackEvent('session_start');
    expect(mockFetch).not.toHaveBeenCalled();

    vi.stubGlobal('window', { location: { hostname: 'localhost' } });
    trackEvent('session_start');
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('posts expected Supabase payload when custom endpoint is provided', () => {
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('navigator', { maxTouchPoints: 5 });
    vi.stubGlobal('window', { location: { hostname: 'html-classic.itch.zone' } });
    vi.stubGlobal('document', { referrer: 'https://itch.io/embed/12345' });

    trackEvent('first_action', { mode: 'daily' }, {
      url: 'https://custom.supabase.co',
      key: 'test-key',
      fetchFn: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('https://custom.supabase.co/rest/v1/game_events');
    expect(init.method).toBe('POST');
    expect(init.headers.apikey).toBe('test-key');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    expect(init.keepalive).toBe(true);

    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      game_id: 'operacao-rasante',
      version: '1.1',
      platform: 'itch',
      device: 'mobile',
      event_name: 'first_action',
      meta: { mode: 'daily' },
    });
    expect(typeof body.session_id).toBe('string');
    expect(body.session_id.length).toBeGreaterThan(0);
  });

  it('detects device using navigator.maxTouchPoints and platform using host/referrer', () => {
    vi.stubGlobal('navigator', { maxTouchPoints: 0 });
    expect(detectDevice()).toBe('desktop');

    vi.stubGlobal('navigator', { maxTouchPoints: 2 });
    expect(detectDevice()).toBe('mobile');

    vi.stubGlobal('window', { location: { hostname: 'example.com' } });
    vi.stubGlobal('document', { referrer: '' });
    expect(detectPlatform()).toBe('web');

    vi.stubGlobal('window', { location: { hostname: 'v6p9d9t4.ssl.hwcdn.net' } });
    expect(detectPlatform()).toBe('itch');
  });

  it('never throws when fetch rejects or throws synchronously', () => {
    const throwingFetch = vi.fn(() => {
      throw new Error('network boom');
    });
    expect(() =>
      trackEvent('run_end', { score: 10 }, { url: 'https://custom.supabase.co', fetchFn: throwingFetch }),
    ).not.toThrow();

    const rejectingFetch = vi.fn().mockRejectedValue(new Error('async boom'));
    expect(() =>
      trackEvent('run_end', { score: 20 }, { url: 'https://custom.supabase.co', fetchFn: rejectingFetch }),
    ).not.toThrow();
  });

  it('deduplicates window error and unhandledrejection events', () => {
    const listeners = new Map<string, Array<(ev: unknown) => void>>();
    const mockWindow = {
      location: { hostname: 'game.example.com' },
      addEventListener: vi.fn((type: string, cb: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      }),
      removeEventListener: vi.fn((type: string, cb: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(type, list.filter((fn) => fn !== cb));
      }),
    };
    const mockFetch = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('window', mockWindow);

    const uninstall = installErrorTelemetry({
      url: 'https://custom.supabase.co',
      key: 'err-key',
      fetchFn: mockFetch,
    });

    const errEvent = { message: 'boom-unique-1', filename: 'main.js', lineno: 10, colno: 2 };
    for (const cb of listeners.get('error') ?? []) cb(errEvent);
    for (const cb of listeners.get('error') ?? []) cb(errEvent);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(mockFetch.mock.calls[0][1].body).event_name).toBe('client_error');

    const rejEvent = { reason: new Error('rej-unique-1') };
    for (const cb of listeners.get('unhandledrejection') ?? []) cb(rejEvent);
    for (const cb of listeners.get('unhandledrejection') ?? []) cb(rejEvent);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(JSON.parse(mockFetch.mock.calls[1][1].body).meta).toMatchObject({
      message: 'rej-unique-1',
      kind: 'unhandledrejection',
    });

    uninstall();
    expect(mockWindow.removeEventListener).toHaveBeenCalledTimes(2);
  });
});
