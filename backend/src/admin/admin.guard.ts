import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

// Trusts the isAdmin claim already verified onto the JWT by JwtAuthGuard
// (must run after it in the guard chain) — same trust model the rest of the
// app already uses for JWT claims (userId/email aren't re-checked against
// the DB per-request either).
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    if (!request.user?.isAdmin) {
      throw new ForbiddenException('Admin access required');
    }
    return true;
  }
}
