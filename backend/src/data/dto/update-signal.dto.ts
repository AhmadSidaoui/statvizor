import { IsOptional, IsString } from 'class-validator';

// Only `unit` is editable after creation — see plan notes on why name/aggregationLevel are not.
export class UpdateSignalDto {
  @IsOptional()
  @IsString()
  unit?: string;
}
