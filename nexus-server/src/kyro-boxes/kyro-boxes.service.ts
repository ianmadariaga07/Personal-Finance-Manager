import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Transaction,
  TransactionType,
} from '../transactions/entities/transaction.entity';
import { syncUserCardsFromSubAccounts } from '../cards/utils/card-sync.utils';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { KyroBox, KyroBoxType } from './entities/kyro-box.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { User } from '../users/entities/user.entity';
import { CreateKyroBoxDto } from './dto/create-kyro-box.dto';
import { MoveKyroBoxFundsDto } from './dto/move-kyro-box-funds.dto';
import { FreezeKyroBoxDto } from './dto/freeze-kyro-box.dto';
import { addMonths, round2 } from '../common/utils/number.utils';

export const TURBO_BASE_RATE = 15.0;
export const NORMAL_BASE_RATE = 7.0;
export const TURBO_MAX_BALANCE = 25000;
export const MAX_NORMAL_BOXES = 10;
export const EARLY_WITHDRAWAL_PENALTY_RATE = 0.1;

const FREEZE_BONUS_BY_MONTHS: Record<number, number> = {
  0: 0,
  3: 0.5,
  6: 1.0,
  12: 2.0,
};

@Injectable()
export class KyroBoxesService {
  constructor(
    @InjectRepository(KyroBox)
    private readonly kyroBoxRepository: Repository<KyroBox>,
    @InjectRepository(SubAccount)
    private readonly subAccountRepository: Repository<SubAccount>,
    private readonly dataSource: DataSource,
  ) {}

  private getBaseRate(type: KyroBoxType): number {
    return type === KyroBoxType.TURBO ? TURBO_BASE_RATE : NORMAL_BASE_RATE;
  }

  private getEffectiveRate(type: KyroBoxType, freezeMonths: number): number {
    const base = this.getBaseRate(type);
    const bonus = FREEZE_BONUS_BY_MONTHS[freezeMonths] ?? 0;
    return round2(base + bonus);
  }

  private async ensureDefaultTurboBox(userId: string): Promise<KyroBox> {
    let turbo = await this.kyroBoxRepository.findOne({
      where: { user: { id: userId }, type: KyroBoxType.TURBO },
    });

    if (!turbo) {
      turbo = this.kyroBoxRepository.create({
        name: 'BoxTurbo',
        type: KyroBoxType.TURBO,
        balance: 0,
        baseRate: TURBO_BASE_RATE,
        annualRate: TURBO_BASE_RATE,
        freezeMonths: 0,
        frozenUntil: null,
        investedAt: null,
        user: { id: userId } as User,
      });
      turbo = await this.kyroBoxRepository.save(turbo);
    } else if (turbo.name !== 'BoxTurbo') {
      turbo.name = 'BoxTurbo';
      turbo = await this.kyroBoxRepository.save(turbo);
    }

    return turbo;
  }

  private enrichBox(box: KyroBox) {
    const now = new Date();
    const balance = round2(Number(box.balance));
    const baseRate = Number(box.baseRate);
    const frozenUntilDate = box.frozenUntil ? new Date(box.frozenUntil) : null;
    const isFrozen = Boolean(frozenUntilDate && frozenUntilDate > now);
    const freezeMonths = isFrozen ? Number(box.freezeMonths) : 0;
    const annualRate = isFrozen
      ? this.getEffectiveRate(box.type, freezeMonths)
      : baseRate;

    const msPerDay = 1000 * 60 * 60 * 24;
    const daysRemaining =
      isFrozen && frozenUntilDate
        ? Math.max(
            1,
            Math.ceil((frozenUntilDate.getTime() - now.getTime()) / msPerDay),
          )
        : 0;

    const startDate = box.investedAt
      ? new Date(box.investedAt)
      : box.createdAt
        ? new Date(box.createdAt)
        : now;
    const exactDaysElapsed =
      balance > 0
        ? Math.max(0, (now.getTime() - startDate.getTime()) / msPerDay)
        : 0;
    const daysElapsed = Math.floor(exactDaysElapsed);

    const estimatedAnnualYield = round2(balance * (annualRate / 100));
    const estimatedDailyYield = round2(estimatedAnnualYield / 365);
    const estimatedPeriodYield = isFrozen
      ? round2(balance * (annualRate / 100) * (freezeMonths / 12))
      : round2(estimatedAnnualYield / 12);
    const accruedYield =
      balance > 0
        ? round2(balance * (annualRate / 100) * (exactDaysElapsed / 365))
        : 0;

    return {
      id: box.id,
      name: box.type === KyroBoxType.TURBO ? 'BoxTurbo' : box.name,
      type: box.type,
      balance,
      baseRate,
      annualRate,
      freezeMonths,
      frozenUntil:
        isFrozen && frozenUntilDate ? frozenUntilDate.toISOString() : null,
      isFrozen,
      daysRemaining,
      daysElapsed,
      estimatedDailyYield,
      estimatedAnnualYield,
      estimatedPeriodYield,
      accruedYield,
      maxBalance: box.type === KyroBoxType.TURBO ? TURBO_MAX_BALANCE : null,
      investedAt: box.investedAt ? new Date(box.investedAt).toISOString() : null,
      createdAt: box.createdAt,
      updatedAt: box.updatedAt,
    };
  }

  async findAll(userId: string) {
    // BoxTurbo siempre debe existir y estar activa por defecto para todo usuario
    await this.ensureDefaultTurboBox(userId);

    const boxes = await this.kyroBoxRepository.find({
      where: { user: { id: userId } },
      order: { createdAt: 'ASC' },
    });

    const enriched = boxes.map((b) => this.enrichBox(b));
    const turboBox = enriched.find((b) => b.type === KyroBoxType.TURBO) ?? null;
    const normalBoxes = enriched.filter((b) => b.type === KyroBoxType.NORMAL);
    const totalInvested = round2(
      enriched.reduce((acc, b) => acc + Number(b.balance), 0),
    );
    const totalEstimatedAnnualYield = round2(
      enriched.reduce((acc, b) => acc + Number(b.estimatedAnnualYield), 0),
    );
    const totalAccruedYield = round2(
      enriched.reduce((acc, b) => acc + Number(b.accruedYield), 0),
    );

    return {
      boxes: enriched,
      summary: {
        totalInvested,
        totalEstimatedAnnualYield,
        totalAccruedYield,
        hasTurboBox: Boolean(turboBox),
        turboBalance: turboBox ? turboBox.balance : 0,
        turboMaxBalance: TURBO_MAX_BALANCE,
        normalBoxCount: normalBoxes.length,
        maxNormalBoxes: MAX_NORMAL_BOXES,
      },
    };
  }

  async create(dto: CreateKyroBoxDto, userId: string) {
    const isTurbo = dto.type === KyroBoxType.TURBO;
    const finalName = isTurbo ? 'BoxTurbo' : dto.name.trim();
    if (!finalName) {
      throw new BadRequestException('El nombre de la caja es obligatorio');
    }

    const freezeMonths = dto.freezeMonths ?? 0;
    const initialAmount = round2(Number(dto.initialAmount ?? 0));

    if (initialAmount < 0) {
      throw new BadRequestException('El monto inicial no puede ser negativo');
    }

    if (initialAmount > 0 && !dto.subAccountId) {
      throw new BadRequestException(
        'Debes seleccionar una subcuenta de origen para el depósito inicial',
      );
    }

    if (isTurbo && initialAmount > TURBO_MAX_BALANCE) {
      throw new BadRequestException(
        `BoxTurbo tiene un límite máximo de inversión de $${TURBO_MAX_BALANCE.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN`,
      );
    }

    return await this.dataSource.transaction(async (manager) => {
      const boxRepo = manager.getRepository(KyroBox);
      const subAccountRepo = manager.getRepository(SubAccount);

      const existingBoxes = await boxRepo.find({
        where: { user: { id: userId } },
      });

      if (isTurbo) {
        const hasTurbo = existingBoxes.some(
          (b) => b.type === KyroBoxType.TURBO,
        );
        if (hasTurbo) {
          throw new BadRequestException(
            'Tu BoxTurbo ya está activa por defecto (máximo 1 BoxTurbo por usuario)',
          );
        }
      } else {
        const normalCount = existingBoxes.filter(
          (b) => b.type === KyroBoxType.NORMAL,
        ).length;
        if (normalCount >= MAX_NORMAL_BOXES) {
          throw new BadRequestException(
            `Has alcanzado el límite máximo de ${MAX_NORMAL_BOXES} Boxes normales por usuario`,
          );
        }
      }

      let sourceSubAccount: SubAccount | null = null;

      if (initialAmount > 0 && dto.subAccountId) {
        const subAccount = await subAccountRepo.findOne({
          where: { id: dto.subAccountId, user: { id: userId } },
        });
        if (!subAccount) {
          throw new NotFoundException('La subcuenta seleccionada no existe');
        }
        const available = round2(Number(subAccount.realBalance));
        if (available < initialAmount) {
          throw new BadRequestException(
              `Fondos insuficientes en ${subAccount.name}. Disponible: $${available.toFixed(2)} MXN`,
          );
        }
        subAccount.realBalance = round2(available - initialAmount);
        sourceSubAccount = await subAccountRepo.save(subAccount);
      }

      const baseRate = this.getBaseRate(dto.type);
      const annualRate = this.getEffectiveRate(dto.type, freezeMonths);
      const frozenUntil =
        freezeMonths > 0 ? addMonths(new Date(), freezeMonths) : null;

      const created = boxRepo.create({
        name: finalName,
        type: dto.type,
        balance: initialAmount,
        baseRate,
        annualRate,
        freezeMonths,
        frozenUntil,
        investedAt: initialAmount > 0 ? new Date() : null,
        user: { id: userId } as User,
      });

      const saved = await boxRepo.save(created);

      if (initialAmount > 0 && sourceSubAccount) {
        const txRepo = manager.getRepository(Transaction);
        const tx = txRepo.create({
          amount: initialAmount,
          type: TransactionType.EXPENSE,
          isCreditCard: false,
          concept: `Depósito inicial KyroBox: ${saved.name}`.slice(0, 64),
          description: `Inversión inicial en ${saved.name} (${annualRate}% anual)`,
          transactionDate: new Date(),
          cardLabel: 'KyroBox',
          destinationLabel: saved.name,
          subAccount: sourceSubAccount,
        });
        await txRepo.save(tx);
        await syncUserCardsFromSubAccounts(manager, userId);
      }

      return this.enrichBox(saved);
    });
  }

  async deposit(id: string, dto: MoveKyroBoxFundsDto, userId: string) {
    const amount = round2(Number(dto.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('El monto a depositar debe ser mayor a 0');
    }

    return await this.dataSource.transaction(async (manager) => {
      const boxRepo = manager.getRepository(KyroBox);
      const subAccountRepo = manager.getRepository(SubAccount);

      const box = await boxRepo.findOne({
        where: { id, user: { id: userId } },
      });
      if (!box) {
        throw new NotFoundException('KyroBox no encontrada');
      }

      const subAccount = await subAccountRepo.findOne({
        where: { id: dto.subAccountId, user: { id: userId } },
      });
      if (!subAccount) {
        throw new NotFoundException('La subcuenta seleccionada no existe');
      }

      const available = round2(Number(subAccount.realBalance));
      if (available < amount) {
        throw new BadRequestException(
          `Fondos insuficientes en ${subAccount.name}. Disponible: $${available.toFixed(2)} MXN`,
        );
      }

      const currentBoxBalance = round2(Number(box.balance));
      const nextBoxBalance = round2(currentBoxBalance + amount);

      if (box.type === KyroBoxType.TURBO && nextBoxBalance > TURBO_MAX_BALANCE) {
        const remaining = Math.max(
          0,
          round2(TURBO_MAX_BALANCE - currentBoxBalance),
        );
        throw new BadRequestException(
          `BoxTurbo no puede superar $${TURBO_MAX_BALANCE.toLocaleString('es-MX', { minimumFractionDigits: 2 })} MXN. Cupo disponible: $${remaining.toFixed(2)} MXN`,
        );
      }

      subAccount.realBalance = round2(available - amount);
      box.balance = nextBoxBalance;
      if (currentBoxBalance <= 0 && !box.investedAt) {
        box.investedAt = new Date();
      }

      await subAccountRepo.save(subAccount);
      const savedBox = await boxRepo.save(box);

      const txRepo = manager.getRepository(Transaction);
      const tx = txRepo.create({
        amount,
        type: TransactionType.EXPENSE,
        isCreditCard: false,
        concept: `Depósito a KyroBox: ${savedBox.name}`.slice(0, 64),
        description: `Ahorro transferido a ${savedBox.name}`,
        transactionDate: new Date(),
        cardLabel: 'KyroBox',
        destinationLabel: savedBox.name,
        subAccount,
      });
      await txRepo.save(tx);
      await syncUserCardsFromSubAccounts(manager, userId);

      return {
        message: `Depósito de $${amount.toFixed(2)} MXN aplicado a ${savedBox.name}`,
        box: this.enrichBox(savedBox),
        subAccount,
      };
    });
  }

  async withdraw(id: string, dto: MoveKyroBoxFundsDto, userId: string) {
    const amount = round2(Number(dto.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('El monto a retirar debe ser mayor a 0');
    }

    return await this.dataSource.transaction(async (manager) => {
      const boxRepo = manager.getRepository(KyroBox);
      const subAccountRepo = manager.getRepository(SubAccount);

      const box = await boxRepo.findOne({
        where: { id, user: { id: userId } },
      });
      if (!box) {
        throw new NotFoundException('KyroBox no encontrada');
      }

      const subAccount = await subAccountRepo.findOne({
        where: { id: dto.subAccountId, user: { id: userId } },
      });
      if (!subAccount) {
        throw new NotFoundException('La subcuenta destino no existe');
      }

      const currentBoxBalance = round2(Number(box.balance));
      if (currentBoxBalance < amount) {
        throw new BadRequestException(
          `Saldo insuficiente en ${box.name}. Saldo disponible en caja: $${currentBoxBalance.toFixed(2)} MXN`,
        );
      }

      const now = new Date();
      const isEarlyWithdrawal = Boolean(
        box.frozenUntil && now < new Date(box.frozenUntil),
      );
      const penaltyAmount = isEarlyWithdrawal
        ? round2(amount * EARLY_WITHDRAWAL_PENALTY_RATE)
        : 0;
      const netAmount = round2(amount - penaltyAmount);

      box.balance = round2(currentBoxBalance - amount);
      if (box.balance <= 0) {
        box.balance = 0;
        box.freezeMonths = 0;
        box.frozenUntil = null;
        box.investedAt = null;
        box.annualRate = this.getBaseRate(box.type);
      }

      subAccount.realBalance = round2(
        Number(subAccount.realBalance) + netAmount,
      );

      await subAccountRepo.save(subAccount);
      const savedBox = await boxRepo.save(box);

      if (netAmount > 0) {
        const txRepo = manager.getRepository(Transaction);
        const tx = txRepo.create({
          amount: netAmount,
          type: TransactionType.INCOME,
          isCreditCard: false,
          concept: `Retiro de KyroBox: ${savedBox.name}`.slice(0, 64),
          description: isEarlyWithdrawal
              ? `Retiro anticipado de ${savedBox.name} (penalización 10%: -$${penaltyAmount.toFixed(2)} MXN)`
              : `Retiro desde ${savedBox.name}`,
          transactionDate: new Date(),
          cardLabel: 'KyroBox',
          destinationLabel: subAccount.name,
          subAccount,
        });
        await txRepo.save(tx);
      }
      await syncUserCardsFromSubAccounts(manager, userId);

      return {
        message: isEarlyWithdrawal
          ? `Retiro anticipado completado con penalización del 10% (-$${penaltyAmount.toFixed(2)}). Abonado: $${netAmount.toFixed(2)} MXN a ${subAccount.name}.`
          : `Retiro de $${netAmount.toFixed(2)} MXN abonado a ${subAccount.name}.`,
        isEarlyWithdrawal,
        requestedAmount: amount,
        penaltyAmount,
        netAmount,
        box: this.enrichBox(savedBox),
        subAccount,
      };
    });
  }

  async freeze(id: string, dto: FreezeKyroBoxDto, userId: string) {
    const box = await this.kyroBoxRepository.findOne({
      where: { id, user: { id: userId } },
    });
    if (!box) {
      throw new NotFoundException('KyroBox no encontrada');
    }

    const now = new Date();
    if (box.frozenUntil && now < new Date(box.frozenUntil)) {
      throw new BadRequestException(
        'Esta KyroBox ya se encuentra congelada hasta la fecha de vencimiento actual',
      );
    }

    if (round2(Number(box.balance)) <= 0) {
      throw new BadRequestException(
        'Deposita saldo en la caja antes de congelarla a plazo fijo',
      );
    }

    box.freezeMonths = dto.freezeMonths;
    box.frozenUntil = addMonths(now, dto.freezeMonths);
    box.annualRate = this.getEffectiveRate(box.type, dto.freezeMonths);
    if (!box.investedAt) {
      box.investedAt = now;
    }

    const saved = await this.kyroBoxRepository.save(box);
    return {
      message: `${saved.name} congelada por ${dto.freezeMonths} meses con tasa anual de ${saved.annualRate}%`,
      box: this.enrichBox(saved),
    };
  }

  async remove(id: string, userId: string) {
    const box = await this.kyroBoxRepository.findOne({
      where: { id, user: { id: userId } },
    });
    if (!box) {
      throw new NotFoundException('KyroBox no encontrada');
    }

    if (box.type === KyroBoxType.TURBO) {
      throw new BadRequestException(
        'BoxTurbo está activa por defecto y no puede eliminarse',
      );
    }

    if (round2(Number(box.balance)) > 0) {
      throw new BadRequestException(
        'Debes retirar todo el saldo de la KyroBox antes de eliminarla',
      );
    }

    await this.kyroBoxRepository.softRemove(box);
    return { message: `KyroBox "${box.name}" eliminada correctamente` };
  }
}
