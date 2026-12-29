import { SafeHaven } from '../types/routing';

/**
 * Official-source-linked directory entries for Pune & PCMC.
 * Only entries whose exact phone page was verified carry confirmationStatus: 'confirmed'
 * with the exact URL where the phone number appears. Entries with only a homepage or
 * JS portal (no verified direct-phone page) are marked confirmationStatus: 'unconfirmed'.
 */
export const PUNE_SAFE_HAVENS: SafeHaven[] = [
  // ==========================================
  // POLICE STATIONS (Homepage-only -> Unconfirmed)
  // ==========================================
  {
    id: 'haven_police_hinjawadi',
    name: 'Hinjawadi Police Station',
    type: 'police',
    coordinates: [18.5912, 73.7389],
    address: 'Rajiv Gandhi Infotech Park, Phase 1, Hinjawadi, Pune',
    timing: 'Open 24 hours',
    contact: '020-22934622',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pimpri-Chinchwad Police (pcpc.gov.in)',
    sourceUrl: 'https://pcpc.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_chatushrungi',
    name: 'Chatushrungi Police Station',
    type: 'police',
    coordinates: [18.5365, 73.8315],
    address: 'Ganeshkhind Road, In front of Raj Bhavan, Pune - 411007',
    timing: 'Open 24 hours',
    contact: '020-25655335',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_kothrud',
    name: 'Kothrud Police Station',
    type: 'police',
    coordinates: [18.5074, 73.8077],
    address: 'Survey No. 84, Near Wanaz Company, Paud Road, Kothrud, Pune - 411029',
    timing: 'Open 24 hours',
    contact: '020-25447427',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_shivajinagar',
    name: 'Shivajinagar Police Station',
    type: 'police',
    coordinates: [18.5314, 73.8446],
    address: 'FC Road, Shivajinagar, Pune - 411005',
    timing: 'Open 24 hours',
    contact: '020-25536263',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_swargate',
    name: 'Swargate Police Station',
    type: 'police',
    coordinates: [18.5018, 73.8585],
    address: 'Near Nehru Stadium, Opposite Swargate ST Stand, Pune - 411042',
    timing: 'Open 24 hours',
    contact: '020-24452769',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_deccan',
    name: 'Deccan Gymkhana Police Station',
    type: 'police',
    coordinates: [18.5185, 73.8420],
    address: 'Prabhat Road, Deccan Gymkhana, Pune - 411004',
    timing: 'Open 24 hours',
    contact: '020-25675005',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pune City Police (punepolice.gov.in)',
    sourceUrl: 'https://punepolice.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_police_pimpri',
    name: 'Pimpri Police Station',
    type: 'police',
    coordinates: [18.6250, 73.8020],
    address: 'Old Mumbai-Pune Highway, Pimpri, Pune',
    timing: 'Open 24 hours',
    contact: '020-27472218',
    is24x7: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Pimpri-Chinchwad Police (pcpc.gov.in)',
    sourceUrl: 'https://pcpc.gov.in',
    confirmationStatus: 'unconfirmed'
  },

  // ==========================================
  // 24/7 HOSPITALS (Exact Phone Pages Verified; Sahyadri Unconfirmed)
  // ==========================================
  {
    id: 'haven_hosp_sassoon',
    name: 'Sassoon General Hospital (B.J. Govt Medical College)',
    type: 'hospital',
    coordinates: [18.5258, 73.8698],
    address: 'Near Pune Railway Station, Sangamvadi, Pune - 411001',
    timing: 'Open 24 hours',
    contact: '020-26128000',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'B.J. Govt Medical College & Sassoon Hospitals Contact Page',
    sourceUrl: 'https://www.yellowfeverbjgmc.org/contact_us.html',
    confirmationStatus: 'confirmed'
  },
  {
    id: 'haven_hosp_jupiter_baner',
    name: 'Jupiter Hospital',
    type: 'hospital',
    coordinates: [18.5657, 73.7860],
    address: 'Baner, Pune - 411045',
    timing: 'Open 24 hours',
    contact: '020-27992799',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Jupiter Hospital Pune Contact Page',
    sourceUrl: 'https://www.jupiterhospital.com/pune/contact/',
    confirmationStatus: 'confirmed'
  },
  {
    id: 'haven_hosp_manipal_baner',
    name: 'Manipal Hospital Baner',
    type: 'hospital',
    coordinates: [18.5664, 73.7696],
    address: 'Baner, Pune - 411045',
    timing: 'Open 24 hours',
    contact: '020-68138888',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Manipal Hospitals Baner Contact Page',
    sourceUrl: 'https://www.manipalhospitals.com/baner/contact-us/',
    confirmationStatus: 'confirmed'
  },
  {
    id: 'haven_hosp_sahyadri_deccan',
    name: 'Sahyadri Super Speciality Hospital (Deccan)',
    type: 'hospital',
    coordinates: [18.5130, 73.8393],
    address: 'Plot No. 30 C, Karve Road, Erandwane, Pune - 411004',
    timing: 'Open 24 hours',
    contact: '020-67213000',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Sahyadri Hospitals (sahyadrihospital.com)',
    sourceUrl: 'https://sahyadrihospital.com',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_hosp_ruby_hall_hinjawadi',
    name: 'Ruby Hall Clinic Hinjawadi',
    type: 'hospital',
    coordinates: [18.5925, 73.7341],
    address: 'Rajiv Gandhi Infotech Park, Phase 1, Hinjawadi, Pune - 411057',
    timing: 'Open 24 hours',
    contact: '020-66999999',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Ruby Hall Clinic Hinjawadi Contact Page',
    sourceUrl: 'https://hinjawadi.rubyhall.com/contact-us/',
    confirmationStatus: 'confirmed'
  },
  {
    id: 'haven_hosp_lifepoint_wakad',
    name: 'Lifepoint Multispecialty Hospital',
    type: 'hospital',
    coordinates: [18.6010, 73.7610],
    address: 'Mumbai-Bangalore Highway, Shankar Kalat Nagar, Wakad, Pune - 411057',
    timing: 'Open 24 hours',
    contact: '020-66434343',
    is24x7: true,
    isEmergency: true,
    hoursConfidence: 'verified_24_7',
    source: 'curated',
    sourceLabel: 'Lifepoint Hospital Contact Page',
    sourceUrl: 'https://www.lifepointhospital.in/contact/',
    confirmationStatus: 'confirmed'
  },

  // ==========================================
  // SAKHI ONE STOP CENTRES (Ministry of WCD OSC Directory)
  // ==========================================
  {
    id: 'haven_sakhi_pune_1',
    name: 'Sakhi One Stop Centre (Pune-1, Shivajinagar)',
    type: 'women_shelter',
    coordinates: [18.5331, 73.8488],
    address: 'Dalvi Hospital premises, Near ST Stand, Shivajinagar, Pune - 411005',
    timing: 'Hours unverified (confirm via 181 / direct phone)',
    contact: '7775899197',
    is24x7: false,
    hoursConfidence: 'likely',
    source: 'curated',
    sourceLabel: 'Ministry of WCD (wcd.gov.in)',
    sourceUrl: 'https://wcd.gov.in',
    confirmationStatus: 'unconfirmed'
  },
  {
    id: 'haven_sakhi_pune_2',
    name: 'Sakhi One Stop Centre (Pune-2, Yerawada)',
    type: 'women_shelter',
    coordinates: [18.5456, 73.8838],
    address: '1st Floor, Rajiv Gandhi Hospital, Phule Nagar, Yerawada, Pune - 411006',
    timing: 'Hours unverified (confirm via 181 / direct phone)',
    contact: '7387934588',
    is24x7: false,
    hoursConfidence: 'likely',
    source: 'curated',
    sourceLabel: 'Ministry of WCD One Stop Centre Directory XLSX (wcd.gov.in)',
    sourceUrl: 'https://wcd.gov.in/documents/uploaded/1719920005_9NAs3KlT9d.xlsx',
    confirmationStatus: 'confirmed'
  }
];

export const MAHARASHTRA_SAFE_HAVENS = PUNE_SAFE_HAVENS;
