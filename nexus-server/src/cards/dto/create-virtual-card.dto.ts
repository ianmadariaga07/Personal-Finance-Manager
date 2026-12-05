import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateVirtualCardDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la tarjeta virtual es obligatorio' })
  @MaxLength(80, { message: 'El nombre no puede superar 80 caracteres' })
  productName: string;

  @IsOptional()
  @IsNumber({}, { message: 'El monto inicial debe ser numérico' })
  @Min(0, { message: 'El monto inicial no puede ser negativo' })
  initialAmount?: number;
}
