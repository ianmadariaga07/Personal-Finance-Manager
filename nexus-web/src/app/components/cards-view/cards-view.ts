import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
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
import { CardService } from '../../services/card';
import { CardDetailsModal } from '../card-details-modal/card-details-modal';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

type NewCardTab = 'credit' | 'virtual';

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
  private fb = inject(FormBuilder);
  private messageService = inject(MessageService);

  public readonly creditTierOptions = CREDIT_TIER_OPTIONS;

  public debitCard = signal<Card | null>(null);
  public creditCard = signal<Card | null>(null);
  public virtualCards = signal<Card[]>([]);
  public summary = signal<CardsSummary>({
    debitBalance: 0,
    virtualCount: 0,
    totalVirtualBalance: 0,
    creditLimit: 0,
    creditUsed: 0,
    creditAvailable: 0,
  });

  public isLoading = signal(false);
  public isSubmitting = signal(false);

  // Details modal
  public detailsModalVisible = signal(false);
  public selectedCard = signal<Card | null>(null);

  // New card modal
  public newCardModalVisible = signal(false);
  public newCardTab = signal<NewCardTab>('credit');
  public selectedCreditTier = signal<CreditCardTier>('KyroRed');
  public requestedCreditLimit = signal<number>(15000);

  // Delete virtual card confirm modal
  public deleteVirtualModalVisible = signal(false);
  public virtualCardToDelete = signal<Card | null>(null);

  public virtualForm = this.fb.group({
    productName: this.fb.nonNullable.control('', [Validators.required, Validators.maxLength(80)]),
    initialAmount: this.fb.control<number | null>(null, [Validators.min(0)]),
  });

  ngOnInit() {
    this.loadCards();
    if (this.openNewCardOnInit) {
      this.openNewCardModal('credit');
    }
  }

  public loadCards() {
    this.isLoading.set(true);
    this.cardService.getAll().subscribe({
      next: (res) => {
        this.debitCard.set(res.debitCard);
        this.creditCard.set(res.creditCard);
        this.virtualCards.set(res.virtualCards);
        this.summary.set(res.summary);
        this.isLoading.set(false);
      },
      error: (err: HttpErrorResponse) => {
        this.isLoading.set(false);
        this.showError('Error al cargar tarjetas', err);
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
    return Math.max(500, Math.ceil(this.summary().creditUsed || 0));
  }

  public getCreditUsagePercent(card: Card): number {
    if (!card.creditLimit || card.creditLimit <= 0) return 0;
    return Math.min(100, Math.round((card.usedBalance / card.creditLimit) * 100));
  }

  public openDetails(card: Card) {
    this.selectedCard.set(card);
    this.detailsModalVisible.set(true);
  }

  public onCardDetailsUpdated(updated: Card) {
    this.selectedCard.set(updated);
    this.loadCards();
    this.cardsChanged.emit();
  }

  public openNewCardModal(initialTab: NewCardTab = 'credit') {
    this.newCardTab.set(initialTab);
    const currentCredit = this.creditCard();
    if (currentCredit && currentCredit.category === 'CREDIT') {
      const tier = currentCredit.tier as CreditCardTier;
      this.selectedCreditTier.set(tier);
      this.requestedCreditLimit.set(currentCredit.creditLimit);
    } else {
      this.selectedCreditTier.set('KyroRed');
      this.requestedCreditLimit.set(
        Math.max(15000, this.getMinCreditLimit()),
      );
    }
    this.virtualForm.reset({ productName: '', initialAmount: null });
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
    if (parsed !== null) {
      this.requestedCreditLimit.set(parsed);
    } else {
      this.requestedCreditLimit.set(0);
    }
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
    this.cardService
      .createCreditCard({ tier, creditLimit: limit })
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.newCardModalVisible.set(false);
          this.loadCards();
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

  public fillMaxVirtualAmount() {
    const avail = Math.max(0, Math.round(this.summary().debitBalance * 100) / 100);
    this.virtualForm.controls.initialAmount.setValue(avail);
  }

  public submitVirtualCard() {
    if (this.isSubmitting()) return;
    if (this.virtualForm.invalid) {
      this.virtualForm.markAllAsTouched();
      return;
    }

    const raw = this.virtualForm.getRawValue();
    const productName = raw.productName.trim();
    const initialAmount = Math.round((parseAmount(raw.initialAmount) ?? 0) * 100) / 100;

    if (!productName) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Nombre requerido',
        detail: 'Asigna un nombre personalizado a tu tarjeta virtual.',
      });
      return;
    }

    if (!Number.isFinite(initialAmount) || initialAmount < 0) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Monto inválido',
        detail: 'El monto inicial debe ser mayor o igual a $0.',
      });
      return;
    }

    if (initialAmount > this.summary().debitBalance) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Fondos insuficientes',
        detail: `Tu cuenta de débito tiene disponible $${this.summary().debitBalance.toFixed(2)} MXN.`,
      });
      return;
    }

    this.isSubmitting.set(true);
    this.cardService
      .createVirtualCard({ productName, initialAmount })
      .subscribe({
        next: (res) => {
          this.isSubmitting.set(false);
          this.newCardModalVisible.set(false);
          this.loadCards();
          this.cardsChanged.emit();
          this.messageService.add({
            severity: 'success',
            summary: 'Tarjeta Virtual creada',
            detail: res.message,
          });
        },
        error: (err: HttpErrorResponse) => {
          this.isSubmitting.set(false);
          this.showError('Error al crear tarjeta virtual', err);
        },
      });
  }

  public requestDeleteVirtual(card: Card, event: Event) {
    event.stopPropagation();
    this.virtualCardToDelete.set(card);
    this.deleteVirtualModalVisible.set(true);
  }

  public confirmDeleteVirtual() {
    const card = this.virtualCardToDelete();
    if (!card || this.isSubmitting()) return;

    this.isSubmitting.set(true);
    this.cardService.deleteVirtualCard(card.id).subscribe({
      next: (res) => {
        this.isSubmitting.set(false);
        this.deleteVirtualModalVisible.set(false);
        this.virtualCardToDelete.set(null);
        this.loadCards();
        this.cardsChanged.emit();
        this.messageService.add({
          severity: 'success',
          summary: 'Tarjeta Virtual eliminada',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSubmitting.set(false);
        this.showError('Error al eliminar tarjeta virtual', err);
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
