import { randomInt } from 'crypto';
import { CardCategory } from '../entities/card.entity';

function randomDigits(length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String(randomInt(0, 10));
  }
  return out;
}

export function generateCardNumber(category: CardCategory): string {
  const prefix =
    category === CardCategory.DEBIT
      ? '4532'
      : category === CardCategory.CREDIT
        ? '5412'
        : '4915';
  return `${prefix}${randomDigits(12)}`;
}

export function generateClabe(): string {
  return `646180${randomDigits(12)}`;
}

export function generateExpirationDate(yearsAhead = 5): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = String((now.getFullYear() + yearsAhead) % 100).padStart(2, '0');
  return `${month}/${year}`;
}
