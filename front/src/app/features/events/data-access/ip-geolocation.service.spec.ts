import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { IpGeolocationService } from './ip-geolocation.service';

describe('IpGeolocationService', () => {
  afterEach(() => vi.restoreAllMocks());

  it('looks up approximate coordinates once and caches them in memory', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          success: true,
          city: 'Móstoles',
          region: 'Comunidad de Madrid',
          country: 'España',
          latitude: 40.3223,
          longitude: -3.8649,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const service = TestBed.inject(IpGeolocationService);

    await Promise.all([service.load(), service.load()]);
    await service.load();

    expect(fetchSpy).toHaveBeenCalledOnce();
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('https://ipwho.is/');
    expect(service.location()).toEqual({
      city: 'Móstoles',
      region: 'Comunidad de Madrid',
      country: 'España',
      latitude: 40.3223,
      longitude: -3.8649,
    });
    expect(service.loading()).toBe(false);
  });
});
