import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class ReportService {
  private apiUrl: string = `${environment.apiUrl}/reports`;
  constructor(private http: HttpClient) {}

  //responseType blob porque el backend regresa un archivo, no un json
  downloadExcel() {
    return this.http.get(`${this.apiUrl}/excel`, { responseType: 'blob' });
  }
}