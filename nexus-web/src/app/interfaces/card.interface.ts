export type CardCategory = 'DEBIT' | 'CREDIT' | 'VIRTUAL';

export type CreditCardTier =
  | 'KyroRed'
  | 'KyroGold'
  | 'KyroPlatinium'
  | 'KyroBlack';

export type CardTier = 'DEBIT' | CreditCardTier | 'VIRTUAL';

export interface Card {
  id: string;
  category: CardCategory;
  productType: string;
  tier: CardTier;
  productName: string;
  cardNumber: string;
  clabe: string;
  expirationDate: string;
  holderName: string;
  creditLimit: number;
  usedBalance: number;
  availableCredit: number;
  maxTierLimit: number;
  balance: number;
  createdAt: string;
}

export interface CardsSummary {
  debitBalance: number;
  totalRealBalance?: number;
  subAccountCount?: number;
  virtualCount: number;
  totalVirtualBalance: number;
  creditLimit: number;
  creditUsed: number;
  creditAvailable: number;
}

export interface CardsResponse {
  cards: Card[];
  debitCard: Card | null;
  creditCard: Card | null;
  virtualCards: Card[];
  summary: CardsSummary;
}

export interface CreditTierOption {
  tier: CreditCardTier;
  label: string;
  maxLimit: number;
  tagline: string;
  gradientClass: string;
  textClass: string;
  mutedTextClass: string;
  badgeClass: string;
}

export const CREDIT_TIER_OPTIONS: CreditTierOption[] = [
  {
    tier: 'KyroRed',
    label: 'KyroRed',
    maxLimit: 30000,
    tagline: 'Entrada ágil con beneficios esenciales',
    gradientClass:
      'bg-gradient-to-br from-[#881337] via-[#dc2626] to-[#ff004d] border-red-400/50',
    textClass: 'text-white',
    mutedTextClass: 'text-red-100/85',
    badgeClass: 'bg-white/20 text-white border border-white/30',
  },
  {
    tier: 'KyroGold',
    label: 'KyroGold',
    maxLimit: 70000,
    tagline: 'Respaldo dorado para tus metas diarias',
    gradientClass:
      'bg-gradient-to-br from-[#78490a] via-[#ca8a04] to-[#facc15] border-amber-300/60',
    textClass: 'text-zinc-950',
    mutedTextClass: 'text-zinc-900/80',
    badgeClass: 'bg-zinc-950/15 text-zinc-950 border border-zinc-950/25',
  },
  {
    tier: 'KyroPlatinium',
    label: 'KyroPlatinium',
    maxLimit: 200000,
    tagline: 'Línea superior con acabado metálico platino',
    gradientClass:
      'bg-gradient-to-br from-[#475569] via-[#94a3b8] to-[#e2e8f0] border-slate-200/70',
    textClass: 'text-slate-950',
    mutedTextClass: 'text-slate-900/80',
    badgeClass: 'bg-slate-950/15 text-slate-950 border border-slate-950/25',
  },
  {
    tier: 'KyroBlack',
    label: 'KyroBlack',
    maxLimit: 500000,
    tagline: 'Máxima exclusividad y poder financiero',
    gradientClass:
      'bg-gradient-to-br from-[#020203] via-[#17171c] to-[#050507] border-zinc-500/70 shadow-[0_14px_40px_rgba(0,0,0,0.65)]',
    textClass: 'text-white',
    mutedTextClass: 'text-zinc-300',
    badgeClass: 'bg-white/10 text-zinc-100 border border-zinc-400/40',
  },
];

export function getCreditTierMeta(tier: CardTier): CreditTierOption {
  return (
    CREDIT_TIER_OPTIONS.find((t) => t.tier === tier) ?? CREDIT_TIER_OPTIONS[0]
  );
}

export function formatCardNumber(raw: string, masked = false): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length !== 16) return raw ?? '';
  if (masked) {
    return `••••  ••••  ••••  ${digits.slice(-4)}`;
  }
  return `${digits.slice(0, 4)}  ${digits.slice(4, 8)}  ${digits.slice(8, 12)}  ${digits.slice(12, 16)}`;
}
