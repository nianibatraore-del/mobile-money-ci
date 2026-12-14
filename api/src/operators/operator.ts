/** Les quatre portefeuilles mobile money couverts par la V1. */
export enum Operator {
  ORANGE = 'orange',
  MTN = 'mtn',
  MOOV = 'moov',
  WAVE = 'wave',
}

/**
 * Normalise un numéro ivoirien (10 chiffres depuis 2021) au format national.
 * Accepte "07 58 12 34 56", "+225 0758123456", "2250758123456".
 */
export function normalizeMsisdn(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('225')) digits = digits.slice(3);
  if (!/^0[157]\d{8}$/.test(digits)) {
    throw new Error(`Numéro ivoirien invalide : ${raw}`);
  }
  return digits;
}

/** Format international attendu par la plupart des agrégateurs. */
export function toInternational(msisdn: string): string {
  return `225${normalizeMsisdn(msisdn)}`;
}

/**
 * Réseau mobile déduit du préfixe : 07 Orange, 05 MTN, 01 Moov.
 * Wave n'a pas de préfixe propre : il fonctionne sur n'importe quel numéro,
 * c'est donc à l'utilisateur de le choisir.
 */
export function detectNetwork(msisdn: string): Operator {
  const prefix = normalizeMsisdn(msisdn).slice(0, 2);
  switch (prefix) {
    case '07':
      return Operator.ORANGE;
    case '05':
      return Operator.MTN;
    default:
      return Operator.MOOV;
  }
}
