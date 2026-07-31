import { IsDateString, IsNumber, IsString, MinLength } from 'class-validator';

export class CreateUnitRateDto {
  @IsString()
  @MinLength(1)
  fromCode: string;

  @IsString()
  @MinLength(1)
  toCode: string;

  @IsNumber()
  rate: number;

  @IsDateString()
  effectiveFrom: string;
}
