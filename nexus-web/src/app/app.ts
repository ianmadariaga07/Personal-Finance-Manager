import { Component, inject, OnInit, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PrimeTemplate } from 'primeng/api';
import { ToastModule } from 'primeng/toast';
import { PrimeNG } from 'primeng/config';
import { CommonModule } from '@angular/common';
import { ThemeService } from './services/theme';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, PrimeTemplate, CommonModule, ToastModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  protected readonly title = signal('Kyro');
  private primeng = inject(PrimeNG);
  private themeService = inject(ThemeService);

  ngOnInit() {
    this.themeService.init();
    this.primeng.ripple.set(true);
  }
}
