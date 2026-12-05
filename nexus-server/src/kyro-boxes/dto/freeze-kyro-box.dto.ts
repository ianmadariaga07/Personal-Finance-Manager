import { IsIn } from 'class-validator';

export class FreezeKyroBoxDto {
  @IsIn([3, 6, 12], {
    message: 'El plazo de congelamiento debe ser 3, 6 o 12 meses',
  })
  freezeMonths: number;
}
