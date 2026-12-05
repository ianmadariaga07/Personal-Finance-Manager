import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import {
  Card,
  CardsResponse,
  CreditCardTier,
} from '../interfaces/card.interface';

@Injectable({
  providedIn: 'root',
})
export class CardService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/cards`;

  getAll() {
    return this.http.get<CardsResponse>(this.apiUrl);
  }

  createCreditCard(payload: { tier: CreditCardTier; creditLimit: number }) {
    return this.http.post<{ message: string; card: Card }>(
      `${this.apiUrl}/credit`,
      payload,
    );
  }

  updateCreditLimit(id: string, creditLimit: number) {
    return this.http.patch<{ message: string; card: Card }>(
      `${this.apiUrl}/credit/${id}/limit`,
      { creditLimit },
    );
  }

  createVirtualCard(payload: { productName: string; initialAmount: number }) {
    return this.http.post<{
      message: string;
      card: Card;
      debitBalance: number;
    }>(`${this.apiUrl}/virtual`, payload);
  }

  deleteVirtualCard(id: string) {
    return this.http.delete<{
      message: string;
      refundedAmount: number;
      debitBalance: number;
    }>(`${this.apiUrl}/virtual/${id}`);
  }
}
