import { useCallback, useRef, useState } from 'react';
import { NativeModules, Platform } from 'react-native';
import type { CheckoutResult, OpenCheckoutOptions } from './types';
import { failure, fromWire, type WireResult } from './wire';

export { CHECKOUT_ERROR_CODES, type CheckoutError, type CheckoutErrorCode, type CheckoutResult, type CheckoutStatus, type OpenCheckoutOptions } from './types';

interface NativeCheckout {
  open(sessionId: string, checkoutUrl: string | null): Promise<WireResult>;
}

const LINKING_ERROR =
  `@payvo/react-native-checkout isn't linked. ` +
  Platform.select({ ios: "Run 'pod install' in ios/, then ", default: '' }) +
  'rebuild the app (Expo Go is not supported; use a development build).';

/**
 * Opens Payvo's hosted checkout in the native Payvo SDK and resolves once, when the customer is
 * done. Your server creates the session with its secret key and gives the app only its id.
 *
 * ```ts
 * const result = await openCheckout(await createSessionOnMyServer());
 * if (result.status === 'completed') navigation.navigate('Thanks');
 * ```
 */
export async function openCheckout(sessionId: string, options: OpenCheckoutOptions = {}): Promise<CheckoutResult> {
  const native = NativeModules.PayvoCheckoutModule as NativeCheckout | undefined;
  if (!native) throw new Error(LINKING_ERROR);
  try {
    return fromWire(await native.open(sessionId, options.checkoutUrl ?? null));
  } catch (e) {
    // Only bridge-level problems land here (e.g. no screen to present on).
    return failure(null, 'unexpected_response', e instanceof Error ? e.message : 'Checkout could not be opened.');
  }
}

/**
 * `openCheckout` for components: `isOpen` while checkout is on screen, and one checkout at a
 * time.
 *
 * ```tsx
 * const { open, isOpen } = usePayvoCheckout();
 * <Button title="Pay" disabled={isOpen} onPress={async () => handle(await open(await createSession()))} />
 * ```
 */
export function usePayvoCheckout(options: OpenCheckoutOptions = {}) {
  const [isOpen, setOpen] = useState(false);
  const busy = useRef(false);
  const checkoutUrl = options.checkoutUrl;

  const open = useCallback(
    async (sessionId: string): Promise<CheckoutResult> => {
      if (busy.current) return failure(sessionId, 'already_open', 'A checkout is already open.');
      busy.current = true;
      setOpen(true);
      try {
        return await openCheckout(sessionId, { checkoutUrl });
      } finally {
        busy.current = false;
        setOpen(false);
      }
    },
    [checkoutUrl],
  );

  return { open, isOpen };
}
