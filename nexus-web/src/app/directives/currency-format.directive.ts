import {
  Directive,
  ElementRef,
  HostListener,
  Renderer2,
  forwardRef,
  inject,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  formatCurrencyInput,
  parseAmount,
} from '../utils/currency.utils';

const ALLOWED_CONTROL_KEYS = new Set([
  'Backspace',
  'Delete',
  'Tab',
  'Escape',
  'Enter',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
]);

@Directive({
  selector: 'input[appCurrencyFormat]',
  standalone: true,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => CurrencyFormatDirective),
      multi: true,
    },
  ],
})
export class CurrencyFormatDirective implements ControlValueAccessor {
  private el = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private renderer = inject(Renderer2);

  private onChange: (value: number | null) => void = () => {};
  private onTouched: () => void = () => {};

  writeValue(value: number | string | null | undefined): void {
    const input = this.el.nativeElement;
    if (value === null || value === undefined || value === '') {
      this.renderer.setProperty(input, 'value', '');
      return;
    }

    // Si el usuario está escribiendo activamente un punto decimal final (ej. "1,000."),
    // no sobreescribir mientras el valor numérico coincida para no romper el cursor.
    const currentParsed = parseAmount(input.value);
    const incomingParsed = parseAmount(value);
    if (
      document.activeElement === input &&
      currentParsed !== null &&
      incomingParsed !== null &&
      currentParsed === incomingParsed
    ) {
      return;
    }

    const formatted = formatCurrencyInput(value);
    this.renderer.setProperty(input, 'value', formatted);
  }

  registerOnChange(fn: (value: number | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.renderer.setProperty(this.el.nativeElement, 'disabled', isDisabled);
  }

  @HostListener('keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (
      ALLOWED_CONTROL_KEYS.has(event.key) ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    ) {
      return;
    }

    if (/^[0-9]$/.test(event.key)) {
      return;
    }

    if (event.key === '.') {
      const currentVal = this.el.nativeElement.value;
      const start = this.el.nativeElement.selectionStart ?? currentVal.length;
      const end = this.el.nativeElement.selectionEnd ?? currentVal.length;
      const selectedText = currentVal.slice(start, end);
      // Permite el punto solo si no existe ya otro fuera de la selección actual
      if (!currentVal.includes('.') || selectedText.includes('.')) {
        return;
      }
    }

    event.preventDefault();
  }

  @HostListener('input')
  onInput(): void {
    const input = this.el.nativeElement;
    const rawValue = input.value;
    const selectionStart = input.selectionStart ?? rawValue.length;

    // Contar dígitos y punto decimal previos al cursor para preservar su posición natural
    const significantBeforeCursor = rawValue
      .slice(0, selectionStart)
      .replace(/[^0-9.]/g, '').length;

    const formatted = formatCurrencyInput(rawValue);
    this.renderer.setProperty(input, 'value', formatted);

    // Recalcular posición del cursor tras insertar/quitar comas
    let nextCursorPos = formatted.length;
    if (significantBeforeCursor === 0) {
      nextCursorPos = 0;
    } else {
      let seen = 0;
      for (let i = 0; i < formatted.length; i++) {
        if (/[0-9.]/.test(formatted[i])) {
          seen++;
          if (seen === significantBeforeCursor) {
            nextCursorPos = i + 1;
            break;
          }
        }
      }
    }

    try {
      input.setSelectionRange(nextCursorPos, nextCursorPos);
    } catch {
      // Algunos navegadores ignoran setSelectionRange si el input pierde foco
    }

    this.onChange(parseAmount(formatted));
  }

  @HostListener('blur')
  onBlur(): void {
    const input = this.el.nativeElement;
    const raw = input.value;
    if (raw.endsWith('.')) {
      const trimmed = raw.slice(0, -1);
      this.renderer.setProperty(input, 'value', trimmed);
      this.onChange(parseAmount(trimmed));
    }
    this.onTouched();
  }
}
