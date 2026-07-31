import { IsString, MinLength } from 'class-validator';

export class CreateEntityDto {
  @IsString()
  @MinLength(1)
  name: string;

  @IsString()
  @MinLength(1)
  type: string;
}
