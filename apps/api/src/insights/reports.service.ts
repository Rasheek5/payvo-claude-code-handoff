import { Injectable } from '@nestjs/common';
import type { Prisma } from '@payvo/db';
import { REPORT_MAX_ROWS, fromMinor, invoiceNumber, type Currency, type ReportQuery, type ReportType } from '@payvo/schemas';
import { AuditService, type Actor } from '../audit/audit.service.js';
import { addDays, isoDay, utcDay } from '../common/dates.js';
import type { RequestMeta } from '../common/request-meta.js';
import { PrismaService } from '../prisma/prisma.service.js';

type Cell = string | number | null;
type Row = Cell[];

/** Rows are read in pages of this size, keyset-ordered by id. */
const PAGE = 1000;

/**
 * Spreadsheet apps run cells that start with = + - @ (or a tab / CR) as formulas. Text from
 * merchants and customers is prefixed with ' so a report can never execute anything; numbers
 * are written as plain numbers.
 */
function cell(v: Cell): string {
  if (v === null) return '';
  if (typeof v === 'number') return String(v);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
const line = (r: Row) => r.map(cell).join(',');
const money = (minor: bigint | number | null | undefined, currency: string) => (minor === null || minor === undefined ? null : fromMinor(Number(minor), currency as Currency));
const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;

export interface Report {
  filename: string;
  csv: string;
  rows: number;
  truncated: boolean;
}

/** Admin → Reports: CSV exports. Every export is audited with its filters. */
@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async export(type: ReportType, q: ReportQuery, actor: Actor, meta: RequestMeta): Promise<Report> {
    const range = { gte: utcDay(q.from), lt: addDays(utcDay(q.to), 1) };
    const merchant = q.merchantId ? { merchantId: q.merchantId } : {};
    const { header, rows } = await this.build(type, q, range, merchant);
    const truncated = rows.length > REPORT_MAX_ROWS;
    const body = rows.slice(0, REPORT_MAX_ROWS);
    await this.audit.record({ actor, action: 'report.exported', entityType: 'Report', entityId: type, after: { ...q, rows: body.length, truncated }, meta });
    return {
      filename: `payvo-${type.replace('_', '-')}-${q.mode}-${q.from}-to-${q.to}.csv`,
      csv: [line(header), ...body.map(line)].join('\r\n') + '\r\n',
      rows: body.length,
      truncated,
    };
  }

  private async build(type: ReportType, q: ReportQuery, createdAt: Prisma.DateTimeFilter, merchant: { merchantId?: string }): Promise<{ header: string[]; rows: Row[] }> {
    switch (type) {
      case 'payments':
        return {
          header: ['payment_id', 'created_at', 'merchant', 'status', 'method', 'country', 'currency', 'amount', 'amount_refunded', 'reference', 'customer_email', 'processor', 'vendor_reference', 'vendor_fee', 'vendor_fee_rate', 'risk_score', 'settlement_id'],
          rows: await this.pages((cursor) =>
            this.prisma.payment
              .findMany({ where: { mode: q.mode, createdAt, ...merchant }, include: { merchant: { select: { legalName: true } }, vendor: { select: { name: true } } }, ...cursor })
              .then((ps) =>
                ps.map((p) => ({
                  id: p.id,
                  row: [p.id, iso(p.createdAt), p.merchant.legalName, p.status, p.method, p.country, p.currency, money(p.amount, p.currency), money(p.amountRefunded, p.currency), p.reference, p.customerEmail, p.vendor?.name ?? null, p.vendorReference, money(p.vendorFee, p.currency), p.vendorFeeRate?.toFixed(4) ?? null, p.riskScore, p.settlementId],
                })),
              ),
          ),
        };
      case 'refunds':
        return {
          header: ['refund_id', 'created_at', 'merchant', 'payment_id', 'status', 'currency', 'amount', 'reason', 'requested_by', 'vendor_reference', 'settlement_id'],
          rows: await this.pages((cursor) =>
            this.prisma.refund
              .findMany({ where: { mode: q.mode, createdAt, ...merchant }, include: { merchant: { select: { legalName: true } } }, ...cursor })
              .then((rs) =>
                rs.map((r) => ({
                  id: r.id,
                  row: [r.id, iso(r.createdAt), r.merchant.legalName, r.paymentId, r.status, r.currency, money(r.amount, r.currency), r.reason, r.createdByAdminId ? 'payvo_staff' : 'merchant_api', r.vendorReference, r.settlementId],
                })),
              ),
          ),
        };
      case 'settlements':
        return {
          header: ['settlement_id', 'created_at', 'merchant', 'currency', 'cutoff_date', 'payments', 'refunds', 'gross', 'refunded', 'vendor_fees', 'net', 'status', 'paid_at', 'paid_reference', 'bank'],
          rows: await this.pages((cursor) =>
            this.prisma.settlement
              .findMany({ where: { mode: q.mode, createdAt, ...merchant }, include: { merchant: { select: { legalName: true } } }, ...cursor })
              .then((ss) =>
                ss.map((s) => ({
                  id: s.id,
                  row: [s.id, iso(s.createdAt), s.merchant.legalName, s.currency, isoDay(s.cutoffDate), s.paymentCount, s.refundCount, money(s.gross, s.currency), money(s.refunds, s.currency), money(s.fees, s.currency), money(s.net, s.currency), s.status, iso(s.paidAt), s.paidReference, s.bankName && s.bankLast4 ? `${s.bankName} ••${s.bankLast4}` : null],
                })),
              ),
          ),
        };
      case 'vendor_costs':
        return {
          header: ['payment_id', 'succeeded_at', 'merchant', 'vendor', 'method', 'currency', 'amount', 'vendor_fee', 'fee_rate_percent', 'fixed_fee', 'fixed_fee_currency'],
          rows: await this.pages((cursor) =>
            this.prisma.payment
              .findMany({
                where: { mode: q.mode, status: 'succeeded', succeededAt: createdAt, vendorFee: { not: null }, ...merchant },
                include: { merchant: { select: { legalName: true } }, vendor: { select: { name: true } } },
                ...cursor,
              })
              .then((ps) =>
                ps.map((p) => ({
                  id: p.id,
                  row: [p.id, iso(p.succeededAt), p.merchant.legalName, p.vendor?.name ?? null, p.method, p.currency, money(p.amount, p.currency), money(p.vendorFee, p.currency), p.vendorFeeRate?.toFixed(4) ?? null, money(p.vendorFeeFixed, p.vendorFeeFixedCurrency ?? p.currency), p.vendorFeeFixedCurrency],
                })),
              ),
          ),
        };
      case 'invoices':
        // Payvo's own invoices have no test mode.
        return {
          header: ['invoice', 'issued_at', 'merchant', 'description', 'currency', 'amount', 'status', 'due_at', 'paid_at', 'paid_via', 'paid_reference'],
          rows: await this.pages((cursor) =>
            this.prisma.invoice
              .findMany({ where: { issuedAt: createdAt, ...merchant }, include: { merchant: { select: { legalName: true } } }, ...cursor })
              .then((is) =>
                is.map((i) => ({
                  id: i.id,
                  row: [invoiceNumber(i.seq, i.issuedAt), iso(i.issuedAt), i.merchant.legalName, i.description, i.currency, money(i.amount, i.currency), i.status, iso(i.dueAt), iso(i.paidAt), i.paidVia, i.paidReference ?? i.paymentId],
                })),
              ),
          ),
        };
      case 'mandates':
        return {
          header: ['mandate_id', 'created_at', 'merchant', 'method', 'status', 'currency', 'max_amount', 'frequency', 'reference', 'customer_email', 'valid_until', 'activated_at', 'canceled_at'],
          rows: await this.pages((cursor) =>
            this.prisma.mandate
              .findMany({ where: { mode: q.mode, createdAt, ...merchant }, include: { merchant: { select: { legalName: true } } }, ...cursor })
              .then((ms) =>
                ms.map((m) => ({
                  id: m.id,
                  row: [m.id, iso(m.createdAt), m.merchant.legalName, m.method, m.status, m.currency, money(m.maxAmount, m.currency), m.frequency, m.reference, m.customerEmail, m.validUntil ? isoDay(m.validUntil) : null, iso(m.activatedAt), iso(m.canceledAt)],
                })),
              ),
          ),
        };
    }
  }

  /** Reads pages ordered by id until done or one row past the cap (to know it was cut). */
  private async pages(fetch: (cursor: { orderBy: { id: 'asc' }; take: number; cursor?: { id: string }; skip?: number }) => Promise<{ id: string; row: Row }[]>): Promise<Row[]> {
    const rows: Row[] = [];
    let after: string | undefined;
    while (rows.length <= REPORT_MAX_ROWS) {
      const page = await fetch({ orderBy: { id: 'asc' }, take: PAGE, ...(after ? { cursor: { id: after }, skip: 1 } : {}) });
      rows.push(...page.map((p) => p.row));
      if (page.length < PAGE) break;
      after = page.at(-1)!.id;
    }
    return rows;
  }
}
