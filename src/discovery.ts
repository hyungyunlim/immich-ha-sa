/**
 * Supervisor discovery: as a Home Assistant add-on, the controller offers itself to Home
 * Assistant, so the integration is set up without a pairing code. Supervisor hands an offer
 * to the integration whose domain is the offer's service name.
 */

export const DISCOVERY_SERVICE = 'immich_frame_controller';
/** The integration's domain before 0.1.125. The ImmichFrame integration uses it too. */
export const LEGACY_DISCOVERY_SERVICE = 'immich_frame';

export interface ControllerOffer {
  url: string;
  api_token: string;
}

export async function offerController(options: {
  supervisorToken: string;
  offer: ControllerOffer;
  /** An earlier version left an offer under the old service name; take it back. */
  withdrawLegacy: boolean;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const { supervisorToken, offer, withdrawLegacy, fetchImpl = fetch } = options;
  const supervisor = async (method: string, path: string, body?: unknown): Promise<{ uuid?: string }> => {
    const response = await fetchImpl(`http://supervisor${path}`, {
      method,
      headers: { authorization: `Bearer ${supervisorToken}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${method} ${path}: HTTP ${response.status}: ${await response.text()}`);
    const result = (await response.json().catch(() => ({}))) as { data?: { uuid?: string } };
    return result.data ?? {};
  };

  await supervisor('POST', '/discovery', { service: DISCOVERY_SERVICE, config: offer });
  if (withdrawLegacy) {
    // Supervisor tells an offer's ID only to the add-on that posts it, and Home Assistant keeps
    // getting an offer until it is deleted: post the old one once more to learn its ID.
    const { uuid } = await supervisor('POST', '/discovery', { service: LEGACY_DISCOVERY_SERVICE, config: offer });
    if (uuid) await supervisor('DELETE', `/discovery/${uuid}`);
  }
}
