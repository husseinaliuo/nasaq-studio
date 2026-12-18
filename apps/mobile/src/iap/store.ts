/**
 * Thin adapter over expo-iap so native Apple StoreKit / Google Play Billing calls degrade
 * gracefully on preview builds, simulators, or devices without store billing, and remain
 * easy to test deterministically.
 */
import * as ExpoIap from 'expo-iap';
import { Platform } from 'react-native';

export interface StoreProduct {
  productId: string;
  displayPrice: string;
  currency?: string;
  price?: number;
}

export interface StorePurchase {
  productId: string;
  transactionId?: string;
  purchaseToken?: string;
  orderId?: string;
  /** Original raw purchase object required by expo-iap finishTransaction. */
  raw: ExpoIap.Purchase;
}

export interface StorePurchaseError {
  code?: string;
  message?: string;
  userCancelled: boolean;
}

export interface IapStore {
  connect(): Promise<boolean>;
  disconnect(): Promise<void>;
  fetchProducts(skus: string[]): Promise<StoreProduct[]>;
  getAvailablePurchases(): Promise<StorePurchase[]>;
  requestPurchase(productId: string): Promise<void>;
  finishTransaction(purchase: StorePurchase): Promise<void>;
  onPurchaseUpdated(listener: (purchase: StorePurchase) => void): () => void;
  onPurchaseError(listener: (error: StorePurchaseError) => void): () => void;
}

function toStorePurchase(raw: ExpoIap.Purchase): StorePurchase {
  const rec = raw as unknown as Record<string, unknown>;
  const transactionId =
    typeof rec.transactionId === 'string' && rec.transactionId
      ? rec.transactionId
      : typeof rec.id === 'string' && rec.id
        ? rec.id
        : undefined;
  const purchaseToken =
    typeof rec.purchaseToken === 'string' && rec.purchaseToken
      ? rec.purchaseToken
      : typeof rec.purchaseTokenAndroid === 'string' && rec.purchaseTokenAndroid
        ? rec.purchaseTokenAndroid
        : undefined;
  const orderId =
    typeof rec.orderId === 'string' && rec.orderId
      ? rec.orderId
      : typeof rec.transactionId === 'string' && rec.transactionId
        ? rec.transactionId
        : undefined;
  return {
    productId: raw.productId,
    ...(transactionId ? { transactionId } : {}),
    ...(purchaseToken ? { purchaseToken } : {}),
    ...(orderId ? { orderId } : {}),
    raw,
  };
}

function isCancelledError(err: { code?: unknown; message?: unknown }): boolean {
  const code = String(err.code ?? '').toLowerCase();
  const msg = String(err.message ?? '').toLowerCase();
  return (
    code.includes('user-cancelled') ||
    code.includes('user_cancelled') ||
    code === 'e_user_cancelled' ||
    msg.includes('cancel')
  );
}

export const expoIapStore: IapStore = {
  async connect() {
    if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
    try {
      const ok = await ExpoIap.initConnection();
      return Boolean(ok);
    } catch {
      return false;
    }
  },
  async disconnect() {
    try {
      await ExpoIap.endConnection();
    } catch {
      // Best-effort cleanup on unmount.
    }
  },
  async fetchProducts(skus) {
    if (skus.length === 0) return [];
    try {
      const items = (await ExpoIap.fetchProducts({ skus, type: 'in-app' })) ?? [];
      return items
        .map((item) => {
          const rec = item as unknown as Record<string, unknown>;
          const productId =
            typeof rec.id === 'string'
              ? rec.id
              : typeof rec.productId === 'string'
                ? rec.productId
                : '';
          const displayPrice =
            typeof rec.displayPrice === 'string'
              ? rec.displayPrice
              : typeof rec.localizedPrice === 'string'
                ? rec.localizedPrice
                : '';
          if (!productId || !displayPrice) return null;
          return {
            productId,
            displayPrice,
            ...(typeof rec.currency === 'string' ? { currency: rec.currency } : {}),
            ...(typeof rec.price === 'number' ? { price: rec.price } : {}),
          } satisfies StoreProduct;
        })
        .filter((p): p is StoreProduct => p !== null);
    } catch {
      return [];
    }
  },
  async getAvailablePurchases() {
    try {
      const list = (await ExpoIap.getAvailablePurchases()) ?? [];
      return list.map(toStorePurchase);
    } catch {
      return [];
    }
  },
  async requestPurchase(productId) {
    await ExpoIap.requestPurchase({
      request: {
        apple: { sku: productId },
        google: { skus: [productId] },
      },
      type: 'in-app',
    });
  },
  async finishTransaction(purchase) {
    await ExpoIap.finishTransaction({ purchase: purchase.raw, isConsumable: true });
  },
  onPurchaseUpdated(listener) {
    const sub = ExpoIap.purchaseUpdatedListener((raw) => listener(toStorePurchase(raw)));
    return () => sub.remove();
  },
  onPurchaseError(listener) {
    const sub = ExpoIap.purchaseErrorListener((err) =>
      listener({
        code: typeof err.code === 'string' ? err.code : undefined,
        message: typeof err.message === 'string' ? err.message : undefined,
        userCancelled: isCancelledError(err),
      }),
    );
    return () => sub.remove();
  },
};

let activeStore: IapStore = expoIapStore;

export function getIapStore(): IapStore {
  return activeStore;
}

export function setIapStoreForTesting(store: IapStore | null): void {
  activeStore = store ?? expoIapStore;
}
