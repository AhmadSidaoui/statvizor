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
  @IsIn(['sql', 'file'])
  type?: 'sql' | 'file';

  // sql-type only
  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  query?: string;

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

  // Required unless aggregationLevel is "static" (static facts have no time dimension).
  @IsOptional()
  @ValidateIf((o) => o.aggregationLevel !== 'static')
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
