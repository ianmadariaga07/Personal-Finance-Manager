import { IsNumber, IsPositive, IsUUID } from 'class-validator';

export class MoveKyroBoxFundsDto {
  @IsNumber({}, { message: 'El monto debe ser numérico' })
  @IsPositive({ message: 'El monto debe ser mayor a 0' })
  amount: number;

  @IsUUID('4', { message: 'Selecciona una subcuenta válida' })
  subAccountId: string;
}
