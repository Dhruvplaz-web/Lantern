/**
 * Official pan-India emergency and support helpline directory.
 *
 * Honesty rules:
 * - Every number listed here is verified from official Government of India sources
 *   (verifiedDate: 2026-12-28).
 * - Unverified state-specific numbers are intentionally omitted; callers in any
 *   state/UT are pointed to unified national ERSS 112 and Women Helpline 181 rather
 *   than guessing or copying stale third-party directories.
 */

export interface HelplineEntry {
  readonly id: string;
  readonly number: string;
  readonly name: string;
  readonly purpose: string;
  readonly scope: 'national';
  readonly hours: '24x7' | 'varies_by_state';
  readonly sourceUrl: string;
  readonly verifiedDate: string;
}

export const INDIA_NATIONAL_HELPLINES: readonly HelplineEntry[] = [
  {
    id: 'erss_112',
    number: '112',
    name: 'National Emergency Response (ERSS)',
    purpose: 'Unified emergency helpline for police, fire, medical, and disaster response across India.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://112.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'women_181',
    number: '181',
    name: 'Women Helpline',
    purpose: '24x7 crisis support, rescue referral, counselling, and legal assistance for women facing violence or harassment.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://wcd.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'women_distress_1091',
    number: '1091',
    name: 'Women Distress Helpline (Police)',
    purpose: 'Police-linked distress helpline for immediate assistance (availability may redirect to 112 in some states).',
    scope: 'national',
    hours: 'varies_by_state',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'ncw_14490',
    number: '14490',
    name: 'National Commission for Women (Short Code)',
    purpose: 'Toll-free digital helpline operated by NCW for grievances, counselling, and police/legal referral.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://pib.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'ncw_7827170170',
    number: '7827170170',
    name: 'National Commission for Women (24x7)',
    purpose: 'NCW 24x7 helpline number for women in distress and complaint registration.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://pib.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'childline_1098',
    number: '1098',
    name: 'Child Helpline (CHILDLINE)',
    purpose: '24x7 toll-free emergency outreach for children in need of care, protection, or rescue.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://wcd.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'ambulance_108',
    number: '108',
    name: 'Emergency Medical Ambulance / Disaster',
    purpose: 'Emergency medical ambulance and disaster response (integrated with 112 in ERSS states).',
    scope: 'national',
    hours: 'varies_by_state',
    sourceUrl: 'https://www.india.gov.in/',
    verifiedDate: '2026-12-28',
  },
  {
    id: 'cybercrime_1930',
    number: '1930',
    name: 'National Cyber Crime Helpline',
    purpose: 'Ministry of Home Affairs helpline for online fraud, cyberstalking, and financial cybercrime.',
    scope: 'national',
    hours: '24x7',
    sourceUrl: 'https://cybercrime.gov.in/',
    verifiedDate: '2026-12-28',
  },
] as const;

export function getHelplinesForState(stateName?: string | null): {
  state: string | null;
  helplines: readonly HelplineEntry[];
  stateSpecificVerified: boolean;
  note: string;
} {
  const normalized = stateName?.trim() || null;
  return {
    state: normalized,
    helplines: INDIA_NATIONAL_HELPLINES,
    stateSpecificVerified: false,
    note: normalized
      ? `Showing official national helplines for ${normalized}. State-specific commission numbers are omitted until independently verified from official state portals; dial 112 for immediate local dispatch.`
      : 'Showing official national helplines. Dial 112 for immediate local emergency dispatch anywhere in India.',
  };
}
