import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { randomInt } from 'crypto';
import { Repository } from 'typeorm';
import { normalizeMsisdn } from '../operators/operator';
import { UsersService } from '../users/users.service';
import { OtpChallenge } from './otp.entity';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(OtpChallenge) private readonly otps: Repository<OtpChallenge>,
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  /** Envoie un code à 6 chiffres par SMS (renvoyé dans la réponse en dev). */
  async requestOtp(rawPhone: string): Promise<{ challengeId: string; devCode?: string }> {
    const phone = normalizeMsisdn(rawPhone);
    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const challenge = await this.otps.save(
      this.otps.create({
        phone,
        codeHash: await bcrypt.hash(code, 8),
        expiresAt: new Date(Date.now() + 5 * 60_000),
      }),
    );
    // TODO : brancher le fournisseur SMS ici.
    const echo = this.config.get('OTP_DEV_ECHO') === 'true';
    return { challengeId: challenge.id, devCode: echo ? code : undefined };
  }

  async verifyOtp(challengeId: string, code: string): Promise<{ token: string; userId: string; hasPin: boolean }> {
    const challenge = await this.otps.findOne({ where: { id: challengeId } });
    if (!challenge || challenge.used || challenge.expiresAt < new Date() || challenge.attempts >= 5) {
      throw new UnauthorizedException('Code expiré ou invalide');
    }
    challenge.attempts += 1;
    const ok = await bcrypt.compare(code, challenge.codeHash);
    challenge.used = ok;
    await this.otps.save(challenge);
    if (!ok) throw new UnauthorizedException('Code incorrect');

    const user = await this.users.findOrCreateByPhone(challenge.phone);
    const token = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { token, userId: user.id, hasPin: !!user.pinHash };
  }
}
