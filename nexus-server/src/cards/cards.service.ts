import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Card, CardCategory, CardTier } from './entities/card.entity';
import { User } from '../users/entities/user.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import {
  CreateCreditCardDto,
  CreditCardTier,
} from './dto/create-credit-card.dto';
import { UpdateCreditLimitDto } from './dto/update-credit-limit.dto';
import { round2 } from '../common/utils/number.utils';
import {
  generateCardNumber,
  generateClabe,
  generateExpirationDate,
} from './utils/card-generator.utils';
import { syncUserCardsFromSubAccounts } from './utils/card-sync.utils';

export const CREDIT_TIER_MAX_LIMITS: Record<CreditCardTier, number> = {
  [CardTier.KYRO_RED]: 30000,
  [CardTier.KYRO_GOLD]: 70000,
  [CardTier.KYRO_PLATINIUM]: 200000,
  [CardTier.KYRO_BLACK]: 500000,
};

@Injectable()
export class CardsService {
  constructor(
      @InjectRepository(Card)
      private readonly cardRepository: Repository<Card>,
      @InjectRepository(User)
      private readonly userRepository: Repository<User>,
      @InjectRepository(SubAccount)
      private readonly subAccountRepository: Repository<SubAccount>,
      private readonly dataSource: DataSource,
  ) {}

  private buildHolderName(user: User): string {
    const full = `${user.name ?? ''} ${user.lastName ?? ''}`.trim();
    return full || user.nickname || user.email || 'Titular Kyro';
  }

  private getProductTypeLabel(category: CardCategory): string {
    switch (category) {
      case CardCategory.DEBIT:
        return 'Tarjeta de Débito';
      case CardCategory.CREDIT:
        return 'Tarjeta de Crédito';
      default:
        return 'Tarjeta';
    }
  }

  private getTierMaxLimit(tier: CardTier): number {
    if (tier in CREDIT_TIER_MAX_LIMITS) {
      return CREDIT_TIER_MAX_LIMITS[tier as CreditCardTier];
    }
    return 0;
  }

  private async ensureBaseSubAccount(
      manager: EntityManager,
      user: User,
  ): Promise<SubAccount[]> {
    const subRepo = manager.getRepository(SubAccount);
    let subAccounts = await subRepo.find({
      where: { user: { id: user.id } },
      order: { createdAt: 'ASC' },
    });

    if (subAccounts.length === 0) {
      const created = subRepo.create({
        name: 'Cuenta Principal',
        realBalance: 0,
        creditCardDebt: 0,
        user: { id: user.id } as User,
      });
      const saved = await subRepo.save(created);
      subAccounts = [saved];
    }

    return subAccounts;
  }

  private async ensureDebitCard(
      manager: EntityManager,
      user: User,
      totalAppBalance: number,
  ): Promise<Card> {
    const cardRepo = manager.getRepository(Card);
    const holderName = this.buildHolderName(user);
    let debitCard = await cardRepo.findOne({
      where: {
        user: { id: user.id },
        category: CardCategory.DEBIT,
      },
    });

    if (!debitCard) {
      debitCard = cardRepo.create({
        category: CardCategory.DEBIT,
        tier: CardTier.DEBIT,
        productName: 'Kyro Débito',
        cardNumber: generateCardNumber(CardCategory.DEBIT),
        clabe: generateClabe(),
        expirationDate: generateExpirationDate(5),
        holderName,
        creditLimit: 0,
        usedBalance: 0,
        balance: totalAppBalance,
        user: { id: user.id } as User,
      });
      debitCard = await cardRepo.save(debitCard);
    } else if (
        round2(Number(debitCard.balance)) !== totalAppBalance ||
        debitCard.holderName !== holderName
    ) {
      debitCard.balance = totalAppBalance;
      debitCard.holderName = holderName;
      debitCard = await cardRepo.save(debitCard);
    }

    return debitCard;
  }

  private enrichCard(
      card: Card,
      liveTotalAppBalance?: number,
      liveCreditDebt?: number,
  ) {
    const creditLimit = round2(Number(card.creditLimit));
    const usedBalance =
        card.category === CardCategory.CREDIT && liveCreditDebt !== undefined
            ? round2(Math.max(0, liveCreditDebt))
            : round2(Number(card.usedBalance));
    const balance =
        card.category === CardCategory.DEBIT && liveTotalAppBalance !== undefined
            ? round2(liveTotalAppBalance)
            : round2(Number(card.balance));
    const availableCredit =
        card.category === CardCategory.CREDIT
            ? round2(Math.max(0, creditLimit - usedBalance))
            : 0;
    const maxTierLimit =
        card.category === CardCategory.CREDIT
            ? this.getTierMaxLimit(card.tier)
            : 0;

    return {
      id: card.id,
      category: card.category,
      productType: this.getProductTypeLabel(card.category),
      tier: card.tier,
      productName: card.productName,
      cardNumber: card.cardNumber,
      clabe: card.clabe,
      expirationDate: card.expirationDate,
      holderName: card.holderName,
      creditLimit,
      usedBalance,
      availableCredit,
      maxTierLimit,
      balance,
      createdAt: card.createdAt,
    };
  }

  async findAll(userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const holderName = this.buildHolderName(user);

    return await this.dataSource.transaction(async (manager) => {
      await this.ensureBaseSubAccount(manager, user);
      const snapshot = await syncUserCardsFromSubAccounts(manager, userId);

      await this.ensureDebitCard(manager, user, snapshot.totalAppBalance);

      const cardRepo = manager.getRepository(Card);
      const allCards = await cardRepo.find({
        where: { user: { id: userId } },
        order: { createdAt: 'ASC' },
      });

      //solo conservamos debito y credito (descartamos tarjetas virtuales)
      const activeCards = allCards.filter(
          (c) =>
              c.category === CardCategory.DEBIT ||
              c.category === CardCategory.CREDIT,
      );

      for (const card of activeCards) {
        if (card.holderName !== holderName) {
          card.holderName = holderName;
          await cardRepo.save(card);
        }
      }

      const enriched = activeCards.map((c) =>
          this.enrichCard(c, snapshot.totalAppBalance, snapshot.totalCreditDebt),
      );

      const debitCard =
          enriched.find((c) => c.category === CardCategory.DEBIT) ?? null;
      const creditCard =
          enriched.find((c) => c.category === CardCategory.CREDIT) ?? null;

      return {
        cards: enriched,
        debitCard,
        creditCard,
        //mantenemos virtualCards vacio temporalmente para no romper el frontend de momento
        virtualCards: [],
        summary: {
          debitBalance: snapshot.totalAppBalance,
          totalRealBalance: snapshot.totalRealBalance,
          subAccountCount: snapshot.subAccountCount,
          virtualCount: 0,
          totalVirtualBalance: 0,
          creditLimit: creditCard ? creditCard.creditLimit : 0,
          creditUsed: creditCard
              ? creditCard.usedBalance
              : snapshot.totalCreditDebt,
          creditAvailable: creditCard ? creditCard.availableCredit : 0,
        },
      };
    });
  }

  async createOrConfigureCreditCard(dto: CreateCreditCardDto, userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    const maxAllowed = CREDIT_TIER_MAX_LIMITS[dto.tier];
    const requestedLimit = round2(Number(dto.creditLimit));

    if (!Number.isFinite(requestedLimit) || requestedLimit <= 0) {
      throw new BadRequestException('El límite de crédito debe ser mayor a 0');
    }

    if (requestedLimit > maxAllowed) {
      throw new BadRequestException(
          `El nivel ${dto.tier} permite un límite máximo de $${maxAllowed.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
      );
    }

    return await this.dataSource.transaction(async (manager) => {
      await this.ensureBaseSubAccount(manager, user);
      const snapshot = await syncUserCardsFromSubAccounts(manager, userId);

      if (requestedLimit < snapshot.totalCreditDebt) {
        throw new BadRequestException(
            `El límite de crédito ($${requestedLimit.toFixed(2)}) no puede ser menor a la deuda actual ($${snapshot.totalCreditDebt.toFixed(2)} MXN)`,
        );
      }

      const cardRepo = manager.getRepository(Card);
      const holderName = this.buildHolderName(user);

      const existing = await cardRepo.findOne({
        where: { user: { id: userId }, category: CardCategory.CREDIT },
      });

      if (existing) {
        existing.tier = dto.tier;
        existing.productName = dto.tier;
        existing.creditLimit = requestedLimit;
        existing.usedBalance = snapshot.totalCreditDebt;
        existing.holderName = holderName;
        const saved = await cardRepo.save(existing);
        return {
          message: `Tarjeta de crédito actualizada a ${dto.tier} con límite de $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
          card: this.enrichCard(saved, undefined, snapshot.totalCreditDebt),
        };
      }

      const created = cardRepo.create({
        category: CardCategory.CREDIT,
        tier: dto.tier,
        productName: dto.tier,
        cardNumber: generateCardNumber(CardCategory.CREDIT),
        clabe: generateClabe(),
        expirationDate: generateExpirationDate(5),
        holderName,
        creditLimit: requestedLimit,
        usedBalance: snapshot.totalCreditDebt,
        balance: 0,
        user: { id: userId } as User,
      });

      const saved = await cardRepo.save(created);
      return {
        message: `Tarjeta ${dto.tier} activada con límite de $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
        card: this.enrichCard(saved, undefined, snapshot.totalCreditDebt),
      };
    });
  }

  async updateCreditLimit(
      id: string,
      dto: UpdateCreditLimitDto,
      userId: string,
  ) {
    const requestedLimit = round2(Number(dto.creditLimit));
    if (!Number.isFinite(requestedLimit) || requestedLimit <= 0) {
      throw new BadRequestException('El nuevo límite debe ser mayor a 0');
    }

    return await this.dataSource.transaction(async (manager) => {
      const cardRepo = manager.getRepository(Card);
      const card = await cardRepo.findOne({
        where: { id, user: { id: userId }, category: CardCategory.CREDIT },
      });

      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const maxAllowed = this.getTierMaxLimit(card.tier);
      if (requestedLimit > maxAllowed) {
        throw new BadRequestException(
            `El límite máximo para ${card.tier} es de $${maxAllowed.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
        );
      }

      const snapshot = await syncUserCardsFromSubAccounts(manager, userId);
      if (requestedLimit < snapshot.totalCreditDebt) {
        throw new BadRequestException(
            `El nuevo límite ($${requestedLimit.toFixed(2)}) no puede ser menor a la deuda utilizada ($${snapshot.totalCreditDebt.toFixed(2)} MXN)`,
        );
      }

      card.creditLimit = requestedLimit;
      card.usedBalance = snapshot.totalCreditDebt;
      const saved = await cardRepo.save(card);

      return {
        message: `Límite de ${saved.productName} ajustado a $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
        card: this.enrichCard(saved, undefined, snapshot.totalCreditDebt),
      };
    });
  }
}