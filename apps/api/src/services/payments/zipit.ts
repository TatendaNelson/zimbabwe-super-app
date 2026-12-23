import { serviceUnavailable } from '../../lib/errors.js';
import type { PaymentInitInput, PaymentInitResult, PaymentProvider, ProviderStatusResult } from './types.js';

/**
 * ZIPIT integration slot.
 *
 * ZIPIT is operated through participating banks / financial institutions. There is no
 * publicly documented self-service merchant API that can be safely hard-coded here.
 * This adapter exists so that a bank-approved ZIPIT API contract can be dropped in
 * without changing orders, payments, ledger or UI code. Until credentials and the
 * bank's integration specification are supplied it reports itself as unavailable.
 */
export class ZipitProvider implements PaymentProvider {
  readonly id = 'zipit' as const;
  readonly label = 'ZIPIT bank transfer';

  isConfigured(): boolean {
    return false;
  }

  unavailableReason(): string | null {
    return 'ZIPIT requires a participating-bank merchant integration and API specification. Contact your bank to enable this adapter.';
  }

  async initiate(_input: PaymentInitInput): Promise<PaymentInitResult> {
    throw serviceUnavailable(this.unavailableReason()!, 'PROVIDER_NOT_CONFIGURED');
  }

  async poll(_pollUrl: string): Promise<ProviderStatusResult> {
    throw serviceUnavailable(this.unavailableReason()!, 'PROVIDER_NOT_CONFIGURED');
  }
}
