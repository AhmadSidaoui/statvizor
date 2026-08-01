import { IsArray, IsOptional, IsString } from 'class-validator';

// The agent submits either rows (success) or an error message (failure) —
// never both. Row shape is deliberately unvalidated here, same as SQL/Excel
// results elsewhere in this pipeline: it's arbitrary column data keyed by
// whatever names the source's own query/mapping expects.
export class AgentResultDto {
  @IsOptional()
  @IsArray()
  rows?: Record<string, unknown>[];

  @IsOptional()
  @IsString()
  error?: string;
}
