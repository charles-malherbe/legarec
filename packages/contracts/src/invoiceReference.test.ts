import { describe, expect, it } from 'vitest';
import { invoiceReferenceText, withInvoiceReferences } from './creditors';

describe('invoice reference (21/12/2026)', () => {
  it('is shown in two blocks of four', () => {
    expect(invoiceReferenceText('LGR-7KQ2MZ9P')).toBe('LGR-7KQ2-MZ9P');
    expect(invoiceReferenceText('LGR-2026-00142')).toBe('LGR-2026-00142');
    expect(invoiceReferenceText('F-2026-0712')).toBe('F-2026-0712');
  });

  it('is found however it is typed, and a case reference is left alone', () => {
    for (const typed of ['LGR-7KQ2-MZ9P', 'lgr 7kq2 mz9p', 'LGR7KQ2MZ9P', 'Lgr-7kq2mz9p']) expect(withInvoiceReferences(typed)).toBe('LGR-7KQ2MZ9P');
    expect(withInvoiceReferences('virement lgr 7kq2-mz9p merci')).toBe('virement LGR-7KQ2MZ9P merci');
    expect(withInvoiceReferences('LGR-2026-00142')).toBe('LGR-2026-00142');
    expect(withInvoiceReferences('LGR-2026-23456')).toBe('LGR-2026-23456');
  });
});
