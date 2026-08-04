import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

export class UpdateScheduleDto {
  // Explicit null clears the schedule; omitted means "not provided" (rejected
  // by the service, since there's nothing sensible to do with a partial update).
  @IsOptional()
  @IsIn(['every_10_minutes', 'every_30_minutes', 'hourly', 'daily', 'weekly', 'monthly'])
  frequency?: 'every_10_minutes' | 'every_30_minutes' | 'hourly' | 'daily' | 'weekly' | 'monthly' | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(23)
  hour?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(6)
  dayOfWeek?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(28)
  dayOfMonth?: number;
}
