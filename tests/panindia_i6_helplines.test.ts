import { describe, it, expect } from 'vitest';
import { INDIA_NATIONAL_HELPLINES, getHelplinesForState } from '../src/data/indiaHelplines';

describe('Pan-India I6: official helpline registry', () => {
  it('contains all required verified national numbers with sources and dates', () => {
    const numbers = INDIA_NATIONAL_HELPLINES.map((h) => h.number);
    for (const required of ['112', '181', '1091', '14490', '7827170170', '1098', '108', '1930']) {
      expect(numbers).toContain(required);
    }
    for (const entry of INDIA_NATIONAL_HELPLINES) {
      expect(entry.number).toMatch(/^\d{3,10}$/);
      expect(entry.sourceUrl).toMatch(/^https:\/\//);
      expect(entry.verifiedDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('honestly marks state-specific numbers as unverified while returning national 112/181', () => {
    const res = getHelplinesForState('Assam');
    expect(res.stateSpecificVerified).toBe(false);
    expect(res.helplines.some((h) => h.number === '112')).toBe(true);
    expect(res.note).toContain('Assam');
    expect(res.note.toLowerCase()).toContain('112');
  });
});
