import { Injectable } from '@nestjs/common';
import type { RiskRule } from '@payvo/db';
import { riskConditionSchema, riskRuleInputSchema, type RiskRuleView } from '@payvo/schemas';
import { z } from 'zod';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { Clock } from '../common/clock.js';
import { addDays } from '../common/dates.js';
import { notFound } from '../common/errors.js';
import { publicId } from '../common/ids.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Input = z.output<typeof riskRuleInputSchema>;
const conditionsSchema = z.array(riskConditionSchema);

/**
 * Risk rules: Payvo's own (admin → Risk Rules, `merchantId` omitted) or one merchant's (merchant
 * panel → Confirmations → Rules). Each side only sees and changes its own. Every change is audited
 * with the rule before and after.
 */
@Injectable()
export class RiskRulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async list(merchantId: string | null = null): Promise<RiskRuleView[]> {
    const rules = await this.prisma.riskRule.findMany({ where: { merchantId }, orderBy: [{ active: 'desc' }, { createdAt: 'asc' }] });
    const since = addDays(this.clock.now(), -30);
    const counts = await Promise.all(rules.map((r) => this.prisma.payment.count({ where: { riskRuleIds: { has: r.id }, createdAt: { gte: since } } })));
    return rules.map((r, i) => toView(r, counts[i]!));
  }

  async create(input: Input, actor: Actor, meta: RequestMeta, merchantId: string | null = null): Promise<RiskRuleView> {
    const rule = await this.prisma.$transaction(async (tx) => {
      const created = await tx.riskRule.create({ data: { id: publicId('rr'), merchantId, ...data(input), createdById: actor.id!, updatedById: actor.id! } });
      await this.audit.record({ actor, merchantId, action: 'risk_rule.created', entityType: 'RiskRule', entityId: created.id, after: snapshot(created), meta }, tx);
      return created;
    });
    return toView(rule, 0);
  }

  async update(id: string, input: Input, actor: Actor, meta: RequestMeta, merchantId: string | null = null): Promise<RiskRuleView> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.riskRule.findFirst({ where: { id, merchantId } });
      if (!before) throw notFound('Risk rule');
      const after = await tx.riskRule.update({ where: { id }, data: { ...data(input), updatedById: actor.id! } });
      await this.audit.record({ actor, merchantId, action: 'risk_rule.updated', entityType: 'RiskRule', entityId: id, before: snapshot(before), after: snapshot(after), meta }, tx);
    });
    return (await this.list(merchantId)).find((r) => r.id === id)!;
  }

  /** Payments keep the rule's id and name from when it matched, so deleting loses no history. */
  async remove(id: string, actor: Actor, meta: RequestMeta, merchantId: string | null = null): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await tx.riskRule.findFirst({ where: { id, merchantId } });
      if (!before) throw notFound('Risk rule');
      await tx.riskRule.delete({ where: { id } });
      await this.audit.record({ actor, merchantId, action: 'risk_rule.deleted', entityType: 'RiskRule', entityId: id, before: snapshot(before), meta }, tx);
    });
  }
}

const data = (i: Input) => ({ name: i.name, action: i.action, score: i.score, conditions: i.conditions, active: i.active });
const snapshot = (r: RiskRule) => ({ name: r.name, action: r.action, score: r.score, conditions: r.conditions as object, active: r.active });

function toView(r: RiskRule, matches30d: number): RiskRuleView {
  const conditions = conditionsSchema.safeParse(r.conditions);
  return {
    id: r.id,
    name: r.name,
    action: r.action,
    score: r.score,
    conditions: conditions.success ? conditions.data : [],
    active: r.active,
    matches30d,
    updatedAt: r.updatedAt.toISOString(),
  };
}

