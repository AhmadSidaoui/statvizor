import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

const SALT_ROUNDS = 12;
const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
  ) {}

  async register(dto: RegisterDto) {
    const existing = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (existing) {
      throw new ConflictException('Email already in use');
    }

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    const verificationToken = randomBytes(32).toString('hex');
    await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash,
        verificationToken,
        verificationTokenExpiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
      },
    });

    const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173';
    await this.emailService.sendVerificationEmail(dto.email, `${frontendUrl}/verify-email?token=${verificationToken}`);

    return { message: 'Check your email to verify your account.' };
  }

  // Verifying doesn't log the user in — it only unlocks the next gate (admin
  // approval), so the response deliberately doesn't include a token.
  async verifyEmail(token: string) {
    const user = await this.prisma.user.findUnique({ where: { verificationToken: token } });
    if (!user || !user.verificationTokenExpiresAt || user.verificationTokenExpiresAt < new Date()) {
      throw new BadRequestException('This verification link is invalid or has expired.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, verificationToken: null, verificationTokenExpiresAt: null },
    });

    const admins = await this.prisma.user.findMany({ where: { isAdmin: true }, select: { email: true } });
    const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:5173';
    await this.emailService.sendAdminApprovalNotice(
      admins.map((a) => a.email),
      user.email,
      `${frontendUrl}/users`,
    );

    return { message: 'Email verified — an admin will review your request.' };
  }

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const matches = await bcrypt.compare(dto.password, user.passwordHash);
    if (!matches) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.emailVerified) {
      throw new ForbiddenException('Please verify your email before logging in.');
    }
    if (user.status === 'rejected') {
      throw new ForbiddenException('Your access request was declined.');
    }
    if (!user.isAdmin && user.status !== 'approved') {
      throw new ForbiddenException('Your account is awaiting admin approval.');
    }

    return this.buildToken(user.id, user.email, user.isAdmin);
  }

  private buildToken(userId: string, email: string, isAdmin: boolean) {
    const accessToken = this.jwtService.sign({ sub: userId, email, isAdmin });
    return { accessToken, user: { id: userId, email, isAdmin } };
  }
}
