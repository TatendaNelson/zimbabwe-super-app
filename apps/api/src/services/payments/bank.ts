import { serviceUnavailable } from '../../lib/errors.js';
import type { PaymentInitInput, PaymentInitResult, PaymentProvider, ProviderStatusResult } from './types.js';

/**
 * Bank transfer integration slot.
 *
 * Zimbabwean bank transfers (RTGS / ZIPIT / direct EFT) clear through the customer's
 * bank and must be reconciled against a merchant bank account. There is no safe,
 * publicly documented self-service merchant API to hard-code here. Until the
 * company's bank provides an approved reconciliation / webhook API contract, this
 * adapter reports itself as unavailable instead of pretending a transfer succeeded.
 */
export class BankTransferProvider implements PaymentProvider {
  readonly id = 'bank_transfer' as const;
  readonly label = 'Bank transfer (EFT / RTGS / ZIPIT)';

  isConfigured(): boolean {
    return false;
  }

  unavailableReason(): string | null {
    return 'Bank transfers require a bank-approved merchant reconciliation API. Contact your bank to enable this rail.';
  }

  async initiate(_input: PaymentInitInput): Promise<PaymentInitResult> {
    throw serviceUnavailable(this.unavailableReason()!, 'PROVIDER_NOT_CONFIGURED');
  }

  async poll(_pollUrl: string): Promise<ProviderStatusResult> {
    throw serviceUnavailable(this.unavailableReason()!, 'PROVIDER_NOT_CONFIGURED');
  }
}
