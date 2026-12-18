/**
 * Manages credit-pack catalog loading, native store product prices, unfinished purchase recovery,
 * and end-to-end purchase -> backend verification -> transaction finishing.
 */
import {
  isIapErrorCode,
  PRICING,
  type CreditPack,
  type IapPlatform,
  type IapVerifyRequest,
} from '@nasaq/api';
import { t, type MessageKey } from '@nasaq/i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { api, errorMessage, useSession } from '@/session';
import { getIapStore, type StoreProduct, type StorePurchase } from './store';

export interface PackView extends CreditPack {
  /** Localized store price when available (e.g. "$4.99" or "IQD 6,500"), else USD fallback. */
  displayPrice: string;
  /** True when the live store returned this SKU. */
  fromStore: boolean;
}

export interface IapNotice {
  tone: 'success' | 'danger' | 'info';
  message: string;
}

export interface IapState {
  packs: PackView[];
  /** True when native store connected AND backend verification is configured for this OS. */
  storeReady: boolean;
  /** Pack ID currently being purchased, or null. */
  buyingPackId: string | null;
  notice: IapNotice | null;
  buy: (pack: PackView) => Promise<void>;
  dismissNotice: () => void;
}

function currentPlatform(): IapPlatform {
  return Platform.OS === 'android' ? 'android' : 'ios';
}

function formatFallbackUsd(usd: number): string {
  return `$${usd.toFixed(2)}`;
}

function buildVerifyRequest(purchase: StorePurchase): IapVerifyRequest | null {
  const platform = currentPlatform();
  if (platform === 'ios') {
    if (!purchase.transactionId) return null;
    return {
      platform: 'ios',
      productId: purchase.productId,
      transactionId: purchase.transactionId,
    };
  }
  if (!purchase.purchaseToken) return null;
  return {
    platform: 'android',
    productId: purchase.productId,
    purchaseToken: purchase.purchaseToken,
    ...(purchase.orderId ? { orderId: purchase.orderId } : {}),
  };
}

export function useIap(onCredited: () => void): IapState {
  const { state: sessionState, expire } = useSession();
  const [catalogPacks, setCatalogPacks] = useState<CreditPack[]>(PRICING.packs);
  const [configured, setConfigured] = useState<{ ios: boolean; android: boolean }>({
    ios: false,
    android: false,
  });
  const [storeProducts, setStoreProducts] = useState<Record<string, StoreProduct>>({});
  const [connected, setConnected] = useState(false);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [notice, setNotice] = useState<IapNotice | null>(null);

  const onCreditedRef = useRef(onCredited);
  onCreditedRef.current = onCredited;
  const inflightTokens = useRef<Set<string>>(new Set());

  const handlePurchase = useCallback(
    async (purchase: StorePurchase, isRestore: boolean) => {
      const store = getIapStore();
      const key = purchase.transactionId ?? purchase.purchaseToken ?? purchase.productId;
      if (inflightTokens.current.has(key)) return;
      inflightTokens.current.add(key);

      try {
        const req = buildVerifyRequest(purchase);
        if (!req) {
          if (!isRestore) {
            setNotice({ tone: 'danger', message: t('credits.iap.errors.INVALID_RECEIPT') });
          }
          return;
        }
        const res = await api.iap.verify(req);
        if (!res.ok) {
          if (res.code === 'SIGNED_OUT') {
            expire();
            return;
          }
          if (!isRestore) {
            const msg = isIapErrorCode(res.code)
              ? t(`credits.iap.errors.${res.code}` as MessageKey)
              : errorMessage(res.code);
            setNotice({ tone: 'danger', message: msg });
          }
          return;
        }
        // Only finish/consume the store transaction after the backend confirms fulfillment.
        await store.finishTransaction(purchase);
        if (res.data.creditsAdded > 0) {
          setNotice({
            tone: 'success',
            message: t(isRestore ? 'credits.iap.restored' : 'credits.iap.success', {
              count: res.data.creditsAdded,
            }),
          });
        }
        onCreditedRef.current();
      } finally {
        inflightTokens.current.delete(key);
        if (!isRestore) setBuyingPackId(null);
      }
    },
    [expire],
  );

  useEffect(() => {
    if (sessionState.status !== 'signedIn') return;
    let alive = true;
    const store = getIapStore();
    let offUpdate: (() => void) | undefined;
    let offError: (() => void) | undefined;

    (async () => {
      const catRes = await api.iap.catalog();
      if (!alive) return;
      const packs: CreditPack[] = catRes.ok ? catRes.data.packs : PRICING.packs;
      setCatalogPacks(packs);
      if (catRes.ok) setConfigured(catRes.data.configured);

      const ok = await store.connect();
      if (!alive) return;
      setConnected(ok);
      if (!ok) return;

      offUpdate = store.onPurchaseUpdated((p) => {
        void handlePurchase(p, false);
      });
      offError = store.onPurchaseError((err) => {
        setBuyingPackId(null);
        if (err.userCancelled) {
          setNotice({ tone: 'info', message: t('credits.iap.cancelled') });
        } else {
          setNotice({ tone: 'danger', message: t('credits.iap.errors.VERIFICATION_UNAVAILABLE') });
        }
      });

      const products = await store.fetchProducts(packs.map((p: CreditPack) => p.productId));
      if (!alive) return;
      const bySku: Record<string, StoreProduct> = {};
      for (const p of products) bySku[p.productId] = p;
      setStoreProducts(bySku);

      // Retry any unfinished consumable purchases left from a prior interrupted session.
      const pending = await store.getAvailablePurchases();
      if (!alive) return;
      for (const p of pending) {
        await handlePurchase(p, true);
      }
    })();

    return () => {
      alive = false;
      offUpdate?.();
      offError?.();
      void store.disconnect();
    };
  }, [handlePurchase, sessionState.status]);

  const platform = currentPlatform();
  const backendReady = configured[platform];
  const storeReady = connected && backendReady && Object.keys(storeProducts).length > 0;

  const packs: PackView[] = catalogPacks.map((pack) => {
    const live = storeProducts[pack.productId];
    return {
      ...pack,
      displayPrice: live ? live.displayPrice : formatFallbackUsd(pack.usd),
      fromStore: Boolean(live),
    };
  });

  const buy = useCallback(
    async (pack: PackView) => {
      setNotice(null);
      if (!backendReady) {
        setNotice({ tone: 'info', message: t('credits.iap.errors.IAP_NOT_CONFIGURED') });
        return;
      }
      if (!connected) {
        setNotice({ tone: 'info', message: t('credits.iap.storeUnavailable') });
        return;
      }
      setBuyingPackId(pack.id);
      try {
        await getIapStore().requestPurchase(pack.productId);
      } catch {
        setBuyingPackId(null);
        setNotice({ tone: 'danger', message: t('credits.iap.errors.VERIFICATION_UNAVAILABLE') });
      }
    },
    [backendReady, connected],
  );

  return {
    packs,
    storeReady,
    buyingPackId,
    notice,
    buy,
    dismissNotice: () => setNotice(null),
  };
}
