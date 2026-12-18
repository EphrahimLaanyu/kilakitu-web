declare module "@paystack/inline-js" {
  export interface PaystackTransactionResponse {
    id?: number | string;
    reference: string;
    message?: string;
    status?: string;
    trans?: string;
    transaction?: string;
    trxref?: string;
  }

  export interface PaystackLoadResponse {
    id?: number | string;
    customer?: Record<string, unknown>;
    accessCode?: string;
  }

  export interface PaystackErrorResponse {
    message?: string;
    type?: string;
  }

  export interface PaystackResumeCallbacks {
    onLoad?: (response: PaystackLoadResponse) => void;
    onSuccess?: (transaction: PaystackTransactionResponse) => void;
    onCancel?: () => void;
    onError?: (error: PaystackErrorResponse) => void;
  }

  export interface PaystackPopupTransaction {
    id?: string;
  }

  export default class PaystackPop {
    isLoaded(): boolean;
    resumeTransaction(
      accessCode: string,
      callbacks?: PaystackResumeCallbacks
    ): PaystackPopupTransaction;
    cancelTransaction(idOrTransaction: string | PaystackPopupTransaction): void;
  }
}
