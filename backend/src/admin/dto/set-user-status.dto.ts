import { IsIn } from 'class-validator';

export class SetUserStatusDto {
  @IsIn(['pending', 'approved', 'rejected'])
  status: 'pending' | 'approved' | 'rejected';
}
