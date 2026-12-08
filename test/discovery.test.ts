import { describe, expect, it } from 'vitest';
import { offerController } from '../src/discovery.js';

const offer = { url: 'http://addon:8080', api_token: 'ifha_token' };

function supervisor(status = 200): { calls: string[]; fetchImpl: typeof fetch } {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const service = init?.body ? ` ${JSON.parse(String(init.body)).service}` : '';
    calls.push(`${init?.method} ${String(url).replace('http://supervisor', '')}${service}`);
    return new Response(JSON.stringify({ result: 'ok', data: { uuid: 'abc' } }), { status });
  }) as typeof fetch;
  return { calls, fetchImpl };
}

describe('Supervisor discovery', () => {
  it('offers the controller to the renamed integration', async () => {
    const { calls, fetchImpl } = supervisor();
    await offerController({ supervisorToken: 't', offer, withdrawLegacy: false, fetchImpl });
    expect(calls).toEqual(['POST /discovery immich_frame_controller']);
  });

  it('takes back the offer an older version made under the old domain', async () => {
    const { calls, fetchImpl } = supervisor();
    await offerController({ supervisorToken: 't', offer, withdrawLegacy: true, fetchImpl });
    expect(calls).toEqual([
      'POST /discovery immich_frame_controller',
      'POST /discovery immich_frame',
      'DELETE /discovery/abc',
    ]);
  });

  it('fails when Supervisor refuses', async () => {
    const { fetchImpl } = supervisor(403);
    await expect(offerController({ supervisorToken: 't', offer, withdrawLegacy: false, fetchImpl })).rejects.toThrow('HTTP 403');
  });
});
