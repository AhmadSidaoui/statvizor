import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SignalColumnDto } from './create-source.dto';

// Mirrors CreateSourceDto but every field is optional — a PATCH only sends
// what's changing. Kept as a hand-rolled partial (no @nestjs/mapped-types
// dependency in this project) rather than pulling in a new package for it.
export class UpdateSourceDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  name?: string;

  @IsOptional()
  @IsIn(['sql', 'file', 'formula'])
  type?: 'sql' | 'file' | 'formula';

  // sql-type only
  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  query?: string;

  // formula-type only — e.g. "signal('quantity') * signal('unit_price')"
  @IsOptional()
  @IsString()
  @MinLength(1)
  formula?: string;

  // sql-type only — optional {{startDate}}/{{endDate}} substitution for `query`.
  // An empty string clears mode/value back to unset, same convention as the
  // hierarchy fields below.
  @IsOptional()
  @IsIn(['date', 'expression', ''])
  queryStartMode?: 'date' | 'expression' | '';

  @IsOptional()
  @IsString()
  queryStartValue?: string;

  @IsOptional()
  @IsIn(['date', 'expression', ''])
  queryEndMode?: 'date' | 'expression' | '';

  @IsOptional()
  @IsString()
  queryEndValue?: string;

  // file-type only
  @IsOptional()
  @IsString()
  fileId?: string;

  @IsOptional()
  @IsString()
  sheetName?: string;

  // file-type only — 0-indexed row the column headers are on.
  @IsOptional()
  @IsInt()
  @Min(0)
  headerRow?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  entityColumn?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  entityType?: string;

  // Required unless aggregationLevel is "static" (static facts have no time
  // dimension) or type is "formula" (its timestamp comes from the referenced
  // signals' own dates, not a column).
  @IsOptional()
  @ValidateIf((o) => o.aggregationLevel !== 'static' && o.type !== 'formula')
  @IsString()
  @MinLength(1)
  timestampColumn?: string;

  @IsOptional()
  @IsIn(['daily', 'high_frequency', 'static'])
  aggregationLevel?: 'daily' | 'high_frequency' | 'static';

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SignalColumnDto)
  signalColumns?: SignalColumnDto[];

  // Optional hierarchy import mapping — an empty string clears that field
  // (the service treats '' as "set to null" for these three specifically,
  // since a real value is never legitimately empty here).
  @IsOptional()
  @IsString()
  parentEntityColumn?: string;

  @IsOptional()
  @IsString()
  parentEntityType?: string;

  @IsOptional()
  @IsString()
  hierarchyId?: string;
}
