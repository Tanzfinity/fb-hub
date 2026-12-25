/**
 * The browsers' own push services: Google (Chrome, Edge on Android, Opera, Samsung), Mozilla
 * (Firefox), Apple (Safari) and Windows (Edge). The host must be followed directly by "/", so a
 * user name, a port or a look-alike domain does not pass. The database keeps the same list:
 * private.is_push_service() (20270105100030_push_services.sql).
 */
const PUSH_SERVICE =
  /^https:\/\/(fcm\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)+(push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com))\//;

export function isPushService(endpoint: string): boolean {
  return PUSH_SERVICE.test(endpoint);
}
