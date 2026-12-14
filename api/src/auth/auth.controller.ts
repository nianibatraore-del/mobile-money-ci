import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { IsString, Length, Matches } from 'class-validator';
import { UsersService } from '../users/users.service';
import { AuthGuard, AuthUser, CurrentUser } from './auth.guard';
import { AuthService } from './auth.service';

class RequestOtpDto {
  @IsString()
  phone: string;
}

class VerifyOtpDto {
  @IsString()
  challengeId: string;

  @Matches(/^\d{6}$/)
  code: string;
}

class SetPinDto {
  @Length(4, 4)
  @Matches(/^\d{4}$/)
  pin: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  @Post('otp/request')
  request(@Body() dto: RequestOtpDto) {
    return this.auth.requestOtp(dto.phone);
  }

  @Post('otp/verify')
  verify(@Body() dto: VerifyOtpDto) {
    return this.auth.verifyOtp(dto.challengeId, dto.code);
  }

  @Post('pin')
  @UseGuards(AuthGuard)
  async setPin(@CurrentUser() user: AuthUser, @Body() dto: SetPinDto) {
    await this.users.setPin(user.sub, dto.pin);
    return { ok: true };
  }
}
