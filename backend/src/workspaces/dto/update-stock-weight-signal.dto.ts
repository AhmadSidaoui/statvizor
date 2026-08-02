import { IsOptional, IsString } from 'class-validator';

// null clears the override — the Inventory dashboard's weight KPIs go blank.
export class UpdateStockWeightSignalDto {
  @IsOptional()
  @IsString()
  signalId?: string | null;
}
