import { IsOptional, IsString } from 'class-validator';

// null clears the override — the Inventory dashboard's units KPIs go blank.
export class UpdateStockUnitsSignalDto {
  @IsOptional()
  @IsString()
  signalId?: string | null;
}
