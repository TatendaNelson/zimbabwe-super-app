export type PaymentMethodId = 'cash' | 'ecocash' | 'onemoney' | 'innbucks' | 'card' | 'zipit' | 'bank_transfer';

export interface PaymentInitInput {
  orderId: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  method: PaymentMethodId;
  customerEmail: string;
  customerPhone: string;
  description: string;
  reference: string;
}

export interface PaymentInitResult {
  providerReference?: string;
  redirectUrl?: string;
  pollUrl?: string;
  instructions?: string;
  payload: Record<string, unknown>;
}

export type ProviderStatus = 'paid' | 'pending' | 'failed' | 'cancelled';

export interface ProviderStatusResult {
  status: ProviderStatus;
  reference?: string;
  amountCents?: number;
  providerReference?: string;
  raw: Record<string, string>;
}

export interface PaymentProvider {
  readonly id: 'paynow' | 'zipit' | 'cash' | 'bank_transfer';
  readonly label: string;
  isConfigured(): boolean;
  unavailableReason(): string | null;
  initiate(input: PaymentInitInput): Promise<PaymentInitResult>;
  poll(pollUrl: string): Promise<ProviderStatusResult>;
}
