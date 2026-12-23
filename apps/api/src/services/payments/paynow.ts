import { createHash } from 'node:crypto';
import type { AppConfig } from '../../config.js';
import { badRequest, serviceUnavailable } from '../../lib/errors.js';
import type { PaymentInitInput, PaymentInitResult, PaymentProvider, ProviderStatus, ProviderStatusResult } from './types.js';

/**
 * Paynow Zimbabwe hosted checkout adapter.
 * Protocol follows the publicly documented Paynow HTTP interface / official Node SDK:
 *  - POST application/x-www-form-urlencoded to initiatetransaction
 *  - SHA-512 hash over concatenated field values (in insertion order, excluding `hash`) + lowercased integration key, uppercased
 *  - Status updates / poll responses are URL-encoded payloads verified with the same hash scheme.
 * No transaction is ever marked paid from a redirect alone; only a hash-verified webhook or poll does that.
 */

export type PaynowFields = Array<[string, string]>;

export function generatePaynowHash(fields: PaynowFields, integrationKey: string): string {
  let payload = '';
  for (const [key, value] of fields) {
    if (key.toLowerCase() === 'hash') continue;
    payload += value;
  }
  payload += integrationKey.toLowerCase();
  return createHash('sha512').update(payload).digest('hex').toUpperCase();
}

export function parsePaynowPayload(raw: string): PaynowFields {
  const trimmed = raw.startsWith('?') ? raw.slice(1) : raw;
  const params = new URLSearchParams(trimmed);
  const fields: PaynowFields = [];
  for (const [key, value] of params.entries()) fields.push([key, value]);
  return fields;
}

export function fieldsToObject(fields: PaynowFields): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of fields) out[k] = v;
  return out;
}

export function verifyPaynowHash(fields: PaynowFields, integrationKey: string): boolean {
  const hashEntry = fields.find(([k]) => k.toLowerCase() === 'hash');
  if (!hashEntry) return false;
  const expected = generatePaynowHash(fields, integrationKey);
  return expected.toUpperCase() === hashEntry[1].trim().toUpperCase();
}

function mapPaynowStatus(status: string | undefined): ProviderStatus {
  const s = (status || '').trim().toLowerCase();
  if (s === 'paid' || s === 'awaiting delivery' || s === 'delivered') return 'paid';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  if (s === 'failed' || s === 'error' || s === 'refunded') return 'failed';
  return 'pending';
}

export function parseAmountToCents(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(n)) return undefined;
  return Math.round(n * 100);
}

export class PaynowProvider implements PaymentProvider {
  readonly id = 'paynow' as const;
  readonly label = 'Paynow (EcoCash, OneMoney, InnBucks, Visa/Mastercard)';
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly config: AppConfig,
    fetchImpl?: typeof fetch,
  ) {
    this.fetchImpl = fetchImpl || fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.config.paynow.integrationId && this.config.paynow.integrationKey);
  }

  unavailableReason(): string | null {
    return this.isConfigured() ? null : 'Paynow merchant credentials are not configured. Set PAYNOW_INTEGRATION_ID and PAYNOW_INTEGRATION_KEY.';
  }

  async initiate(input: PaymentInitInput): Promise<PaymentInitResult> {
    if (!this.isConfigured()) throw serviceUnavailable(this.unavailableReason()!, 'PAYMENT_PROVIDER_UNAVAILABLE');
    const integrationId = this.config.paynow.integrationId!;
    const integrationKey = this.config.paynow.integrationKey!;
    const amount = (input.amountCents / 100).toFixed(2);
    const fields: PaynowFields = [
      ['resulturl', this.config.paynow.resultUrl],
      ['returnurl', this.config.paynow.returnUrl],
      ['reference', input.reference],
      ['amount', amount],
      ['id', integrationId],
      ['additionalinfo', `${input.description} (${input.orderNumber})`],
      ['authemail', input.customerEmail || ''],
      ['status', 'Message'],
    ];
    const encoded: PaynowFields = fields.map(([k, v]) => [k, encodeURI(v)]);
    const hash = generatePaynowHash(encoded, integrationKey);
    const body = [...encoded, ['hash', hash] as [string, string]].map(([k, v]) => `${k}=${v}`).join('&');

    let response: Response;
    try {
      response = await this.fetchImpl(this.config.paynow.initiateUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw serviceUnavailable(`Could not reach Paynow: ${(err as Error).message}`, 'PAYMENT_PROVIDER_UNREACHABLE');
    }
    const text = await response.text();
    if (!response.ok) throw serviceUnavailable(`Paynow returned HTTP ${response.status}`, 'PAYMENT_PROVIDER_ERROR');

    const responseFields = parsePaynowPayload(text);
    const data = fieldsToObject(responseFields);
    if ((data.status || '').toLowerCase() === 'error') {
      throw badRequest('PAYMENT_PROVIDER_REJECTED', data.error || 'Paynow rejected the transaction.');
    }
    if (!verifyPaynowHash(responseFields, integrationKey)) {
      throw serviceUnavailable('Paynow response signature could not be verified.', 'PAYMENT_PROVIDER_INVALID_RESPONSE');
    }
    if ((data.status || '').toLowerCase() !== 'ok') {
      throw serviceUnavailable(`Unexpected Paynow status: ${data.status || 'unknown'}`, 'PAYMENT_PROVIDER_ERROR');
    }

    let instructions = data.instructions || undefined;
    let redirectUrl = data.browserurl || undefined;
    if (data.authorizationcode) {
      // InnBucks authorization code flow: deep link + expiry returned by Paynow.
      const deepLink = `schinn.wbpycode://innbucks.co.zw?pymInnCode=${data.authorizationcode}`;
      instructions = `Open InnBucks or use this code: ${data.authorizationcode}. ${instructions || ''}`.trim();
      redirectUrl = redirectUrl || deepLink;
    }

    return {
      providerReference: data.paynowreference || undefined,
      redirectUrl,
      pollUrl: data.pollurl || undefined,
      instructions,
      payload: { ...data, reference: input.reference, amount },
    };
  }

  async poll(pollUrl: string): Promise<ProviderStatusResult> {
    if (!this.isConfigured()) throw serviceUnavailable(this.unavailableReason()!, 'PAYMENT_PROVIDER_UNAVAILABLE');
    if (!/^https:\/\//i.test(pollUrl) && !/^http:\/\/localhost/i.test(pollUrl)) {
      throw badRequest('INVALID_POLL_URL', 'Payment poll URL is invalid.');
    }
    let response: Response;
    try {
      response = await this.fetchImpl(pollUrl, { method: 'POST', signal: AbortSignal.timeout(15_000) });
    } catch (err) {
      throw serviceUnavailable(`Could not reach Paynow: ${(err as Error).message}`, 'PAYMENT_PROVIDER_UNREACHABLE');
    }
    const text = await response.text();
    if (!response.ok) throw serviceUnavailable(`Paynow returned HTTP ${response.status}`, 'PAYMENT_PROVIDER_ERROR');
    return this.parseStatus(text);
  }

  parseStatus(raw: string): ProviderStatusResult {
    const integrationKey = this.config.paynow.integrationKey!;
    const fields = parsePaynowPayload(raw);
    const data = fieldsToObject(fields);
    if ((data.status || '').toLowerCase() === 'error') {
      throw badRequest('PAYMENT_PROVIDER_REJECTED', data.error || 'Paynow returned an error.');
    }
    if (!verifyPaynowHash(fields, integrationKey)) {
      throw badRequest('PAYMENT_INVALID_SIGNATURE', 'Payment status signature is invalid.');
    }
    return {
      status: mapPaynowStatus(data.status),
      reference: data.reference,
      amountCents: parseAmountToCents(data.amount),
      providerReference: data.paynowreference,
      raw: data,
    };
  }
}
