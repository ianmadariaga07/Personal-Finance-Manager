import {
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { Dialog } from 'primeng/dialog';
import { MessageService } from 'primeng/api';
import {
  Card,
  formatCardNumber,
  getCreditTierMeta,
} from '../../interfaces/card.interface';
import { CardService } from '../../services/card';
import { CurrencyFormatDirective } from '../../directives/currency-format.directive';
import { extractBackendError, parseAmount } from '../../utils/currency.utils';

@Component({
  selector: 'app-card-details-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, Dialog, CurrencyFormatDirective],
  templateUrl: './card-details-modal.html',
})
export class CardDetailsModal implements OnChanges {
  @Input() isVisible = false;
  @Input() card: Card | null = null;
  @Output() isVisibleChange = new EventEmitter<boolean>();
  @Output() cardUpdated = new EventEmitter<Card>();

  private cardService = inject(CardService);
  private messageService = inject(MessageService);

  public showFullNumber = signal(false);
  public editableLimit = signal(0);
  public isSavingLimit = signal(false);

  ngOnChanges(changes: SimpleChanges) {
    if ((changes['card'] || changes['isVisible']) && this.card && this.isVisible) {
      this.showFullNumber.set(false);
      this.editableLimit.set(Number(this.card.creditLimit) || 0);
    }
  }

  public get formattedNumber(): string {
    if (!this.card) return '';
    return formatCardNumber(this.card.cardNumber, !this.showFullNumber());
  }

  public get cardSurfaceClasses(): string {
    if (!this.card) return '';
    if (this.card.category === 'DEBIT') {
      return 'bg-gradient-to-br from-white via-rose-50 to-red-50 text-zinc-900 border-red-300 shadow-lg';
    }
    if (this.card.category === 'VIRTUAL') {
      return 'bg-gradient-to-br from-[#060907] via-[#0b1510] to-[#050806] text-white border-emerald-500/60 shadow-[0_12px_32px_rgba(16,185,129,0.2)]';
    }
    const meta = getCreditTierMeta(this.card.tier);
    return `${meta.gradientClass} ${meta.textClass}`;
  }

  public get minEditableLimit(): number {
    if (!this.card) return 100;
    return Math.max(100, Math.ceil(Number(this.card.usedBalance) || 0));
  }

  public get maxEditableLimit(): number {
    if (!this.card) return 30000;
    return this.card.maxTierLimit || getCreditTierMeta(this.card.tier).maxLimit;
  }

  public toggleNumberVisibility() {
    this.showFullNumber.update((v) => !v);
  }

  public copyText(value: string, label: string) {
    if (!value) return;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value).then(() => {
        this.messageService.add({
          severity: 'success',
          summary: 'Copiado',
          detail: `${label} copiado al portapapeles.`,
        });
      });
    }
  }

  public onLimitInputChange(val: number | string | null) {
    const parsed = parseAmount(val);
    this.editableLimit.set(parsed ?? 0);
  }

  public saveCreditLimit() {
    if (!this.card || this.card.category !== 'CREDIT' || this.isSavingLimit()) {
      return;
    }

    const nextLimit = Math.round(Number(this.editableLimit()) * 100) / 100;
    if (!Number.isFinite(nextLimit) || nextLimit < this.minEditableLimit) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Límite inválido',
        detail: `El límite no puede ser menor al saldo utilizado ($${this.minEditableLimit.toLocaleString('es-MX')} MXN).`,
      });
      return;
    }

    if (nextLimit > this.maxEditableLimit) {
      this.messageService.add({
        severity: 'warn',
        summary: 'Tope excedido',
        detail: `El nivel ${this.card.tier} permite un máximo de $${this.maxEditableLimit.toLocaleString('es-MX')} MXN.`,
      });
      return;
    }

    this.isSavingLimit.set(true);
    this.cardService.updateCreditLimit(this.card.id, nextLimit).subscribe({
      next: (res) => {
        this.isSavingLimit.set(false);
        this.card = res.card;
        this.editableLimit.set(res.card.creditLimit);
        this.cardUpdated.emit(res.card);
        this.messageService.add({
          severity: 'success',
          summary: 'Límite actualizado',
          detail: res.message,
        });
      },
      error: (err: HttpErrorResponse) => {
        this.isSavingLimit.set(false);
        this.messageService.add({
          severity: 'error',
          summary: 'Error al ajustar límite',
          detail: extractBackendError(
            err,
            'No se pudo actualizar el límite de crédito.',
          ),
        });
      },
    });
  }

  public closeModal() {
    this.isVisibleChange.emit(false);
  }
}
