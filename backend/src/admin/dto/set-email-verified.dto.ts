import { IsBoolean } from 'class-validator';

export class SetEmailVerifiedDto {
  @IsBoolean()
  emailVerified: boolean;
}
