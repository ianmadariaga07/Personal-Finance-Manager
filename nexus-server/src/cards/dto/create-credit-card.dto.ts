import { IsIn, IsNumber, IsPositive } from 'class-validator';
import { CardTier } from '../entities/card.entity';

export const CREDIT_CARD_TIERS = [
  CardTier.KYRO_RED,
  CardTier.KYRO_GOLD,
  CardTier.KYRO_PLATINIUM,
  CardTier.KYRO_BLACK,
] as const;

export type CreditCardTier = (typeof CREDIT_CARD_TIERS)[number];

export class CreateCreditCardDto {
  @IsIn(CREDIT_CARD_TIERS, {
    message:
      'Nivel de tarjeta inválido. Opciones: KyroRed, KyroGold, KyroPlatinium o KyroBlack',
  })
  tier: CreditCardTier;

  @IsNumber({}, { message: 'El límite de crédito debe ser numérico' })
  @IsPositive({ message: 'El límite de crédito debe ser mayor a 0' })
  creditLimit: number;
}
