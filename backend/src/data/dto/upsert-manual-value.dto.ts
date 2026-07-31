import { IsDateString, IsOptional, IsString } from 'class-validator';

// value is a plain string on the wire either way — the service parses it to a
// number for daily signals, keeps it as text for static ones, and treats an
// empty/whitespace value as "clear this cell" rather than a validation error.
export class UpsertManualValueDto {
  @IsString()
  entityId: string;

  @IsString()
  signalId: string;

  @IsOptional()
  @IsDateString()
  date?: string;

  @IsString()
  value: string;
}
