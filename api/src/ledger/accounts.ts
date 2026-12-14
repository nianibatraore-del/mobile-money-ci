/** Comptes du grand livre. */
export const Accounts = {
  /** Fonds détenus chez l'agrégateur / les opérateurs. */
  providerClearing: 'asset:provider_clearing',
  /** Argent collecté chez un client et pas encore remis (envoi ou retrait en cours). */
  inTransit: 'liability:in_transit',
  /** Frais encaissés. */
  feeRevenue: 'revenue:fees',
  /** Valeur électronique que la société doit à l'agent (son « float »). */
  agentFloat: (agentId: string) => `liability:agent_float:${agentId}`,
  /** Commissions dues à l'agent. */
  agentCommission: (agentId: string) => `liability:agent_commission:${agentId}`,
};
