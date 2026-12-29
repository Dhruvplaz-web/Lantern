import {
  CitizenReport,
  CrimeProneZone,
  DarkSpotRecord,
  MunicipalRoadProject,
  MunicipalTicket
} from '../../types/routing';
import { PUNE_DARK_SPOTS } from '../../data/civicAdminData';

/**
 * Sample-only dataset for the Civic Admin DEMO dashboard.
 * All rows, figures, budgets, incident counts, and tickets below are illustrative placeholders
 * and do NOT represent live municipal telemetry, official records, or /api/civic data.
 */
export const SAMPLE_DEMO_NOTICE = 'DEMO – sample data only. Not official municipal records or live telemetry.';

export const SAMPLE_DARK_SPOTS: DarkSpotRecord[] = PUNE_DARK_SPOTS;

export const SAMPLE_MUNICIPAL_TICKETS: MunicipalTicket[] = [
  {
    id: 'TICK-4091',
    title: 'Sample: 3 Continuous Lampposts Dark near Tathawade College Corner',
    category: 'broken_lamp',
    locationName: 'JSPM Back Gate, Tathawade',
    ward: 'PCMC Ward 21',
    reportedAt: 'Sample entry · 21:15',
    status: 'pending',
    upvotes: 12,
    edgeId: 'edge_jspm_dark_cut'
  },
  {
    id: 'TICK-4087',
    title: 'Sample: Transformer Trip Causing Dark Stretch on Baner High Street',
    category: 'power_trip',
    locationName: 'Opposite Balewadi Phata, Baner',
    ward: 'PMC Ward 9',
    reportedAt: 'Sample entry · 20:40',
    status: 'in_progress',
    upvotes: 28,
    edgeId: 'edge_baner_phata_to_mid'
  },
  {
    id: 'TICK-4074',
    title: 'Sample: Overgrown Banyan Tree Blocking Streetlight Visibility',
    category: 'vegetation_block',
    locationName: 'Near Pashan Lake Road',
    ward: 'PMC Ward 9',
    reportedAt: 'Sample entry · 19:30',
    status: 'resolved',
    upvotes: 7,
    edgeId: 'edge_pashan_to_chandani'
  }
];

export const SAMPLE_ROAD_PROJECTS: MunicipalRoadProject[] = [
  {
    id: 'ROAD-DEMO-01',
    name: 'Baner-Pashan Link Road Asphalting & Ducting (Sample)',
    ward: 'PMC Ward 9 (Baner-Balewadi-Pashan)',
    status: 'in_progress',
    budgetINR: '₹ 3.20 Cr (sample)',
    completionPercent: 72,
    contractor: 'Sample Contractor A',
    roadQualityIndex: 82,
    targetDate: 'Oct 2026',
    edgeId: 'edge_baner_mid_to_south',
    coordinates: [
      [18.5582, 73.7885],
      [18.5510, 73.7960],
      [18.5420, 73.8050]
    ]
  },
  {
    id: 'ROAD-DEMO-02',
    name: 'Tathawade to Bhujbal Chowk Streetlight & Drainage Corridor (Sample)',
    ward: 'PCMC Ward 21 (Tathawade-Punawale)',
    status: 'in_progress',
    budgetINR: '₹ 5.40 Cr (sample)',
    completionPercent: 45,
    contractor: 'Sample Contractor B',
    roadQualityIndex: 64,
    targetDate: 'Dec 2026',
    edgeId: 'edge_nh48_tathawade_to_wakad',
    coordinates: [
      [18.6186, 73.7483],
      [18.6100, 73.7550],
      [18.6015, 73.7650]
    ]
  },
  {
    id: 'ROAD-DEMO-03',
    name: 'Hinjawadi Phase 1 to Wakad Flyover Resurfacing (Sample)',
    ward: 'PCMC Ward 24 (Wakad-Hinjawadi Link)',
    status: 'planning',
    budgetINR: '₹ 2.10 Cr (sample)',
    completionPercent: 15,
    contractor: 'Sample Contractor C',
    roadQualityIndex: 58,
    targetDate: 'Jan 2027',
    edgeId: 'edge_wakad_to_baner_phata',
    coordinates: [
      [18.6015, 73.7650],
      [18.5800, 73.7740],
      [18.5680, 73.7810]
    ]
  },
  {
    id: 'ROAD-DEMO-04',
    name: 'Kothrud Paud Road Underpass Surface Work (Sample)',
    ward: 'PMC Ward 12 (Kothrud-Bavdhan)',
    status: 'completed',
    budgetINR: '₹ 4.75 Cr (sample)',
    completionPercent: 100,
    contractor: 'Sample Contractor D',
    roadQualityIndex: 94,
    targetDate: 'Aug 2026',
    edgeId: 'edge_chandani_to_kothrud',
    coordinates: [
      [18.5080, 73.7920],
      [18.5085, 73.8040]
    ]
  }
];

export const SAMPLE_CRIME_ZONES: CrimeProneZone[] = [
  {
    id: 'ZONE-DEMO-01',
    zoneName: 'Sus Khind Pass Stretch (Sample)',
    ward: 'PMC Ward 9 / Bavdhan Boundary',
    policeChowki: 'Sample Beat Area A',
    riskLevel: 'critical',
    incidentTypes: ['Low lighting', 'Isolated stretch'],
    pastIncidents30d: 5,
    patrolFrequency: 'Sample patrol note',
    safetyAction: 'Evaluate high-mast solar lighting and signage (sample)',
    edgeId: 'edge_service_to_sus_alley',
    coordinates: [
      [18.5850, 73.7660],
      [18.5620, 73.7690],
      [18.5410, 73.7730]
    ]
  },
  {
    id: 'ZONE-DEMO-02',
    zoneName: 'Tathawade Interior Cut (Sample)',
    ward: 'PCMC Ward 21 (Tathawade-Punawale)',
    policeChowki: 'Sample Beat Area B',
    riskLevel: 'critical',
    incidentTypes: ['Unlit blind corner', 'Sparse footfall'],
    pastIncidents30d: 4,
    patrolFrequency: 'Sample patrol note',
    safetyAction: 'Review LED fixture spacing and vegetation clearance (sample)',
    edgeId: 'edge_jspm_dark_cut',
    coordinates: [
      [18.6186, 73.7483],
      [18.6170, 73.7540],
      [18.6145, 73.7585]
    ]
  },
  {
    id: 'ZONE-DEMO-03',
    zoneName: 'Wakad Back-Alley Connector (Sample)',
    ward: 'PCMC Ward 24 (Wakad-Hinjawadi Link)',
    policeChowki: 'Sample Beat Area C',
    riskLevel: 'high',
    incidentTypes: ['Surface hazard', 'Limited lighting'],
    pastIncidents30d: 3,
    patrolFrequency: 'Sample patrol note',
    safetyAction: 'Assess grid extension feasibility from junction (sample)',
    edgeId: 'edge_dark_cut_to_service',
    coordinates: [
      [18.6145, 73.7585],
      [18.6010, 73.7620],
      [18.5850, 73.7660]
    ]
  },
  {
    id: 'ZONE-DEMO-04',
    zoneName: 'Pashan-Chandani Hill Curve (Sample)',
    ward: 'PMC Ward 12 (Kothrud-Bavdhan)',
    policeChowki: 'Sample Beat Area D',
    riskLevel: 'moderate',
    incidentTypes: ['Aging streetlamps', 'Curve visibility'],
    pastIncidents30d: 2,
    patrolFrequency: 'Sample patrol note',
    safetyAction: 'Schedule lamp replacement audit (sample)',
    edgeId: 'edge_sus_alley_to_chandani',
    coordinates: [
      [18.5410, 73.7730],
      [18.5240, 73.7820],
      [18.5080, 73.7920]
    ]
  }
];

export const SAMPLE_CITIZEN_REPORTS: CitizenReport[] = [
  {
    id: 'SAMPLE-CR-01',
    category: 'broken_lamp',
    title: 'Sample report: 3 streetlamps reported dark on link lane',
    description: 'Illustrative placeholder entry showing how a lighting outage report appears in triage.',
    coordinates: [18.6186, 73.7483],
    reportedAt: 1735000000000,
    status: 'pending',
    upvotes: 19,
    urgency: 'high',
    landmarkName: 'JSPM Back Gate area, Tathawade (sample)'
  },
  {
    id: 'SAMPLE-CR-02',
    category: 'cctv_blindspot',
    title: 'Sample report: poorly lit underpass near flyover junction',
    description: 'Illustrative placeholder entry showing triage filtering and local status changes.',
    coordinates: [18.6015, 73.7650],
    reportedAt: 1734990000000,
    status: 'investigating',
    upvotes: 24,
    urgency: 'high',
    landmarkName: 'Bhujbal Chowk area, Wakad (sample)'
  },
  {
    id: 'SAMPLE-CR-03',
    category: 'pothole_hazard',
    title: 'Sample report: unbarricaded road cut near junction',
    description: 'Illustrative placeholder entry demonstrating medium-urgency citizen report review.',
    coordinates: [18.5680, 73.7810],
    reportedAt: 1734980000000,
    status: 'pending',
    upvotes: 11,
    urgency: 'medium',
    landmarkName: 'Baner High Street area (sample)'
  }
];
