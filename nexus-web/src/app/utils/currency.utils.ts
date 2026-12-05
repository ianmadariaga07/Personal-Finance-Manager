import { HttpErrorResponse } from '@angular/common/http';

/**
 * Limpia una cadena numérica monetaria dejando únicamente dígitos,
 * un único punto decimal y un máximo de 2 decimales.
 */
export function sanitizeCurrencyString(raw: string): string {
  const cleaned = String(raw ?? '').replace(/[^0-9.]/g, '');
  if (!cleaned) return '';

  const firstDotIndex = cleaned.indexOf('.');
  let intPart = firstDotIndex === -1 ? cleaned : cleaned.slice(0, firstDotIndex);
  const decPart =
    firstDotIndex === -1
      ? null
      : cleaned.slice(firstDotIndex + 1).replace(/\./g, '').slice(0, 2);

  // Evita múltiples ceros a la izquierda (ej: "0005" -> "5"), conservando "0"
  if (intPart.length > 1) {
    intPart = intPart.replace(/^0+(?=\d)/, '');
  }

  if (firstDotIndex !== -1) {
    const normalizedInt = intPart || '0';
    return `${normalizedInt}.${decPart ?? ''}`;
  }

  return intPart;
}

/**
 * Formatea una cadena o número con separadores de miles (",")
 * preservando el punto decimal y los decimales escritos por el usuario.
 */
export function formatCurrencyInput(
  value: number | string | null | undefined,
): string {
  if (value === null || value === undefined || value === '') {
    return '';
  }

  const raw =
    typeof value === 'number'
      ? Number.isFinite(value)
        ? String(value)
        : ''
      : String(value);

  const sanitized = sanitizeCurrencyString(raw);
  if (!sanitized) return '';

  const [intPart, decPart] = sanitized.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  return decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt;
}

/**
 * Convierte una cadena formateada con comas ("10,000.50") o un número
 * a un valor numérico puro (number) o null si está vacío.
 */
export function parseAmount(
  value: number | string | null | undefined,
): number | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const normalized = sanitizeCurrencyString(value);
  if (!normalized || normalized === '.') {
    return null;
  }
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Extrae el mensaje real de error devuelto por NestJS / HttpErrorResponse.
 */
export function extractBackendError(
  err: unknown,
  fallback = 'Ocurrió un error inesperado.',
): string {
  const httpErr = err as HttpErrorResponse | undefined;
  const backendMsg = httpErr?.error?.message;
  if (Array.isArray(backendMsg) && backendMsg.length > 0) {
    return backendMsg.join(' · ');
  }
  if (typeof backendMsg === 'string' && backendMsg.trim()) {
    return backendMsg.trim();
  }
  if (typeof httpErr?.message === 'string' && httpErr.message.trim()) {
    return httpErr.message.trim();
  }
  return fallback;
}
