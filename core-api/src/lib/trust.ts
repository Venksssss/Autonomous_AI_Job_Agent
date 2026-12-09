import tls from 'node:tls';
import { logger } from './logger';

// Company networks often inspect HTTPS with their own root certificate. Windows trusts it, but
// Node only trusts its bundled list and fails with SELF_SIGNED_CERT_IN_CHAIN ("fetch failed").
// This adds the operating system's certificates on top of Node's own. It only ever adds trust
// the machine already has; it never turns certificate checking off.
export function trustSystemCertificates(): void {
  const t = tls as unknown as {
    getCACertificates?: (type: string) => string[];
    setDefaultCACertificates?: (certs: string[]) => void;
  };
  if (!t.getCACertificates || !t.setDefaultCACertificates) return; // older Node: use NODE_USE_SYSTEM_CA=1
  try {
    t.setDefaultCACertificates([
      ...t.getCACertificates('default'),
      ...t.getCACertificates('system'),
    ]);
  } catch (err) {
    logger.warn(
      { reason: err instanceof Error ? err.message : String(err) },
      'could not load system certificates',
    );
  }
}
