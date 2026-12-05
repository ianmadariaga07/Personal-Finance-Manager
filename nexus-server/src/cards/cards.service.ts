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
import { CreateVirtualCardDto } from './dto/create-virtual-card.dto';
import { round2 } from '../common/utils/number.utils';
import {
  generateCardNumber,
  generateClabe,
  generateExpirationDate,
} from './utils/card-generator.utils';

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
      case CardCategory.VIRTUAL:
        return 'Tarjeta Virtual';
    }
  }

  private getTierMaxLimit(tier: CardTier): number {
    if (tier in CREDIT_TIER_MAX_LIMITS) {
      return CREDIT_TIER_MAX_LIMITS[tier as CreditCardTier];
    }
    return 0;
  }

  private async ensurePrimarySubAccount(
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
    debitBalance: number,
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
        balance: debitBalance,
        user: { id: user.id } as User,
      });
      debitCard = await cardRepo.save(debitCard);
    } else if (
      round2(Number(debitCard.balance)) !== debitBalance ||
      debitCard.holderName !== holderName
    ) {
      debitCard.balance = debitBalance;
      debitCard.holderName = holderName;
      debitCard = await cardRepo.save(debitCard);
    }

    return debitCard;
  }

  private enrichCard(
    card: Card,
    liveDebitBalance?: number,
    liveCreditDebt?: number,
  ) {
    const creditLimit = round2(Number(card.creditLimit));
    const usedBalance =
      card.category === CardCategory.CREDIT && liveCreditDebt !== undefined
        ? round2(Math.max(0, liveCreditDebt))
        : round2(Number(card.usedBalance));
    const balance =
      card.category === CardCategory.DEBIT && liveDebitBalance !== undefined
        ? round2(liveDebitBalance)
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
      const subAccounts = await this.ensurePrimarySubAccount(manager, user);
      const debitBalance = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
      );
      const creditDebt = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
      );

      await this.ensureDebitCard(manager, user, debitBalance);

      const cardRepo = manager.getRepository(Card);
      const allCards = await cardRepo.find({
        where: { user: { id: userId } },
        order: { createdAt: 'ASC' },
      });

      // Keep holderName and credit usedBalance synchronized in DB
      for (const card of allCards) {
        let dirty = false;
        if (card.holderName !== holderName) {
          card.holderName = holderName;
          dirty = true;
        }
        if (
          card.category === CardCategory.CREDIT &&
          round2(Number(card.usedBalance)) !== creditDebt
        ) {
          card.usedBalance = creditDebt;
          dirty = true;
        }
        if (dirty) {
          await cardRepo.save(card);
        }
      }

      const enriched = allCards.map((c) =>
        this.enrichCard(c, debitBalance, creditDebt),
      );

      const debitCard =
        enriched.find((c) => c.category === CardCategory.DEBIT) ?? null;
      const creditCard =
        enriched.find((c) => c.category === CardCategory.CREDIT) ?? null;
      const virtualCards = enriched.filter(
        (c) => c.category === CardCategory.VIRTUAL,
      );
      const totalVirtualBalance = round2(
        virtualCards.reduce((acc, c) => acc + Number(c.balance), 0),
      );

      return {
        cards: enriched,
        debitCard,
        creditCard,
        virtualCards,
        summary: {
          debitBalance,
          virtualCount: virtualCards.length,
          totalVirtualBalance,
          creditLimit: creditCard ? creditCard.creditLimit : 0,
          creditUsed: creditCard ? creditCard.usedBalance : creditDebt,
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
      const subAccounts = await this.ensurePrimarySubAccount(manager, user);
      const creditDebt = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
      );

      if (requestedLimit < creditDebt) {
        throw new BadRequestException(
          `El límite de crédito ($${requestedLimit.toFixed(2)}) no puede ser menor al saldo utilizado actual ($${creditDebt.toFixed(2)} MXN)`,
        );
      }

      const cardRepo = manager.getRepository(Card);
      const holderName = this.buildHolderName(user);

      let existing = await cardRepo.findOne({
        where: { user: { id: userId }, category: CardCategory.CREDIT },
      });

      if (existing) {
        existing.tier = dto.tier;
        existing.productName = dto.tier;
        existing.creditLimit = requestedLimit;
        existing.usedBalance = creditDebt;
        existing.holderName = holderName;
        const saved = await cardRepo.save(existing);
        return {
          message: `Tarjeta de crédito actualizada a ${dto.tier} con límite de $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
          card: this.enrichCard(saved, undefined, creditDebt),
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
        usedBalance: creditDebt,
        balance: 0,
        user: { id: userId } as User,
      });

      const saved = await cardRepo.save(created);
      return {
        message: `Tarjeta ${dto.tier} activada con límite de $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
        card: this.enrichCard(saved, undefined, creditDebt),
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
      const subRepo = manager.getRepository(SubAccount);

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

      const subAccounts = await subRepo.find({
        where: { user: { id: userId } },
      });
      const creditDebt = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
      );
      const effectiveUsed = Math.max(round2(Number(card.usedBalance)), creditDebt);

      if (requestedLimit < effectiveUsed) {
        throw new BadRequestException(
          `El nuevo límite ($${requestedLimit.toFixed(2)}) no puede ser menor al saldo utilizado ($${effectiveUsed.toFixed(2)} MXN)`,
        );
      }

      card.creditLimit = requestedLimit;
      card.usedBalance = creditDebt;
      const saved = await cardRepo.save(card);

      return {
        message: `Límite de ${saved.productName} ajustado a $${requestedLimit.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
        card: this.enrichCard(saved, undefined, creditDebt),
      };
    });
  }

  async createVirtualCard(dto: CreateVirtualCardDto, userId: string) {
    const trimmedName = dto.productName.trim();
    if (!trimmedName) {
      throw new BadRequestException(
        'El nombre de la tarjeta virtual es obligatorio',
      );
    }

    const initialAmount = round2(Number(dto.initialAmount ?? 0));
    if (!Number.isFinite(initialAmount) || initialAmount < 0) {
      throw new BadRequestException('El monto inicial no puede ser negativo');
    }

    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return await this.dataSource.transaction(async (manager) => {
      const subAccounts = await this.ensurePrimarySubAccount(manager, user);
      const subRepo = manager.getRepository(SubAccount);
      const cardRepo = manager.getRepository(Card);

      const totalDebitAvailable = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
      );

      if (initialAmount > totalDebitAvailable) {
        throw new BadRequestException(
          `Fondos insuficientes en tu cuenta de débito. Disponible: $${totalDebitAvailable.toFixed(2)} MXN`,
        );
      }

      // Deduct from subaccounts with positive balance (primary first)
      if (initialAmount > 0) {
        let remaining = initialAmount;
        const ordered = [...subAccounts].sort(
          (a, b) => Number(b.realBalance) - Number(a.realBalance),
        );
        for (const sub of ordered) {
          if (remaining <= 0) break;
          const avail = round2(Number(sub.realBalance));
          if (avail <= 0) continue;
          const deduction = round2(Math.min(avail, remaining));
          sub.realBalance = round2(avail - deduction);
          remaining = round2(remaining - deduction);
          await subRepo.save(sub);
        }
      }

      const newDebitBalance = round2(totalDebitAvailable - initialAmount);
      await this.ensureDebitCard(manager, user, newDebitBalance);

      const created = cardRepo.create({
        category: CardCategory.VIRTUAL,
        tier: CardTier.VIRTUAL,
        productName: trimmedName,
        cardNumber: generateCardNumber(CardCategory.VIRTUAL),
        clabe: generateClabe(),
        expirationDate: generateExpirationDate(3),
        holderName: this.buildHolderName(user),
        creditLimit: 0,
        usedBalance: 0,
        balance: initialAmount,
        user: { id: userId } as User,
      });

      const saved = await cardRepo.save(created);
      return {
        message:
          initialAmount > 0
            ? `Tarjeta virtual "${saved.productName}" creada con $${initialAmount.toFixed(2)} MXN`
            : `Tarjeta virtual "${saved.productName}" creada correctamente`,
        card: this.enrichCard(saved),
        debitBalance: newDebitBalance,
      };
    });
  }

  async deleteVirtualCard(id: string, userId: string) {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException('Usuario no encontrado');
    }

    return await this.dataSource.transaction(async (manager) => {
      const cardRepo = manager.getRepository(Card);
      const subRepo = manager.getRepository(SubAccount);

      const card = await cardRepo.findOne({
        where: { id, user: { id: userId }, category: CardCategory.VIRTUAL },
      });

      if (!card) {
        throw new NotFoundException('Tarjeta virtual no encontrada');
      }

      const refundAmount = round2(Math.max(0, Number(card.balance)));
      const subAccounts = await this.ensurePrimarySubAccount(manager, user);

      if (refundAmount > 0) {
        const primarySub = subAccounts[0];
        primarySub.realBalance = round2(
          Number(primarySub.realBalance) + refundAmount,
        );
        await subRepo.save(primarySub);
      }

      const newDebitBalance = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
      );
      await this.ensureDebitCard(manager, user, newDebitBalance);

      card.balance = 0;
      await cardRepo.save(card);
      await cardRepo.softRemove(card);

      return {
        message:
          refundAmount > 0
            ? `Tarjeta virtual "${card.productName}" eliminada. Se reembolsaron $${refundAmount.toFixed(2)} MXN a tu cuenta de débito.`
            : `Tarjeta virtual "${card.productName}" eliminada correctamente.`,
        refundedAmount: refundAmount,
        debitBalance: newDebitBalance,
      };
    });
  }
}
