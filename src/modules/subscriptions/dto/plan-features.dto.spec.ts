import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreatePlanDto, UpdatePlanDto } from './plan.dto';

const validate = (cls: any, raw: Record<string, unknown>) =>
  validateSync(plainToInstance(cls, raw), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });

const basePlan = {
  name: 'Studio',
  price: 2500,
  currency: 'DZD',
  durationDays: 30,
};

describe('Plan feature DTO validation', () => {
  it('accepts explicit pos and designer booleans on create and update', () => {
    expect(
      validate(CreatePlanDto, {
        ...basePlan,
        features: { pos: true, designer: true },
      }),
    ).toHaveLength(0);
    expect(validate(UpdatePlanDto, { features: { designer: false } })).toHaveLength(0);
  });

  it('rejects non-boolean feature flags', () => {
    expect(
      validate(CreatePlanDto, { ...basePlan, features: { designer: 'yes' } }).length,
    ).toBeGreaterThan(0);
    expect(validate(UpdatePlanDto, { features: { pos: 1 } }).length).toBeGreaterThan(0);
  });

  it('rejects unknown nested feature keys', () => {
    expect(
      validate(CreatePlanDto, {
        ...basePlan,
        features: { pos: true, designer: true, storefront: true },
      }).length,
    ).toBeGreaterThan(0);
  });
});
