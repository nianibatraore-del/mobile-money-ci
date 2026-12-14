import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcryptjs';
import { Repository } from 'typeorm';
import { normalizeMsisdn } from '../operators/operator';
import { Role, User } from './user.entity';

const MAX_PIN_ATTEMPTS = 5;

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  async findOrCreateByPhone(rawPhone: string): Promise<User> {
    const phone = normalizeMsisdn(rawPhone);
    const existing = await this.users.findOne({ where: { phone } });
    if (existing) return existing;
    return this.users.save(this.users.create({ phone }));
  }

  async get(id: string): Promise<User> {
    const user = await this.users.findOne({ where: { id } });
    if (!user) throw new NotFoundException('Utilisateur introuvable');
    return user;
  }

  async setPin(userId: string, pin: string): Promise<void> {
    if (!/^\d{4}$/.test(pin)) throw new ForbiddenException('Le code PIN doit avoir 4 chiffres');
    const user = await this.get(userId);
    user.pinHash = await bcrypt.hash(pin, 10);
    user.failedPinAttempts = 0;
    await this.users.save(user);
  }

  /** Vérifie le PIN et bloque le compte après 5 erreurs. */
  async verifyPin(userId: string, pin: string): Promise<void> {
    const user = await this.get(userId);
    if (!user.pinHash) throw new ForbiddenException('Code PIN non défini');
    if (user.failedPinAttempts >= MAX_PIN_ATTEMPTS) {
      throw new ForbiddenException('Compte bloqué : trop de codes PIN erronés');
    }
    const ok = await bcrypt.compare(pin, user.pinHash);
    user.failedPinAttempts = ok ? 0 : user.failedPinAttempts + 1;
    await this.users.save(user);
    if (!ok) throw new ForbiddenException('Code PIN incorrect');
  }

  async makeAgent(userId: string, shopName: string): Promise<User> {
    const user = await this.get(userId);
    user.role = Role.AGENT;
    user.agentShopName = shopName;
    return this.users.save(user);
  }
}
