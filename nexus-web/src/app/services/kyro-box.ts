import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';
import {
  CreateKyroBoxPayload,
  KyroBox,
  KyroBoxesResponse,
  MoveKyroBoxFundsPayload,
  WithdrawKyroBoxResponse,
} from '../interfaces/kyro-box.interface';

@Injectable({
  providedIn: 'root',
})
export class KyroBoxService {
  private http = inject(HttpClient);
  private apiUrl = `${environment.apiUrl}/kyro-boxes`;

  getAll() {
    return this.http.get<KyroBoxesResponse>(this.apiUrl);
  }

  create(payload: CreateKyroBoxPayload) {
    return this.http.post<KyroBox>(this.apiUrl, payload);
  }

  deposit(id: string, payload: MoveKyroBoxFundsPayload) {
    return this.http.post<{ message: string; box: KyroBox }>(
      `${this.apiUrl}/${id}/deposit`,
      payload,
    );
  }

  withdraw(id: string, payload: MoveKyroBoxFundsPayload) {
    return this.http.post<WithdrawKyroBoxResponse>(
      `${this.apiUrl}/${id}/withdraw`,
      payload,
    );
  }

  freeze(id: string, freezeMonths: number) {
    return this.http.patch<{ message: string; box: KyroBox }>(
      `${this.apiUrl}/${id}/freeze`,
      { freezeMonths },
    );
  }

  remove(id: string) {
    return this.http.delete<{ message: string }>(`${this.apiUrl}/${id}`);
  }
}
