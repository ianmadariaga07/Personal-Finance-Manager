import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-kyro-logo',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="inline-flex items-center justify-center shrink-0 select-none transition-transform duration-300"
      [ngClass]="containerClasses"
      aria-label="Kyrie Room Logo">
      <img
        src="/kyrie-room-logo.png"
        alt="Kyrie Room Logo"
        class="w-full h-full object-cover rounded-2xl border border-primary/40 shadow-[0_6px_18px_rgba(130,10,209,0.35)]" />
    </div>
  `,
})
export class KyroLogo {
  @Input() size: 'sm' | 'md' | 'lg' | 'xl' = 'md';

  protected get containerClasses(): string {
    switch (this.size) {
      case 'sm':
        return 'w-8 h-8';
      case 'lg':
        return 'w-14 h-14';
      case 'xl':
        return 'w-24 h-24';
      case 'md':
      default:
        return 'w-10 h-10';
    }
  }
}