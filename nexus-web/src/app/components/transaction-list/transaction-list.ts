import { Component, OnInit, signal, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { Analytics } from '../analytics/analytics';
import { FormsModule } from '@angular/forms';
import { Dialog } from 'primeng/dialog';

import {
  Transaction,
  TransactionType,
} from '../../interfaces/transaction.interface';
import { TransactionService } from '../../services/transaction';
import { SubAccount } from '../../interfaces/sub-account.interface';
import { SubAccountService } from '../../services/sub-account';
import { User } from '../../interfaces/user.interface';
import { UserService } from '../../services/user';
import { AuthService } from '../../services/auth';
import {
  Card,
  CardsSummary,
  formatCardNumber,
  getCreditTierMeta,
} from '../../interfaces/card.interface';
import { CardService } from '../../services/card';
import { KyroBox, KyroBoxSummary } from '../../interfaces/kyro-box.interface';
import { KyroBoxService } from '../../services/kyro-box';
import { ConfirmDeleteTransaction } from '../confirm-delete-transaction/confirm-delete-transaction';
import { TransactionModal } from '../transaction-modal/transaction-modal';
import { SettingsModal } from '../settings-modal/settings-modal';
import { KyroBoxes } from '../kyro-boxes/kyro-boxes';
import { CardsView } from '../cards-view/cards-view';
import { CardDetailsModal } from '../card-details-modal/card-details-modal';
import { KyroLogo } from '../kyro-logo/kyro-logo';
import { ReportService } from '../../services/report';
import { extractBackendError } from '../../utils/currency.utils';

import { TableModule } from 'primeng/table';
import { PrimeNG } from 'primeng/config';
import { MessageService } from 'primeng/api';

type NavSection = 'dashboard' | 'cards' | 'kyroboxes' | 'analytics' | 'calendar';
type CategoryFilter =
  | 'ALL'
  | 'INCOME'
  | 'DEBIT'
  | 'CREDIT'
  | 'PAYMENT'
  | 'KYROBOX'
  | 'P2P';
type PeriodFilter = 'ALL' | 'TODAY' | '7D' | 'MONTH';

@Component({
  selector: 'app-transaction-list',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TableModule,
    Dialog,
    ConfirmDeleteTransaction,
    TransactionModal,
    SettingsModal,
    KyroBoxes,
    CardsView,
    CardDetailsModal,
    KyroLogo,
    Analytics,
  ],
  providers: [],
  templateUrl: './transaction-list.html',
  styleUrl: './transaction-list.css',
})

export class TransactionList implements OnInit {
  public transactions = signal<Transaction[]>([]);
  public subAccounts = signal<SubAccount[]>([]);
  public currentUser = signal<User | null>(null);
  public activeSection = signal<NavSection>('dashboard');
  public isMobileMenuOpen = signal<boolean>(false);

  // Estado de Tarjetas (Débito y Crédito)
  public debitCard = signal<Card | null>(null);
  public creditCard = signal<Card | null>(null);
  public cardsSummary = signal<CardsSummary>({
    debitBalance: 0,
    totalRealBalance: 0,
    subAccountCount: 0,
    virtualCount: 0,
    totalVirtualBalance: 0,
    creditLimit: 0,
    creditUsed: 0,
    creditAvailable: 0,
  });
  public openNewCreditInCards = signal<boolean>(false);
  public isCardDetailsVisible = signal<boolean>(false);
  public selectedDashboardCard = signal<Card | null>(null);

  // Estado de KyroBoxes (para pestaña lateral y resumen en Analítica)
  public kyroBoxes = signal<KyroBox[]>([]);
  public kyroBoxesSummary = signal<KyroBoxSummary>({
    totalInvested: 0,
    totalEstimatedAnnualYield: 0,
    totalAccruedYield: 0,
    hasTurboBox: true,
    turboBalance: 0,
    turboMaxBalance: 25000,
    normalBoxCount: 0,
    maxNormalBoxes: 10,
  });

  public isTransactionVisible = signal<boolean>(false);
  public isTransactionDelete = signal<boolean>(false);
  public isSettingsVisible = signal<boolean>(false);
  public isTransactionEdit = signal<Transaction | null>(null);
  public idDelete: string = '';

  private messageService = inject(MessageService);
  private subAccountService = inject(SubAccountService);
  private transactionService = inject(TransactionService);
  private userService = inject(UserService);
  private authService = inject(AuthService);
  private cardService = inject(CardService);
  private kyroBoxService = inject(KyroBoxService);
  private reportService = inject(ReportService);
  private router = inject(Router);
  private primeng = inject(PrimeNG);
  protected readonly TransactionType = TransactionType;

  // Filtros, paginación y modal de detalle de la tabla
  public searchTerm = signal<string>('');
  public selectedSubAccountFilter = signal<string>('ALL');
  public selectedCategoryFilter = signal<CategoryFilter>('ALL');
  public selectedPeriodFilter = signal<PeriodFilter>('ALL');
  public rowsPerPage = signal<number>(10);
  public tableFirst = signal<number>(0);
  public isDetailModalVisible = signal<boolean>(false);
  public selectedTransactionDetail = signal<Transaction | null>(null);

  ngOnInit() {
    this.loadCurrentUser();
    this.loadCards();
    this.loadKyroBoxes();
    this.loadTransactions();
    this.loadSubAccounts();
    this.primeng.ripple.set(true);
  }

  public userDisplayName = computed(() => {
    const user = this.currentUser();
    if (!user) return 'Usuario Kyro';
    const full = `${user.name ?? ''} ${user.lastName ?? ''}`.trim();
    return full || user.nickname || user.email;
  });

  public userInitials = computed(() => {
    const user = this.currentUser();
    const first = (user?.name ?? 'K').trim().charAt(0).toUpperCase();
    const last = (user?.lastName ?? '').trim().charAt(0).toUpperCase();
    return `${first}${last}` || 'K';
  });

  // Total Real = suma del disponible libre de todas las subcuentas (puede ser negativo)
  public globalRealBalance = computed(() => {
    return this.subAccounts().reduce(
      (total, account) => total + Number(account.realBalance),
      0,
    );
  });

  // Deuda Total en Tarjeta de Crédito = suma de creditCardDebt de todas las subcuentas
  public globalCreditDebt = computed(() => {
    return this.subAccounts().reduce(
      (total, account) => total + Number(account.creditCardDebt),
      0,
    );
  });

  // Total App (Cuenta de Ahorro / Débito en banco) = Total Real + Deuda Crédito
  public globalTotalApp = computed(() => {
    return this.globalRealBalance() + this.globalCreditDebt();
  });

  public getCreditTierStyle(card: Card) {
    return getCreditTierMeta(card.tier);
  }

  public getCreditUsagePercent(card: Card): number {
    if (!card.creditLimit || card.creditLimit <= 0) return 0;
    return Math.min(
      100,
      Math.round((this.globalCreditDebt() / card.creditLimit) * 100),
    );
  }

  public formatMaskedCard(num?: string): string {
    return formatCardNumber(num ?? '', true);
  }

  public isKyroBoxTransaction(tx: Transaction): boolean {
    return tx.cardLabel === 'KyroBox';
  }

  public isP2PReceivedTransaction(tx: Transaction): boolean {
    return tx.cardLabel === 'Transferencia Kyro';
  }

  public isLockedTransaction(tx: Transaction): boolean {
    return this.isKyroBoxTransaction(tx) || this.isP2PReceivedTransaction(tx);
  }

  public hasActiveFilters = computed(() => {
    return (
      this.searchTerm().trim().length > 0 ||
      this.selectedSubAccountFilter() !== 'ALL' ||
      this.selectedCategoryFilter() !== 'ALL' ||
      this.selectedPeriodFilter() !== 'ALL'
    );
  });

  public filteredTransactions = computed(() => {
    const query = this.searchTerm().trim().toLowerCase();
    const subId = this.selectedSubAccountFilter();
    const category = this.selectedCategoryFilter();
    const period = this.selectedPeriodFilter();
    const now = new Date();

    return this.transactions().filter((tx) => {
      if (subId !== 'ALL' && tx.subAccount?.id !== subId) {
        return false;
      }

      if (category !== 'ALL') {
        const isBox = this.isKyroBoxTransaction(tx);
        const isP2P = this.isP2PReceivedTransaction(tx);
        if (category === 'KYROBOX' && !isBox) return false;
        if (category === 'P2P' && !isP2P) return false;
        if (
          category === 'INCOME' &&
          (tx.type !== TransactionType.INCOME || isBox || isP2P)
        ) {
          return false;
        }
        if (
          category === 'DEBIT' &&
          (tx.type !== TransactionType.EXPENSE || tx.isCreditCard || isBox)
        ) {
          return false;
        }
        if (
          category === 'CREDIT' &&
          (tx.type !== TransactionType.EXPENSE || !tx.isCreditCard || isBox)
        ) {
          return false;
        }
        if (category === 'PAYMENT' && tx.type !== TransactionType.PAYMENT) {
          return false;
        }
      }

      if (period !== 'ALL') {
        const txDate = new Date(tx.transactionDate);
        if (Number.isNaN(txDate.getTime())) return false;

        if (period === 'TODAY') {
          if (
            txDate.getFullYear() !== now.getFullYear() ||
            txDate.getMonth() !== now.getMonth() ||
            txDate.getDate() !== now.getDate()
          ) {
            return false;
          }
        } else if (period === '7D') {
          const sevenDaysAgo = new Date(now);
          sevenDaysAgo.setDate(now.getDate() - 7);
          sevenDaysAgo.setHours(0, 0, 0, 0);
          if (txDate < sevenDaysAgo) return false;
        } else if (period === 'MONTH') {
          if (
            txDate.getFullYear() !== now.getFullYear() ||
            txDate.getMonth() !== now.getMonth()
          ) {
            return false;
          }
        }
      }

      if (query) {
        const haystack = [
          tx.concept,
          tx.description,
          tx.subAccount?.name,
          tx.destinationLabel,
          tx.destinationAccount,
          tx.cardLabel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  });

  public filteredIncomeTotal = computed(() => {
    const includeKyroBox = this.selectedCategoryFilter() === 'KYROBOX';
    return this.filteredTransactions()
      .filter(
        (tx) =>
          tx.type === TransactionType.INCOME &&
          (includeKyroBox || !this.isKyroBoxTransaction(tx)),
      )
      .reduce((acc, tx) => acc + Number(tx.amount), 0);
  });

  public filteredExpenseTotal = computed(() => {
    const includeKyroBox = this.selectedCategoryFilter() === 'KYROBOX';
    return this.filteredTransactions()
      .filter(
        (tx) =>
          tx.type === TransactionType.EXPENSE &&
          (includeKyroBox || !this.isKyroBoxTransaction(tx)),
      )
      .reduce((acc, tx) => acc + Number(tx.amount), 0);
  });



  public resetTablePage() {
    this.tableFirst.set(0);
  }

  public clearTableFilters() {
    this.searchTerm.set('');
    this.selectedSubAccountFilter.set('ALL');
    this.selectedCategoryFilter.set('ALL');
    this.selectedPeriodFilter.set('ALL');
    this.tableFirst.set(0);
  }

  public onRowsPerPageChange(value: number | string) {
    const parsed = Number(value);
    if ([5, 10, 15, 25].includes(parsed)) {
      this.rowsPerPage.set(parsed);
      this.tableFirst.set(0);
    }
  }

  public openTransactionDetail(tx: Transaction) {
    this.selectedTransactionDetail.set(tx);
    this.isDetailModalVisible.set(true);
  }

  public closeTransactionDetail() {
    this.isDetailModalVisible.set(false);
    this.selectedTransactionDetail.set(null);
  }

  public selectSection(section: NavSection, openNewCredit = false) {
    this.openNewCreditInCards.set(openNewCredit);
    this.activeSection.set(section);
    this.isMobileMenuOpen.set(false);
    if (section === 'dashboard') {
      this.loadCards();
      this.loadSubAccounts();
      this.loadTransactions();
    }
  }

  public openDashboardCardDetails(card: Card | null) {
    if (!card) return;
    this.selectedDashboardCard.set(card);
    this.isCardDetailsVisible.set(true);
  }

  public onDashboardCardUpdated(updated: Card) {
    this.selectedDashboardCard.set(updated);
    this.loadCards();
  }

  public onCardsViewChanged() {
    this.loadCards();
    this.loadSubAccounts();
  }

  public onBoxesBalancesChanged() {
    this.loadSubAccounts();
    this.loadCards();
    this.loadKyroBoxes();
    this.loadTransactions();
  }

  public openSettings() {
    this.isMobileMenuOpen.set(false);
    this.isSettingsVisible.set(true);
  }

  public onUserUpdated(updated: User) {
    this.currentUser.set(updated);
    this.authService.currentUser.set(updated);
    this.loadCards();
  }

  public logout() {
    this.isSettingsVisible.set(false);
    this.authService.logout();
    this.router.navigate(['/login']);
  }

  public openNewTransaction() {
    this.isTransactionEdit.set(null);
    this.isTransactionVisible.set(true);
  }

  public onTransactionSaved() {
    this.loadTransactions();
    this.loadSubAccounts();
    this.loadCards();
  }

  public deleteTransaction(tx: Transaction) {
    if (this.isLockedTransaction(tx) || !tx.id) return;
    this.idDelete = tx.id;
    this.isTransactionDelete.set(true);
  }

  protected editTransaction(tx: Transaction) {
    if (this.isLockedTransaction(tx)) return;
    this.isTransactionEdit.set(tx);
    this.isTransactionVisible.set(true);
  }

  public executeDelete() {
    this.transactionService.removeTransaction(this.idDelete).subscribe({
      next: () => {
        this.messageService.add({
          severity: 'success',
          summary: 'Transacción Eliminada',
          detail: 'Saldos revertidos correctamente.',
        });
        this.loadTransactions();
        this.loadSubAccounts();
        this.loadCards();
      },
      error: (err) => {
        this.messageService.add({
          severity: 'error',
          summary: 'Fallo en la operación',
          detail: extractBackendError(err, 'No se pudo eliminar la transacción.'),
        });
      },
    });
  }

  public loadCurrentUser() {
    this.userService.getMe().subscribe({
      next: (user: User) => {
        this.currentUser.set(user);
        this.authService.currentUser.set(user);
      },
      error: () => {},
    });
  }

  public loadCards() {
    this.cardService.getAll().subscribe({
      next: (res) => {
        this.debitCard.set(res.debitCard);
        this.creditCard.set(res.creditCard);
        this.cardsSummary.set(res.summary);
        if (this.subAccounts().length === 0) {
          this.loadSubAccounts();
        }
      },
      error: () => {},
    });
  }

  public loadKyroBoxes() {
    this.kyroBoxService.getAll().subscribe({
      next: (res) => {
        this.kyroBoxes.set(res.boxes);
        this.kyroBoxesSummary.set(res.summary);
      },
      error: () => {},
    });
  }

  public loadTransactions() {
    this.transactionService.getAllTransactions().subscribe({
      next: (data: Transaction[]) => {
        this.transactions.set(data);
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Fallo en la operación',
          detail: 'No se pudieron cargar las transacciones.',
        });
      },
    });
  }

  public loadSubAccounts() {
    this.subAccountService.getAllSubAccounts().subscribe({
      next: (data: SubAccount[]) => {
        this.subAccounts.set(data);
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Fallo en la operación',
          detail: 'No se pudieron cargar las subcuentas.',
        });
      },
    });
  }

  public exportExcel() {
    this.reportService.downloadExcel().subscribe({
      next: (file: Blob) => {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'reporte-kyro.xlsx';
        link.click();
        URL.revokeObjectURL(url);
        this.messageService.add({
          severity: 'success',
          summary: 'Reporte generado',
          detail: 'Status: descargado',
        });
      },
      error: () => {
        this.messageService.add({
          severity: 'error',
          summary: 'Fallo en la operación',
          detail: 'No se pudo generar el reporte.',
        });
      },
    });
  }


}
