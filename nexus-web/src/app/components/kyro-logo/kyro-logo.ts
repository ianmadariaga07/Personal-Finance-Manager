import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

let nextLogoId = 0;

@Component({
  selector: 'app-kyro-logo',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="inline-flex items-center justify-center shrink-0 select-none transition-transform duration-300"
      [ngClass]="containerClasses"
      aria-label="Kyro Logo">
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        class="w-full h-full drop-shadow-[0_6px_18px_rgba(130,10,209,0.45)]">
        <defs>
          <linearGradient [attr.id]="bgGradId" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#820AD1" />
            <stop offset="52%" stop-color="#D4145A" />
            <stop offset="100%" stop-color="#FF004D" />
          </linearGradient>
          <linearGradient [attr.id]="sheenGradId" x1="8" y1="6" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28" />
            <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0.04" />
            <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0" />
          </linearGradient>
          <linearGradient [attr.id]="ribbonGradId" x1="20" y1="16" x2="48" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFFFFF" />
            <stop offset="100%" stop-color="#F5E1FF" />
          </linearGradient>
          <linearGradient [attr.id]="accentGradId" x1="30" y1="28" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95" />
            <stop offset="100%" stop-color="#9EF7FF" stop-opacity="0.92" />
          </linearGradient>
        </defs>

        <!-- Squircle moderno estilo fintech -->
        <rect x="3" y="3" width="58" height="58" rx="18" [attr.fill]="'url(#' + bgGradId + ')'" />
        <rect x="3.75" y="3.75" width="56.5" height="56.5" rx="17.25" stroke="white" stroke-opacity="0.18" stroke-width="1.5" />
        <path
          d="M21 4H43C52.3888 4 60 11.6112 60 21V24C46 21 30 23 4 31V21C4 11.6112 11.6112 4 21 4Z"
          [attr.fill]="'url(#' + sheenGradId + ')'" />

        <!-- Monograma K fluido inspirado en curvas Nu -->
        <!-- Trazo izquierdo vertical suave -->
        <path
          d="M21.5 17.5V46.5"
          [attr.stroke]="'url(#' + ribbonGradId + ')'"
          stroke-width="6.2"
          stroke-linecap="round" />

        <!-- Cinta curva continua superior-media-inferior de la K -->
        <path
          d="M44 17.5C37.5 17.5 34.5 22.8 29.8 27.6C27.5 29.9 26.2 31.2 26.2 32C26.2 32.8 27.5 34.1 29.8 36.4C34.5 41.2 37.5 46.5 44 46.5"
          [attr.stroke]="'url(#' + accentGradId + ')'"
          stroke-width="6.2"
          stroke-linecap="round"
          stroke-linejoin="round" />
      </svg>
    </div>
  `,
})
export class KyroLogo {
  @Input() size: 'sm' | 'md' | 'lg' | 'xl' = 'md';

  private readonly uid = ++nextLogoId;
  protected readonly bgGradId = `kyro-bg-${this.uid}`;
  protected readonly sheenGradId = `kyro-sheen-${this.uid}`;
  protected readonly ribbonGradId = `kyro-ribbon-${this.uid}`;
  protected readonly accentGradId = `kyro-accent-${this.uid}`;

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
