import { EntityManager } from 'typeorm';
import { Card, CardCategory } from '../entities/card.entity';
import { SubAccount } from '../../sub-accounts/entities/sub-account.entity';
import { round2 } from '../../common/utils/number.utils';

export interface UserBalancesSnapshot {
    totalRealBalance: number;
    totalCreditDebt: number;
    totalAppBalance: number;
    subAccountCount: number;
}
//recalculamos los totales globales desde subaccounts
//y sincronizamos los saldos almacenados en las tarjetas de debito y credito
export async function syncUserCardsFromSubAccounts(
    manager: EntityManager,
    userId: string,
): Promise<UserBalancesSnapshot> {
    const subAccounts = await manager.getRepository(SubAccount).find({
        where: { user: { id: userId } },
    });

    const totalRealBalance = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.realBalance), 0),
    );
    const totalCreditDebt = round2(
        subAccounts.reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
    );
    //formula original de total app = disponible real + credito
    const totalAppBalance = round2(totalRealBalance + totalCreditDebt);

    const cardRepo = manager.getRepository(Card);
    const cards = await cardRepo.find({
        where: { user: { id: userId } },
    });

    for (const card of cards) {
        if (
            card.category === CardCategory.DEBIT &&
            round2(Number(card.balance)) !== totalAppBalance
        ) {
            card.balance = totalAppBalance;
            await cardRepo.save(card);
        } else if (
            card.category === CardCategory.CREDIT &&
            round2(Number(card.usedBalance)) !== totalCreditDebt
        ) {
            card.usedBalance = totalCreditDebt;
            await cardRepo.save(card);
        }
    }

    return {
        totalRealBalance,
        totalCreditDebt,
        totalAppBalance,
        subAccountCount: subAccounts.length,
    };
}