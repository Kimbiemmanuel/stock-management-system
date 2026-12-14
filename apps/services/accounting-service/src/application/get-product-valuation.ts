import type { Request } from 'express';
import type { AccountingAuthorizationPort } from './authorization.js';
import type { AccountingValuationReader } from './consume-accounting-fact.js';
import type { CurrencyPolicy } from './currency-policy.js';
import { parseExactRational } from './currency-policy.js';

export class GetProductValuation {
  constructor(
    private readonly authorization: AccountingAuthorizationPort,
    private readonly reader: AccountingValuationReader,
    private readonly currencyPolicy: CurrencyPolicy | null,
  ) {}

  async execute(request: Request, siteId: string, productId: string) {
    const caller = await this.authorization.authorize(request, 'accounting:valuation:read', siteId);
    if (!caller) throw new Error('Accounting access denied');
    if (!caller.siteIds.includes(siteId)) throw new Error('Accounting access denied');
    if (!this.currencyPolicy) throw new Error('Currency policy is not configured');
    const valuation = await this.reader.getValuation(siteId, productId);
    if (!valuation) return null;
    if (valuation.completeness === 'INCOMPLETE' || valuation.quantity === null || valuation.inventoryValue === null) {
      return {
        ...valuation,
        inventoryValue: null,
        averageUnitCost: null,
        policyVersion: this.currencyPolicy.version(valuation.currency),
      };
    }
    return {
      ...valuation,
      inventoryValue: this.currencyPolicy.round(parseExactRational(valuation.inventoryValue), valuation.currency),
      averageUnitCost: valuation.averageUnitCost === null ? null : this.currencyPolicy.round(parseExactRational(valuation.averageUnitCost), valuation.currency),
      policyVersion: this.currencyPolicy.version(valuation.currency),
    };
  }
}
