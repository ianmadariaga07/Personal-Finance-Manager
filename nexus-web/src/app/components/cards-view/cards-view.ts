import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormsModule,
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import {
  CREDIT_TIER_OPTIONS,
  Card,
  CardsSummary,
  CreditCardTier,
  formatCardNumber,
  getCreditTierMeta,
} from '../../interfaces/card.interface';
import { SubAccount } from '../../interfaces/sub-account.interface';
import { CardService } from '../../services/card';
import { SubAccountService } from '../../services/sub-account';
import { CardDetailsModal } from '../card-details-modal/card-details-modal';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

type NewProductTab = 'credit' | 'subaccount';

@Component({
  selector: 'app-cards-view',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    Dialog,
    CardDetailsModal,
    CurrencyFormatDirective,
  ],
  templateUrl: './cards-view.html',
})
export class CardsView implements OnInit {
  @Input() openNewCardOnInit = false;
  @Output() cardsChanged = new EventEmitter<void>();

  private cardService = inject(CardService);
  private subAccountService = inject(SubAccountService);
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);

  public readonly creditTierOptions = CREDIT_TIER_OPTIONS;

  public debitCard = signal<Card | null>(null);
  public creditCard = signal<Card | null>(null);
  public subAccounts = signal<SubAccount[]>([]);
  public summary = signal<CardsSummary>({
    debitBalance: 0,
    totalRealBalance: 0,
    subAccountCount: 0,
    virtualCount: 0,
    totalVirtualBalance: 0,
    creditLimit: 0,
    creditUsed: 0,
    creditAvailable: 0,
  });

  public totalRealBalance = computed(() =>
    this.subAccounts().reduce((acc, s) => acc + Number(s.realBalance), 0),
  );

  public totalCreditDebt = computed(() =>
    this.subAccounts().reduce((acc, s) => acc + Number(s.creditCardDebt), 0),
  );

  public totalAppBalance = computed(
    () => this.totalRealBalance() + this.totalCreditDebt(),
  );

  public isLoading = signal(false);
  public isSubmitting = signal(false);

  // Modal de detalles de tarjeta (Débito / Crédito)
  public detailsModalVisible = signal(false);
  public selectedCard = signal<Card | null>(null);

  // Modal de alta (Tarjeta de Crédito o Nueva Subcuenta)
  public newCardModalVisible = signal(false);
  public newCardTab = signal<NewProductTab>('credit');
  public selectedCreditTier = signal<CreditCardTier>('KyroRed');
  public requestedCreditLimit = signal<number>(15000);

  // Modal de confirmación para eliminar subcuenta
  public deleteSubAccountModalVisible = signal(false);
  public subAccountToDelete = signal<SubAccount | null>(null);
  public deleteMode = signal<'transfer' | 'discard'>('transfer');
  public deleteTargetSubAccountId = signal<string>('');
  public otherSubAccounts = computed(() => {
    const current = this.subAccountToDelete();
    return this.subAccounts().filter((s) => s.id !== current?.id);
  });
  // Modal para renombrar subcuenta
  public editSubAccountModalVisible = signal(false);
  public subAccountToEdit = signal<SubAccount | null>(null);
  public editSubAccountName = signal('');

  public subAccountForm = this.fb.group({
    name: this.fb.nonNullable.control('', [
      Validators.required,
      Validators.minLength(2),
      Validators.maxLength(40),
    ]),
    realBalance: this.fb.control<number | null>(null, [Validators.min(0)]),
  });

  ngOnInit() {
    this.loadData();
    if (this.openNewCardOnInit) {
      this.openNewCardModal('credit');
    }
  }

  public loadData() {
    this.isLoading.set(true);
    this.cardService.getAll().subscribe({
      next: (res) => {
        this.debitCard.set(res.debitCard);
        this.creditCard.set(res.creditCard);
        this.summary.set(res.summary);
        this.isLoading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.isLoading.set(false);
        this.showError('Error al cargar tarjetas', err);
      },
    });

    this.subAccountService.getAllSubAccounts().subscribe({
      next: (accounts) => {
        this.subAccounts.set(accounts);
      },
      error: (err: HttpErrorResponse) => {
        this.showError('Error al cargar subcuentas', err);
      },
    });
  }

  public formatMaskedNumber(num: string): string {
    return formatCardNumber(num, true);
  }

  public getCreditTierStyle(card: Card) {
    return getCreditTierMeta(card.tier);
  }

  public getSelectedTierMax(): number {
    return getCreditTierMeta(this.selectedCreditTier()).maxLimit;
  }

  public getMinCreditLimit(): number {
    return Math.max(500, Math.ceil(this.totalCreditDebt() || 0));
  }

  public getCreditUsagePercent(card: Card): number {
    if (!card.creditLimit || card.creditLimit <= 0) return 0;
    return Math.min(
      100,
      Math.round((this.totalCreditDebt() / card.creditLimit) * 100),
    );
  }

  public openDetails(card: Card) {
    this.selectedCard.set(card);
    this.detailsModalVisible.set(true);
  }

  public onCardDetailsUpdated(updated: Card) {
    this.selectedCard.set(updated);
    this.loadData();
    this.cardsChanged.emit();
  }

  public openNewCardModal(initialTab: NewProductTab = 'credit') {
    this.newCardTab.set(initialTab);
    const currentCredit = this.creditCard();
    if (currentCredit && currentCredit.category === 'CREDIT') {
      const tier = currentCredit.tier as CreditCardTier;
      this.selectedCreditTier.set(tier);
      this.requestedCreditLimit.set(currentCredit.creditLimit);
    } else {
      this.selectedCreditTier.set('KyroRed');
      this.requestedCreditLimit.set(Math.max(15000, this.getMinCreditLimit()));
    }
    this.subAccountForm.reset({ name: '', realBalance: null });
    this.newCardModalVisible.set(true);
  }

  public chooseCreditTier(tier: CreditCardTier) {
    this.selectedCreditTier.set(tier);
    const max = getCreditTierMeta(tier).maxLimit;
    const min = this.getMinCreditLimit();
    const suggested = Math.min(max, Math.max(min, Math.round(max * 0.5)));
    this.requestedCreditLimit.set(suggested);
  }

  public onCreditLimitChange(val: number | string | null) {
    const parsed = parseAmount(val);
    this.requestedCreditLimit.set(parsed !== null ? parsed : 0);
  }

  public submitCreditCard() {
    if (this.isSubmitting()) return;
    const tier = this.selectedCreditTier();
    const max = this.getSelectedTierMax();
    const min = this.getMinCreditLimit();
    const limit = Math.round(Number(this.requestedCreditLimit()) * 100) / 100;

    if (!Number.isFinite(limit) || limit < min) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Límite insuficiente',
        detail: `El límite debe ser al menos $${min.toLocaleString('es-MX')} MXN.`,
      });
      return;
    }

    if (limit > max) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Tope excedido',
        detail: `${tier} permite máximo $${max.toLocaleString('es-MX')} MXN.`,
      });
      return;
    }

    this.isSubmitting.set(true);
    this.cardService.createCreditCard({ tier, creditLimit: limit }).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.newCardModalVisible.set(false);
        this.loadData();
        this.cardsChanged.emit();
        this.messageService.add({
          severity: 'success',
          summary: 'Tarjeta de Crédito lista',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('Error al tramitar tarjeta de crédito', err);
      },
    });
  }

  public submitSubAccount() {
    if (this.isSubmitting()) return;
    if (this.subAccountForm.invalid) {
      this.subAccountForm.markAllAsTouched();
      return;
    }

    const raw = this.subAccountForm.getRawValue();
    const name = raw.name.trim();
    const realBalance =
      Math.round((parseAmount(raw.realBalance) ?? 0) * 100) / 100;

    if (name.length < 2) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Nombre requerido',
        detail: 'El nombre de la subcuenta debe tener al menos 2 caracteres.',
      });
      return;
    }

    if (!Number.isFinite(realBalance) || realBalance < 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Monto inválido',
        detail: 'El saldo inicial debe ser mayor o igual a $0.00.',
      });
      return;
    }

    this.isSubmitting.set(true);
    this.subAccountService
      .createSubAccount({ name, realBalance, creditCardDebt: 0 })
      .subscribe({
        next: (created) => {
          this.isSubmitting.set(false);
          this.newCardModalVisible.set(false);
          this.loadData();
          this.cardsChanged.emit();
          this.messageService.add({
            severity: 'success',
            summary: 'Subcuenta creada',
            detail:
              realBalance > 0
                ? `"${created.name}" registrada con saldo inicial de $${realBalance.toFixed(2)} MXN.`
                : `"${created.name}" creada en $0.00 MXN.`,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          this.showError('Error al crear subcuenta', err);
        },
      });
  }

  public openEditSubAccount(account: SubAccount, event: Event) {
    event.stopPropagation();
    this.subAccountToEdit.set(account);
    this.editSubAccountName.set(account.name ?? '');
    this.editSubAccountModalVisible.set(true);
  }

  public submitEditSubAccount() {
    const account = this.subAccountToEdit();
    if (!account?.id || this.isSubmitting()) return;

    const name = this.editSubAccountName().trim();
    if (name.length < 2 || name.length > 40) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Nombre inválido',
        detail: 'El nombre de la subcuenta debe tener entre 2 y 40 caracteres.',
      });
      return;
    }

    this.isSubmitting.set(true);
    this.subAccountService.updateSubAccount(account.id, { name }).subscribe({
      next: (updated) => {
        this.isSubmitting.set(false);
        this.editSubAccountModalVisible.set(false);
        this.subAccountToEdit.set(null);
        this.loadData();
        this.cardsChanged.emit();
        this.messageService.add({
          severity: 'success',
          summary: 'Subcuenta actualizada',
          detail: `Nombre actualizado a "${updated.name}".`,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('No se pudo renombrar la subcuenta', err);
      },
    });
  }

  public requestDeleteSubAccount(account: SubAccount, event: Event) {
    event.stopPropagation();
    this.subAccountToDelete.set(account);
    const others = this.subAccounts().filter((s) => s.id !== account.id);
    this.deleteMode.set('transfer');
    this.deleteTargetSubAccountId.set(others[0]?.id ?? '');
    this.deleteSubAccountModalVisible.set(true);
  }

  public setDeleteMode(mode: 'transfer' | 'discard') {
    const acc = this.subAccountToDelete();
    if (mode === 'discard' && acc && Number(acc.creditCardDebt) > 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Deuda activa en crédito',
        detail:
          'No puedes descartar una subcuenta con deuda pendiente. Transfiérela a otra subcuenta o liquídala primero.',
      });
      return;
    }
    this.deleteMode.set(mode);
  }

  public confirmDeleteSubAccount() {
    const account = this.subAccountToDelete();
    if (!account?.id || this.isSubmitting()) return;

    const mode = this.deleteMode();
    const targetId =
      mode === 'transfer' ? this.deleteTargetSubAccountId().trim() : undefined;

    if (mode === 'transfer' && !targetId) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Selecciona un destino',
        detail: 'Elige la subcuenta que recibirá el saldo y el historial.',
      });
      return;
    }

    if (mode === 'discard' && Number(account.creditCardDebt) > 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Deuda activa en crédito',
        detail:
          'Transfiere esta subcuenta a otra o liquida su deuda antes de descartarla.',
      });
      return;
    }

    this.isSubmitting.set(true);
    this.subAccountService.deleteSubAccount(account.id, targetId).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.deleteSubAccountModalVisible.set(false);
        this.subAccountToDelete.set(null);
        this.loadData();
        this.cardsChanged.emit();
        this.messageService.add({
          severity: 'success',
          summary: 'Subcuenta eliminada',
          detail:
            res?.message || `"${account.name}" eliminada y totales actualizados.`,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('No se pudo eliminar la subcuenta', err);
      },
    });
  }

  private showError(summary: string, err: HttpErrorResponse) {
    this.messageService.add({
      severity: 'error',
      summary,
      detail: extractBackendError(err, 'Error inesperado.'),
    });
  }
}
