import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { KyroBoxType } from '../entities/kyro-box.entity';

export class CreateKyroBoxDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la caja es obligatorio' })
  @MaxLength(60, { message: 'El nombre no puede superar 60 caracteres' })
  name: string;

  @IsEnum(KyroBoxType, { message: 'Tipo de caja inválido (TURBO o NORMAL)' })
  type: KyroBoxType;

  @IsOptional()
  @IsNumber({}, { message: 'El monto inicial debe ser numérico' })
  @Min(0, { message: 'El monto inicial no puede ser negativo' })
  initialAmount?: number;

  @IsOptional()
  @IsUUID('4', { message: 'Selecciona una subcuenta válida' })
  subAccountId?: string;

  @IsOptional()
  @IsIn([0, 3, 6, 12], {
    message: 'El plazo de congelamiento debe ser 0, 3, 6 o 12 meses',
  })
  freezeMonths?: number;
}
