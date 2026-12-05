import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { UpdateTransactionDto } from './dto/update-transaction.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Transaction, TransactionType } from './entities/transaction.entity';
import { SubAccount } from '../sub-accounts/entities/sub-account.entity';
import { Card, CardCategory } from '../cards/entities/card.entity';
import { User } from '../users/entities/user.entity';
import { MailService } from '../mail/mail.service';
import type { TransactionTypeValue } from '../mail/mail.templates';
import { round2 } from '../common/utils/number.utils';

@Injectable()
export class TransactionsService {
  private readonly logger = new Logger('TransactionsService');

  constructor(
    @InjectRepository(SubAccount)
    private readonly subAccountRepository: Repository<SubAccount>,
    @InjectRepository(Transaction)
    private readonly transactionRepository: Repository<Transaction>,
    @InjectRepository(Card)
    private readonly cardRepository: Repository<Card>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly mailService: MailService,
  ) {}

  private async resolveUserSubAccounts(
    manager: EntityManager,
    userId: string,
    preferredSubAccountId?: string,
  ): Promise<{ primary: SubAccount; all: SubAccount[] }> {
    const subRepo = manager.getRepository(SubAccount);
    let all = await subRepo.find({
      where: { user: { id: userId } },
      relations: ['user'],
      order: { createdAt: 'ASC' },
    });

    if (all.length === 0) {
      const owner = await manager.getRepository(User).findOneBy({ id: userId });
      if (!owner) {
        throw new NotFoundException('Usuario no encontrado');
      }
      const cardRepo = manager.getRepository(Card);
      const debitCard = await cardRepo.findOne({
        where: { user: { id: userId }, category: CardCategory.DEBIT },
      });
      const creditCard = await cardRepo.findOne({
        where: { user: { id: userId }, category: CardCategory.CREDIT },
      });

      const created = subRepo.create({
        name: 'Cuenta Principal',
        realBalance: debitCard ? round2(Number(debitCard.balance)) : 0,
        creditCardDebt: creditCard ? round2(Number(creditCard.usedBalance)) : 0,
        user: owner,
      });
      const saved = await subRepo.save(created);
      saved.user = owner;
      all = [saved];
    }

    if (preferredSubAccountId) {
      const found = all.find((s) => s.id === preferredSubAccountId);
      if (found) {
        return { primary: found, all };
      }
    }

    return { primary: all[0], all };
  }

  private async deductFromDebitPool(
    manager: EntityManager,
    subAccounts: SubAccount[],
    amount: number,
  ): Promise<number> {
    const subRepo = manager.getRepository(SubAccount);
    const totalAvailable = round2(
      subAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
    );
    if (totalAvailable < amount) {
      throw new BadRequestException(
        `Saldo insuficiente en la cuenta de débito. Disponible: $${totalAvailable.toFixed(2)} MXN`,
      );
    }

    let remaining = amount;
    const ordered = [...subAccounts].sort(
      (a, b) => Number(b.realBalance) - Number(a.realBalance),
    );
    for (const sub of ordered) {
      if (remaining <= 0) break;
      const avail = round2(Number(sub.realBalance));
      if (avail <= 0) continue;
      const take = round2(Math.min(avail, remaining));
      sub.realBalance = round2(avail - take);
      remaining = round2(remaining - take);
      await subRepo.save(sub);
    }

    return round2(totalAvailable - amount);
  }

  private async reduceCreditDebtPool(
    manager: EntityManager,
    subAccounts: SubAccount[],
    amount: number,
  ): Promise<number> {
    const subRepo = manager.getRepository(SubAccount);
    let remaining = amount;
    const ordered = [...subAccounts].sort(
      (a, b) => Number(b.creditCardDebt) - Number(a.creditCardDebt),
    );
    for (const sub of ordered) {
      if (remaining <= 0) break;
      const debt = round2(Math.max(0, Number(sub.creditCardDebt)));
      if (debt <= 0) continue;
      const reduce = round2(Math.min(debt, remaining));
      sub.creditCardDebt = round2(debt - reduce);
      remaining = round2(remaining - reduce);
      await subRepo.save(sub);
    }
    return round2(
      subAccounts.reduce(
        (acc, s) => acc + Math.max(0, Number(s.creditCardDebt)),
        0,
      ),
    );
  }

  async create(createTransactionDto: CreateTransactionDto, userId: string) {
    const amount = round2(Number(createTransactionDto.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('El monto debe ser un número positivo mayor a 0');
    }

    const result = await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(Transaction);
      const subRepo = manager.getRepository(SubAccount);
      const cardRepo = manager.getRepository(Card);

      const { primary: subAccount, all: allSubAccounts } =
        await this.resolveUserSubAccounts(
          manager,
          userId,
          createTransactionDto.subAccountId,
        );

      // Flujo moderno basado en Card (Débito, Virtual o Crédito)
      if (createTransactionDto.cardId) {
        const card = await cardRepo.findOne({
          where: { id: createTransactionDto.cardId, user: { id: userId } },
        });
        if (!card) {
          throw new NotFoundException('La tarjeta seleccionada no existe');
        }

        let isCreditCard = false;

        if (card.category === CardCategory.DEBIT) {
          isCreditCard = false;
          if (createTransactionDto.type === TransactionType.EXPENSE) {
            const nextDebitBalance = await this.deductFromDebitPool(
              manager,
              allSubAccounts,
              amount,
            );
            card.balance = nextDebitBalance;
          } else if (createTransactionDto.type === TransactionType.INCOME) {
            const totalBefore = round2(
              allSubAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
            );
            subAccount.realBalance = round2(
              Number(subAccount.realBalance) + amount,
            );
            await subRepo.save(subAccount);
            card.balance = round2(totalBefore + amount);
          } else {
            throw new BadRequestException(
              'Tipo de transacción no soportado. Usa INCOME o EXPENSE.',
            );
          }
          await cardRepo.save(card);
        } else if (card.category === CardCategory.VIRTUAL) {
          isCreditCard = false;
          const currentVirtualBalance = round2(Number(card.balance));
          if (createTransactionDto.type === TransactionType.EXPENSE) {
            if (currentVirtualBalance < amount) {
              throw new BadRequestException(
                `Saldo insuficiente en ${card.productName}. Disponible: $${currentVirtualBalance.toFixed(2)} MXN`,
              );
            }
            card.balance = round2(currentVirtualBalance - amount);
          } else if (createTransactionDto.type === TransactionType.INCOME) {
            card.balance = round2(currentVirtualBalance + amount);
          } else {
            throw new BadRequestException(
              'Tipo de transacción no soportado. Usa INCOME o EXPENSE.',
            );
          }
          await cardRepo.save(card);
        } else if (card.category === CardCategory.CREDIT) {
          isCreditCard = true;
          const totalCreditDebt = round2(
            allSubAccounts.reduce(
              (acc, s) => acc + Math.max(0, Number(s.creditCardDebt)),
              0,
            ),
          );
          const currentUsed = Math.max(
            round2(Number(card.usedBalance)),
            totalCreditDebt,
          );
          const creditLimit = round2(Number(card.creditLimit));

          if (createTransactionDto.type === TransactionType.EXPENSE) {
            const nextUsed = round2(currentUsed + amount);
            if (nextUsed > creditLimit) {
              const availableCredit = round2(
                Math.max(0, creditLimit - currentUsed),
              );
              throw new BadRequestException(
                `Crédito disponible insuficiente en ${card.productName}. Disponible: $${availableCredit.toFixed(2)} MXN`,
              );
            }
            card.usedBalance = nextUsed;
            subAccount.creditCardDebt = round2(
              Number(subAccount.creditCardDebt) + amount,
            );
            await subRepo.save(subAccount);
          } else if (createTransactionDto.type === TransactionType.INCOME) {
            // Abono / pago a tarjeta de crédito: reduce saldo utilizado sin bajar de 0
            const nextUsed = round2(Math.max(0, currentUsed - amount));
            card.usedBalance = nextUsed;
            await this.reduceCreditDebtPool(manager, allSubAccounts, amount);
          } else {
            throw new BadRequestException(
              'Tipo de transacción no soportado. Usa INCOME o EXPENSE.',
            );
          }
          await cardRepo.save(card);
        }

        const transaction = txRepo.create({
          amount,
          type: createTransactionDto.type,
          isCreditCard,
          concept: createTransactionDto.concept.trim(),
          description: createTransactionDto.description?.trim() || undefined,
          transactionDate: createTransactionDto.transactionDate
            ? new Date(createTransactionDto.transactionDate)
            : new Date(),
          cardId: card.id,
          cardLabel: card.productName,
          destinationAccount:
            createTransactionDto.destinationAccount?.trim() || null,
          destinationLabel:
            createTransactionDto.destinationLabel?.trim() || null,
          subAccount,
        });

        const saved = await txRepo.save(transaction);
        return {
          transaction: saved,
          owner: subAccount.user,
          accountLabel: card.productName,
        };
      }

      // Flujo legacy compatible sin cardId
      const transaction = txRepo.create({
        ...createTransactionDto,
        amount,
        subAccount,
      });

      this.logicaSaldos(transaction, subAccount, amount);
      await subRepo.save(subAccount);
      const saved = await txRepo.save(transaction);
      return {
        transaction: saved,
        owner: subAccount.user,
        accountLabel: subAccount.name,
      };
    });

    // NOTIFICACION POR CORREO EN SEGUNDO PLANO (sin await para responder de inmediato)
    const owner = result.owner;
    if (owner?.email) {
      void this.mailService
        .sendTransactionAlert({
          to: owner.email,
          recipientName: owner.name || owner.email,
          amount,
          type: result.transaction.type as TransactionTypeValue,
          concept: result.transaction.concept,
          description: result.transaction.description,
          subAccountName: result.accountLabel,
          transactionDate: result.transaction.transactionDate ?? new Date(),
          isCreditCard: result.transaction.isCreditCard,
        })
        .catch((error: unknown) => {
          this.logger.error(
            `No se pudo enviar la alerta de movimiento de la transacción ${result.transaction.id}`,
            error instanceof Error ? error.stack : String(error),
          );
        });
    }

    return result.transaction;
  }

  async findAll(user: string) {
    return await this.transactionRepository.find({
      where: {
        subAccount: {
          user: {
            id: user,
          },
        },
      },
      relations: ['subAccount'],
      order: {
        transactionDate: 'DESC',
      },
    });
  }

  async findOne(id: string, userId: string) {
    const transaction = await this.transactionRepository.findOne({
      where: {
        id: id,
        subAccount: {
          user: {
            id: userId,
          },
        },
      },
      relations: ['subAccount'],
    });
    if (!transaction) {
      throw new NotFoundException('No se ha encontrado la transaccion');
    }
    return transaction;
  }

  async update(
    id: string,
    updateTransactionDto: UpdateTransactionDto,
    userId: string,
  ) {
    const transaction = await this.findOne(id, userId);
    const subAccount = transaction.subAccount;

    if (!subAccount)
      throw new NotFoundException('No se ha encontrado la subcuenta');

    this.limpiezaLogicaSaldos(transaction, subAccount);
    const updateTransaction = Object.assign(transaction, updateTransactionDto);
    const updateAmount = Number(transaction.amount);

    if (
      updateTransactionDto.subAccountId &&
      updateTransactionDto.subAccountId !== subAccount.id
    ) {
      const updatedSubAccount = await this.subAccountRepository.findOne({
        where: { id: updateTransactionDto.subAccountId, user: { id: userId } },
      });

      if (!updatedSubAccount)
        throw new NotFoundException(
          'La nueva subcuenta seleccionada no existe',
        );

      updateTransaction.subAccount = updatedSubAccount;
      this.logicaSaldos(updateTransaction, updatedSubAccount, updateAmount);
      await this.subAccountRepository.save(subAccount);
      await this.subAccountRepository.save(updatedSubAccount);
    } else {
      this.logicaSaldos(updateTransaction, subAccount, updateAmount);
      await this.subAccountRepository.save(subAccount);
    }

    return await this.transactionRepository.save(updateTransaction);
  }

  async remove(id: string, userId: string) {
    return await this.dataSource.transaction(async (manager) => {
      const txRepo = manager.getRepository(Transaction);
      const subRepo = manager.getRepository(SubAccount);
      const cardRepo = manager.getRepository(Card);

      const transaction = await txRepo.findOne({
        where: {
          id,
          subAccount: { user: { id: userId } },
        },
        relations: ['subAccount'],
      });
      if (!transaction) {
        throw new NotFoundException('No se ha encontrado la transaccion');
      }

      const subAccount = transaction.subAccount;
      const amount = round2(Number(transaction.amount));

      if (transaction.cardId) {
        const card = await cardRepo.findOne({
          where: { id: transaction.cardId, user: { id: userId } },
        });
        if (card) {
          if (card.category === CardCategory.VIRTUAL) {
            if (transaction.type === TransactionType.EXPENSE) {
              card.balance = round2(Number(card.balance) + amount);
            } else if (transaction.type === TransactionType.INCOME) {
              card.balance = round2(Math.max(0, Number(card.balance) - amount));
            }
            await cardRepo.save(card);
          } else if (card.category === CardCategory.DEBIT) {
            if (transaction.type === TransactionType.EXPENSE) {
              subAccount.realBalance = round2(
                Number(subAccount.realBalance) + amount,
              );
              card.balance = round2(Number(card.balance) + amount);
            } else if (transaction.type === TransactionType.INCOME) {
              subAccount.realBalance = round2(
                Number(subAccount.realBalance) - amount,
              );
              card.balance = round2(Number(card.balance) - amount);
            }
            await subRepo.save(subAccount);
            await cardRepo.save(card);
          } else if (card.category === CardCategory.CREDIT) {
            if (transaction.type === TransactionType.EXPENSE) {
              subAccount.creditCardDebt = round2(
                Math.max(0, Number(subAccount.creditCardDebt) - amount),
              );
              card.usedBalance = round2(
                Math.max(0, Number(card.usedBalance) - amount),
              );
            } else if (transaction.type === TransactionType.INCOME) {
              subAccount.creditCardDebt = round2(
                Number(subAccount.creditCardDebt) + amount,
              );
              card.usedBalance = round2(Number(card.usedBalance) + amount);
            }
            await subRepo.save(subAccount);
            await cardRepo.save(card);
          }
        }
      } else {
        this.limpiezaLogicaSaldos(transaction, subAccount);
        await subRepo.save(subAccount);
      }

      await txRepo.softRemove(transaction);
      return { message: 'Transacción anulada correctamente' };
    });
  }

  logicaSaldos(
    transaction: Transaction,
    subAccount: SubAccount,
    amount: number,
  ) {
    const currentRealBalance = Number(subAccount.realBalance);
    const currentCreditCardDebt = Number(subAccount.creditCardDebt);

    if (transaction.type === TransactionType.INCOME) {
      subAccount.realBalance = currentRealBalance + amount;
    } else if (transaction.type === TransactionType.EXPENSE) {
      if (transaction.isCreditCard) {
        subAccount.realBalance = currentRealBalance - amount;
        subAccount.creditCardDebt = currentCreditCardDebt + amount;
      } else {
        subAccount.realBalance = currentRealBalance - amount;
      }
    } else if (transaction.type === TransactionType.PAYMENT) {
      subAccount.creditCardDebt = currentCreditCardDebt - amount;
    } else {
      throw new NotFoundException(
        'No se ha realizado la transaccion. Intente de nuevo',
      );
    }
  }

  limpiezaLogicaSaldos(transaction: Transaction, subAccount: SubAccount) {
    const amount = Number(transaction.amount);
    const currentRealBalance = Number(subAccount.realBalance);
    const currentCreditCardDebt = Number(subAccount.creditCardDebt);

    if (transaction.type === TransactionType.INCOME) {
      subAccount.realBalance = currentRealBalance - amount;
    } else if (transaction.type === TransactionType.EXPENSE) {
      if (transaction.isCreditCard) {
        subAccount.realBalance = currentRealBalance + amount;
        subAccount.creditCardDebt = currentCreditCardDebt - amount;
      } else {
        subAccount.realBalance = currentRealBalance + amount;
      }
    } else if (transaction.type === TransactionType.PAYMENT) {
      subAccount.creditCardDebt = currentCreditCardDebt + amount;
    } else {
      throw new NotFoundException(
        'No se ha realizado la transaccion. Intente de nuevo',
      );
    }
  }
}
