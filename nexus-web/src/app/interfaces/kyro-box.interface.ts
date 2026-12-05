export type KyroBoxType = 'TURBO' | 'NORMAL';

export interface KyroBox {
  id: string;
  name: string;
  type: KyroBoxType;
  balance: number;
  baseRate: number;
  annualRate: number;
  freezeMonths: number;
  frozenUntil: string | null;
  isFrozen: boolean;
  daysRemaining: number;
  daysElapsed: number;
  estimatedDailyYield: number;
  estimatedAnnualYield: number;
  estimatedPeriodYield: number;
  accruedYield: number;
  maxBalance: number | null;
  investedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface KyroBoxSummary {
  totalInvested: number;
  totalEstimatedAnnualYield: number;
  totalAccruedYield: number;
  hasTurboBox: boolean;
  turboBalance: number;
  turboMaxBalance: number;
  normalBoxCount: number;
  maxNormalBoxes: number;
}

export interface KyroBoxesResponse {
  boxes: KyroBox[];
  summary: KyroBoxSummary;
}

export interface CreateKyroBoxPayload {
  name: string;
  type: KyroBoxType;
  initialAmount?: number;
  subAccountId?: string;
  freezeMonths?: number;
}

export interface MoveKyroBoxFundsPayload {
  amount: number;
  subAccountId: string;
}

export interface WithdrawKyroBoxResponse {
  message: string;
  isEarlyWithdrawal: boolean;
  requestedAmount: number;
  penaltyAmount: number;
  netAmount: number;
  box: KyroBox;
}
