import { CallableOptions } from 'firebase-functions/v2/https';

/**
 * Resolves whether Firebase App Check should be enforced on callable endpoints.
 * - Explicit ENFORCE_APP_CHECK="true" / "false" always wins.
 * - In deployed Cloud Functions production (K_SERVICE / FUNCTION_TARGET without
 *   FUNCTIONS_EMULATOR or test flags), enforcement fails closed (true).
 * - In local dev, emulators, and unit tests, defaults to false unless overridden.
 */
export function resolveEnforceAppCheck(
  env: Record<string, string | undefined> = process.env
): boolean {
  const isEmulator = env.FUNCTIONS_EMULATOR === 'true';
  const isTest = env.NODE_ENV === 'test' || Boolean(env.VITEST);
  const isDeployedProd =
    !isEmulator &&
    !isTest &&
    Boolean(env.K_SERVICE || env.FUNCTION_TARGET || env.CLOUD_RUNTIME_CONFIG);

  const normalizedFlag = env.ENFORCE_APP_CHECK?.trim().toLowerCase();
  if (normalizedFlag === 'true') return true;
  if (normalizedFlag === 'false') {
    if (isDeployedProd) {
      console.warn(
        'WARNING: ENFORCE_APP_CHECK=false is active in a deployed Cloud Functions environment.'
      );
    }
    return false;
  }

  return isDeployedProd;
}

export const ENFORCE_APP_CHECK = resolveEnforceAppCheck();

export function getCallableOptions(overrides: Partial<CallableOptions> = {}): CallableOptions {
  return {
    enforceAppCheck: ENFORCE_APP_CHECK,
    consumeAppCheckToken: false,
    ...overrides,
  };
}
