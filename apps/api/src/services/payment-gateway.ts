export interface PaymentChargeResult {
  paymentRef: string;
  status: 'SIMULATED_PAID';
  amount: number;
}

export interface PaymentRefundResult {
  refundRef: string;
  status: 'SIMULATED_REFUNDED';
  amount: number;
}

export interface PaymentGateway {
  charge(params: { userId: string; amount: number; idempotencyKey: string }): Promise<PaymentChargeResult>;
  refund(params: { paymentRef: string; amount: number }): Promise<PaymentRefundResult>;
}

export class SimulatedPaymentGateway implements PaymentGateway {
  async charge(params: { userId: string; amount: number; idempotencyKey: string }): Promise<PaymentChargeResult> {
    return {
      paymentRef: `SIM-${params.idempotencyKey.slice(0, 12)}-${Date.now()}`,
      status: 'SIMULATED_PAID',
      amount: params.amount,
    };
  }

  async refund(params: { paymentRef: string; amount: number }): Promise<PaymentRefundResult> {
    return {
      refundRef: `SIM-REF-${params.paymentRef.slice(-8)}`,
      status: 'SIMULATED_REFUNDED',
      amount: params.amount,
    };
  }
}
