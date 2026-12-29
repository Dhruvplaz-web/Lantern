/**
 * Official-source-linked Pune emergency POIs for EmergencySosModal / local lookups.
 * Unverified placeholder entries (pharmacies with guessed numbers, fuel pumps,
 * closed-night cafes and metro lines) have been removed.
 */
export interface PunePoi {
  id: string;
  name: string;
  category: 'hospital' | 'pharmacy' | 'police' | 'cafe' | 'transit' | 'fuel';
  coordinates: [number, number];
  address: string;
  openHours: string;
  phone?: string;
  sourceLabel: string;
  sourceUrl: string;
  is24x7?: boolean;
}

export const PUNE_CATEGORIZED_POIS: PunePoi[] = [
  {
    id: 'haven_hosp_ruby_hall_hinjawadi',
    name: 'Ruby Hall Clinic Hinjawadi',
    category: 'hospital',
    coordinates: [18.5925, 73.7341],
    address: 'Rajiv Gandhi Infotech Park, Phase 1, Hinjawadi, Pune - 411057',
    openHours: 'Open 24 hours',
    phone: '020-66999999',
    sourceLabel: 'Ruby Hall Clinic (hinjawadi.rubyhall.com)',
    sourceUrl: 'https://hinjawadi.rubyhall.com',
    is24x7: true
  },
  {
    id: 'haven_hosp_jupiter_baner',
    name: 'Jupiter Hospital',
    category: 'hospital',
    coordinates: [18.5657, 73.7860],
    address: 'Baner, Pune - 411045',
    openHours: 'Open 24 hours',
    phone: '020-27992799',
    sourceLabel: 'Jupiter Hospital (jupiterhospital.com)',
    sourceUrl: 'https://www.jupiterhospital.com',
    is24x7: true
  },
  {
    id: 'haven_hosp_sahyadri_deccan',
    name: 'Sahyadri Super Speciality Hospital (Deccan)',
    category: 'hospital',
    coordinates: [18.5130, 73.8393],
    address: 'Plot No. 30 C, Karve Road, Erandwane, Pune - 411004',
    openHours: 'Open 24 hours',
    phone: '020-67213000',
    sourceLabel: 'Sahyadri Hospitals (sahyadrihospital.com)',
    sourceUrl: 'https://www.sahyadrihospital.com',
    is24x7: true
  },
  {
    id: 'haven_police_hinjawadi',
    name: 'Hinjawadi Police Station',
    category: 'police',
    coordinates: [18.5912, 73.7389],
    address: 'Rajiv Gandhi Infotech Park, Phase 1, Hinjawadi, Pune',
    openHours: 'Open 24 hours',
    phone: '020-22934622',
    sourceLabel: 'Pimpri-Chinchwad Police (pcpc.gov.in)',
    sourceUrl: 'https://pcpc.gov.in',
    is24x7: true
  },
  {
    id: 'haven_police_kothrud',
    name: 'Kothrud Police Station',
    category: 'police',
    coordinates: [18.5074, 73.8077],
    address: 'Survey No. 84, Near Wanaz Company, Paud Road, Kothrud, Pune - 411029',
    openHours: 'Open 24 hours',
    phone: '020-25447427',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    is24x7: true
  },
  {
    id: 'haven_police_chatushrungi',
    name: 'Chatushrungi Police Station',
    category: 'police',
    coordinates: [18.5365, 73.8315],
    address: 'Ganeshkhind Road, In front of Raj Bhavan, Pune - 411007',
    openHours: 'Open 24 hours',
    phone: '020-25655335',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    is24x7: true
  }
];
