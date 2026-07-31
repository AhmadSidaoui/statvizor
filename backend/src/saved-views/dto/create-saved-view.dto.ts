import { IsObject, IsString, MinLength } from 'class-validator';

export class CreateSavedViewDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsObject()
  config: Record<string, unknown>;
}
