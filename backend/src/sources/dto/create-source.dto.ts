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

export class SignalColumnDto {
  @IsString()
  @MinLength(1)
  column: string;

  @IsString()
  @MinLength(1)
  signal: string;

  @IsOptional()
  @IsString()
  unit?: string;
}

export class CreateSourceDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsIn(['sql', 'file'])
  type: 'sql' | 'file';

  // sql-type only
  @IsOptional()
  @IsString()
  connectionId?: string;

  @IsOptional()
  @IsString()
  query?: string;

  // sql-type only — optional {{startDate}}/{{endDate}} substitution for `query`.
  @IsOptional()
  @IsIn(['date', 'expression'])
  queryStartMode?: 'date' | 'expression';

  @IsOptional()
  @IsString()
  queryStartValue?: string;

  @IsOptional()
  @IsIn(['date', 'expression'])
  queryEndMode?: 'date' | 'expression';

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

  @IsString()
  @MinLength(1)
  entityColumn: string;

  @IsString()
  @MinLength(1)
  entityType: string;

  // Required unless aggregationLevel is "static" (static facts have no time dimension).
  @IsOptional()
  @ValidateIf((o) => o.aggregationLevel !== 'static')
  @IsString()
  @MinLength(1)
  timestampColumn?: string;

  @IsIn(['daily', 'high_frequency', 'static'])
  aggregationLevel: 'daily' | 'high_frequency' | 'static';

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SignalColumnDto)
  signalColumns: SignalColumnDto[];

  // Optional hierarchy import mapping — set all three together to have every
  // ingested row also resolve/create a parent entity and link it into the
  // chosen hierarchy, or leave all three unset for no hierarchy mapping.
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
