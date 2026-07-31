import { IsIn, IsOptional, IsString, MinLength } from 'class-validator';

export class CreateSignalDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  unit?: string;

  @IsIn(['daily', 'high_frequency', 'static'])
  aggregationLevel: 'daily' | 'high_frequency' | 'static';
}
