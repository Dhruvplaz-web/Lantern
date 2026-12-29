import { fetchMapplsAutosuggest } from './mapplsRoutingService';
import { readCachedGps, writeCachedGps } from './gpsCache';
import { BoundedTtlCache } from '../utils/boundedCache';

export const INDIA_NEUTRAL_CENTER: [number, number] = [22.5937, 78.9629];
export const INDIA_NEUTRAL_ZOOM = 5;

export const INDIA_BBOX = {
  minLng: 68.0,
  minLat: 6.5,
  maxLng: 97.5,
  maxLat: 37.5
} as const;

export function isWithinIndia(coords: [number, number]): boolean {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const [lat, lng] = coords;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  return (
    lat >= INDIA_BBOX.minLat &&
    lat <= INDIA_BBOX.maxLat &&
    lng >= INDIA_BBOX.minLng &&
    lng <= INDIA_BBOX.maxLng
  );
}

export type MaharashtraRegion = 
  | 'all'
  | 'pune' 
  | 'mumbai' 
  | 'western' 
  | 'north' 
  | 'marathwada' 
  | 'vidarbha' 
  | 'statewide';

export interface PuneLocation {
  id: string;
  name: string;
  subtitle: string;
  coordinates: [number, number]; // [lat, lng]
  category: 'college' | 'transit' | 'it_hub' | 'landmark' | 'residential' | 'statewide' | 'district_hq';
  region?: MaharashtraRegion;
  eLoc?: string;
  source?: 'mappls' | 'photon' | 'nominatim' | 'curated';
}

export type StatewideLocation = PuneLocation;

export interface StrategicCorridor {
  id: string;
  name: string;
  badge: string;
  highway: string;
  originId: string;
  destId: string;
}

// Comprehensive landmark and 36-district administrative headquarters database across Maharashtra
export const MAHARASHTRA_LANDMARKS: PuneLocation[] = [
  // ==============================================================================
  // 1. PUNE METROPOLITAN REGION (PMRDA)
  // ==============================================================================
  {
    id: 'loc_jspm_tathawade',
    name: 'JSPM RSCOE Tathawade',
    subtitle: 'Mumbai-Bangalore Highway, Tathawade, Pimpri-Chinchwad, Pune',
    coordinates: [18.6186, 73.7483],
    category: 'college',
    region: 'pune'
  },
  {
    id: 'loc_bhumkar_chowk',
    name: 'Bhumkar Chowk Junction',
    subtitle: 'Wakad-Tathawade Bypass, NH-48 Corridor, Pune',
    coordinates: [18.6085, 73.7540],
    category: 'landmark',
    region: 'pune'
  },
  {
    id: 'loc_hinjawadi_phase1',
    name: 'Hinjawadi Phase 1 (Infosys Circle)',
    subtitle: 'Rajiv Gandhi Infotech Park, Hinjawadi, Pune',
    coordinates: [18.5912, 73.7389],
    category: 'it_hub',
    region: 'pune'
  },
  {
    id: 'loc_balewadi_highstreet',
    name: 'Balewadi High Street',
    subtitle: 'Near Balewadi Sports Complex, Baner, Pune',
    coordinates: [18.5775, 73.7695],
    category: 'landmark',
    region: 'pune'
  },
  {
    id: 'loc_baner_phata',
    name: 'Baner Phata Commercial Hub',
    subtitle: 'Baner Road, Near Wellness Forever & Apollo, Pune',
    coordinates: [18.5590, 73.7860],
    category: 'landmark',
    region: 'pune'
  },
  {
    id: 'loc_pune_university',
    name: 'Savitribai Phule Pune University (SPPU)',
    subtitle: 'Ganeshkhind Road, University Circle, Pune',
    coordinates: [18.5308, 73.8288],
    category: 'college',
    region: 'pune'
  },
  {
    id: 'loc_shivajinagar_station',
    name: 'Shivajinagar Railway & Metro Station',
    subtitle: 'Old Mumbai-Pune Highway, Shivajinagar, Pune',
    coordinates: [18.5320, 73.8520],
    category: 'transit',
    region: 'pune'
  },
  {
    id: 'loc_kothrud_stand',
    name: 'Kothrud Bus Stand & Depot',
    subtitle: 'Karve Road / Paud Road Junction, Kothrud, Pune',
    coordinates: [18.5074, 73.8077],
    category: 'transit',
    region: 'pune'
  },
  {
    id: 'loc_viman_nagar',
    name: 'Viman Nagar (Phoenix Marketcity / Symbiosis)',
    subtitle: 'Ahmednagar Road, Viman Nagar, Pune',
    coordinates: [18.5679, 73.9143],
    category: 'landmark',
    region: 'pune'
  },
  {
    id: 'loc_pune_airport',
    name: 'Pune International Airport (Lohegaon)',
    subtitle: 'New Airport Road, Lohegaon, Pune',
    coordinates: [18.5822, 73.9197],
    category: 'transit',
    region: 'pune'
  },
  {
    id: 'loc_swargate',
    name: 'Swargate MSRTC Bus Terminal & Metro',
    subtitle: 'Shivaji Road, Swargate, Pune',
    coordinates: [18.5018, 73.8586],
    category: 'transit',
    region: 'pune'
  },
  {
    id: 'loc_hadapsar_magarpatta',
    name: 'Magarpatta Cybercity (Hadapsar)',
    subtitle: 'Magarpatta Road, Hadapsar, Pune',
    coordinates: [18.5158, 73.9272],
    category: 'it_hub',
    region: 'pune'
  },

  // ==============================================================================
  // 2. MUMBAI METROPOLITAN REGION (MMR & KONKAN)
  // ==============================================================================
  {
    id: 'loc_mumbai_csmt',
    name: 'Mumbai CSMT (Chhatrapati Shivaji Maharaj Terminus)',
    subtitle: 'Fort, South Mumbai, Maharashtra',
    coordinates: [18.9400, 72.8353],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_mumbai_bkc',
    name: 'Bandra Kurla Complex (BKC)',
    subtitle: 'Bandra East, Mumbai Financial District, MMR',
    coordinates: [19.0657, 72.8687],
    category: 'it_hub',
    region: 'mumbai'
  },
  {
    id: 'loc_mumbai_marine_drive',
    name: 'Marine Drive & Churchgate',
    subtitle: 'Netaji Subhash Chandra Bose Road, South Mumbai',
    coordinates: [18.9322, 72.8234],
    category: 'landmark',
    region: 'mumbai'
  },
  {
    id: 'loc_mumbai_dadar',
    name: 'Dadar Central & Western Junction',
    subtitle: 'Dadar TT Circle, Mumbai Central',
    coordinates: [19.0178, 72.8478],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_mumbai_andheri',
    name: 'Andheri West (Infiniti / Metro Hub)',
    subtitle: 'Link Road, Andheri West, Mumbai',
    coordinates: [19.1197, 72.8464],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_mumbai_borivali',
    name: 'Borivali National Park Junction',
    subtitle: 'Western Express Highway, Borivali East, Mumbai',
    coordinates: [19.2288, 72.8541],
    category: 'landmark',
    region: 'mumbai'
  },
  {
    id: 'loc_navi_mumbai_vashi',
    name: 'Navi Mumbai (Vashi Plaza / Highway)',
    subtitle: 'Sion-Panvel Expressway, Navi Mumbai',
    coordinates: [19.0771, 72.9986],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_navi_mumbai_panvel',
    name: 'Panvel (Mumbai-Pune Expressway Start Point)',
    subtitle: 'NH-48 / Palaspe Phata, Raigad-MMR',
    coordinates: [18.9894, 73.1175],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_thane_station',
    name: 'Thane Central Railway Junction',
    subtitle: 'Gokhale Road, Thane West, Maharashtra',
    coordinates: [19.1860, 72.9759],
    category: 'transit',
    region: 'mumbai'
  },
  {
    id: 'loc_palghar_hq',
    name: 'Palghar District Headquarters',
    subtitle: 'Boisar-Palghar Road, Palghar District',
    coordinates: [19.6967, 72.7655],
    category: 'district_hq',
    region: 'mumbai'
  },
  {
    id: 'loc_alibaug_raigad',
    name: 'Alibaug (Raigad District HQ)',
    subtitle: 'Coastal Highway, Alibaug, Raigad District',
    coordinates: [18.6414, 72.8722],
    category: 'district_hq',
    region: 'mumbai'
  },
  {
    id: 'loc_ratnagiri_hq',
    name: 'Ratnagiri CBS Bus Stand',
    subtitle: 'NH-66 Mumbai-Goa Highway, Ratnagiri District',
    coordinates: [16.9902, 73.3120],
    category: 'district_hq',
    region: 'mumbai'
  },
  {
    id: 'loc_sindhudurg_oros',
    name: 'Sindhudurg (Oros District HQ)',
    subtitle: 'NH-66 Konkan Highway, Sindhudurg District',
    coordinates: [16.1158, 73.6967],
    category: 'district_hq',
    region: 'mumbai'
  },
  {
    id: 'loc_lonavala_expressway',
    name: 'Lonavala (Mumbai-Pune Expressway Toll Plaza)',
    subtitle: 'Western Ghats Corridor, Pune-Raigad Border',
    coordinates: [18.7557, 73.4091],
    category: 'statewide',
    region: 'pune'
  },

  // ==============================================================================
  // 3. WESTERN MAHARASHTRA (PUNE DIVISION)
  // ==============================================================================
  {
    id: 'loc_satara_hq',
    name: 'Satara (Powai Naka / Bombay Restaurant Chowk)',
    subtitle: 'NH-48 Pune-Bengaluru Highway, Satara District',
    coordinates: [17.6805, 73.9933],
    category: 'district_hq',
    region: 'western'
  },
  {
    id: 'loc_kolhapur_mahalaxmi',
    name: 'Kolhapur (Mahalaxmi / CBS Bus Terminal)',
    subtitle: 'NH-48 Mumbai-Bengaluru Highway, Kolhapur District',
    coordinates: [16.6944, 74.2223],
    category: 'district_hq',
    region: 'western'
  },
  {
    id: 'loc_sangli_hq',
    name: 'Sangli (Miraj Junction / CBS)',
    subtitle: 'Sangli-Miraj Twin City, Sangli District',
    coordinates: [16.8524, 74.5815],
    category: 'district_hq',
    region: 'western'
  },
  {
    id: 'loc_solapur_siddheshwar',
    name: 'Solapur (Siddheshwar / Old Pune Naka)',
    subtitle: 'NH-65 Pune-Hyderabad Highway, Solapur District',
    coordinates: [17.6599, 75.9064],
    category: 'district_hq',
    region: 'western'
  },

  // ==============================================================================
  // 4. NORTH MAHARASHTRA (NASHIK DIVISION)
  // ==============================================================================
  {
    id: 'loc_nashik_panchavati',
    name: 'Nashik (Panchavati / Dwarka Circle)',
    subtitle: 'NH-60 Pune-Nashik Highway & Mumbai Naka, Nashik',
    coordinates: [19.9975, 73.7898],
    category: 'district_hq',
    region: 'north'
  },
  {
    id: 'loc_ahmednagar_hq',
    name: 'Ahilyanagar / Ahmednagar (Swastik Chowk)',
    subtitle: 'Pune-Ahmednagar Highway SH-27, Ahilyanagar District',
    coordinates: [19.0952, 74.7496],
    category: 'district_hq',
    region: 'north'
  },
  {
    id: 'loc_jalgaon_hq',
    name: 'Jalgaon (Tower Chowk / Railway Junction)',
    subtitle: 'NH-53 Surat-Kolkata Highway, Jalgaon District',
    coordinates: [21.0077, 75.5626],
    category: 'district_hq',
    region: 'north'
  },
  {
    id: 'loc_dhule_hq',
    name: 'Dhule (Agra Highway / CBS)',
    subtitle: 'NH-52 / NH-53 Junction, Dhule District',
    coordinates: [20.9042, 74.7749],
    category: 'district_hq',
    region: 'north'
  },
  {
    id: 'loc_nandurbar_hq',
    name: 'Nandurbar District Headquarters',
    subtitle: 'Station Road, Nandurbar District, North Maharashtra',
    coordinates: [21.3700, 74.2400],
    category: 'district_hq',
    region: 'north'
  },

  // ==============================================================================
  // 5. MARATHWADA (CHHATRAPATI SAMBHAJI NAGAR DIVISION)
  // ==============================================================================
  {
    id: 'loc_aurangabad_sambhaji',
    name: 'Chhatrapati Sambhaji Nagar (Kranti Chowk / CIDCO)',
    subtitle: 'Jalna Road / Samruddhi Mahamarg Link, Marathwada',
    coordinates: [19.8762, 75.3433],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_jalna_hq',
    name: 'Jalna (Steel Hub / Devalgaon Road)',
    subtitle: 'Samruddhi Mahamarg Corridor, Jalna District',
    coordinates: [19.8347, 75.8816],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_nanded_gurudwara',
    name: 'Nanded (Sachkhand Gurudwara / CBS)',
    subtitle: 'Godavari Riverbank, Nanded District',
    coordinates: [19.1528, 77.3194],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_latur_hq',
    name: 'Latur (Gandhi Chowk / Dayanand Road)',
    subtitle: 'Barshi-Latur Highway, Latur District',
    coordinates: [18.4088, 76.5604],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_dharashiv_hq',
    name: 'Dharashiv / Osmanabad (Tuljapur Gate)',
    subtitle: 'Solapur-Dharashiv Highway, Dharashiv District',
    coordinates: [18.1856, 76.0419],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_beed_hq',
    name: 'Beed (Central Bus Stand / Jalna Road)',
    subtitle: 'NH-52 Corridor, Beed District, Marathwada',
    coordinates: [18.9891, 75.7601],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_parbhani_hq',
    name: 'Parbhani (Railway Station / Subhash Chowk)',
    subtitle: 'Parbhani-Nanded Road, Parbhani District',
    coordinates: [19.2686, 76.7708],
    category: 'district_hq',
    region: 'marathwada'
  },
  {
    id: 'loc_hingoli_hq',
    name: 'Hingoli District Headquarters',
    subtitle: 'Nanded-Akola Highway, Hingoli District',
    coordinates: [19.7189, 77.1472],
    category: 'district_hq',
    region: 'marathwada'
  },

  // ==============================================================================
  // 6. VIDARBHA (NAGPUR & AMRAVATI DIVISIONS)
  // ==============================================================================
  {
    id: 'loc_nagpur_zeromile',
    name: 'Nagpur (Zero Mile Freedom Park / Sitabuldi)',
    subtitle: 'Wardha Road / Samruddhi Mahamarg Terminus, Nagpur',
    coordinates: [21.1458, 79.0882],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_nagpur_mihan',
    name: 'MIHAN SEZ & AIIMS Nagpur',
    subtitle: 'South Nagpur, Outer Ring Road, Maharashtra',
    coordinates: [21.0500, 79.0300],
    category: 'it_hub',
    region: 'vidarbha'
  },
  {
    id: 'loc_amravati_hq',
    name: 'Amravati (Rajkamal Chowk / Badnera)',
    subtitle: 'NH-53 National Highway, Amravati District',
    coordinates: [20.9374, 77.7796],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_akola_hq',
    name: 'Akola (Tower Chowk / Central Railway Station)',
    subtitle: 'NH-53 Highway, Akola District, West Vidarbha',
    coordinates: [20.7002, 77.0082],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_chandrapur_hq',
    name: 'Chandrapur (Thermal Power Hub / Gandhi Chowk)',
    subtitle: 'Nagpur-Chandrapur Highway, Chandrapur District',
    coordinates: [19.9615, 79.2961],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_wardha_hq',
    name: 'Wardha (Sevagram Ashram / Bachelor Road)',
    subtitle: 'Wardha-Nagpur Corridor, Wardha District',
    coordinates: [20.7453, 78.6022],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_yavatmal_hq',
    name: 'Yavatmal (Dhamangaon Road CBS)',
    subtitle: 'Yavatmal District HQ, Vidarbha',
    coordinates: [20.3888, 78.1204],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_buldhana_lonar',
    name: 'Buldhana (Lonar Heritage / Khamgaon)',
    subtitle: 'Buldhana District, West Vidarbha',
    coordinates: [20.5283, 76.1833],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_washim_hq',
    name: 'Washim (Balaji Mandir / CBS)',
    subtitle: 'Hingoli-Washim Road, Washim District',
    coordinates: [20.1111, 77.1350],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_bhandara_hq',
    name: 'Bhandara District Headquarters',
    subtitle: 'NH-53 Mumbai-Kolkata Highway, Bhandara District',
    coordinates: [21.1667, 79.6500],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_gondia_hq',
    name: 'Gondia (Nehru Chowk / Railway Junction)',
    subtitle: 'Gondia District, Eastern Vidarbha',
    coordinates: [21.4597, 80.1961],
    category: 'district_hq',
    region: 'vidarbha'
  },
  {
    id: 'loc_gadchiroli_hq',
    name: 'Gadchiroli District Headquarters',
    subtitle: 'Chamorshi Road, Gadchiroli District',
    coordinates: [20.1800, 80.0000],
    category: 'district_hq',
    region: 'vidarbha'
  }
];

export const NATIONAL_METRO_LANDMARKS: PuneLocation[] = [
  // Delhi NCR
  {
    id: 'loc_delhi_cp',
    name: 'Connaught Place (Rajiv Chowk)',
    subtitle: 'Central Metro Interchange, New Delhi',
    coordinates: [28.6315, 77.2167],
    category: 'transit',
    region: 'all'
  },
  {
    id: 'loc_delhi_cyberhub',
    name: 'DLF Cyber City / Cyber Hub',
    subtitle: 'Rapid Metro Hub, Gurgaon, NCR',
    coordinates: [28.4950, 77.0895],
    category: 'it_hub',
    region: 'all'
  },
  {
    id: 'loc_delhi_noida62',
    name: 'Noida Sector 62 (Electronic City)',
    subtitle: 'Blue Line Metro Terminal, Noida, NCR',
    coordinates: [28.6280, 77.3649],
    category: 'it_hub',
    region: 'all'
  },
  // Bengaluru
  {
    id: 'loc_blr_koramangala',
    name: 'Koramangala Sony World Signal',
    subtitle: 'Intermediate Ring Road, Bengaluru',
    coordinates: [12.9352, 77.6245],
    category: 'landmark',
    region: 'all'
  },
  {
    id: 'loc_blr_indiranagar',
    name: 'Indiranagar 100ft Road',
    subtitle: 'Metro Purple Line, Bengaluru',
    coordinates: [12.9784, 77.6408],
    category: 'transit',
    region: 'all'
  },
  {
    id: 'loc_blr_electronic_city',
    name: 'Electronic City Toll Gate',
    subtitle: 'Hosur Elevated Expressway, Bengaluru',
    coordinates: [12.8452, 77.6602],
    category: 'it_hub',
    region: 'all'
  },
  // Hyderabad
  {
    id: 'loc_hyd_hitec_city',
    name: 'Cyber Towers, Hitec City',
    subtitle: 'Madhapur IT Corridor, Hyderabad',
    coordinates: [17.4504, 78.3808],
    category: 'it_hub',
    region: 'all'
  },
  {
    id: 'loc_hyd_gachibowli',
    name: 'Gachibowli Outer Ring Road Junction',
    subtitle: 'Financial District, Hyderabad',
    coordinates: [17.4401, 78.3489],
    category: 'it_hub',
    region: 'all'
  },
  // Kolkata
  {
    id: 'loc_kol_park_street',
    name: 'Park Street Metro Station',
    subtitle: 'Jawaharlal Nehru Road, Kolkata',
    coordinates: [22.5535, 88.3518],
    category: 'transit',
    region: 'all'
  },
  {
    id: 'loc_kol_saltlake_sec5',
    name: 'Salt Lake Sector V IT Hub',
    subtitle: 'Bidhannagar Green Line Metro, Kolkata',
    coordinates: [22.5802, 88.4357],
    category: 'it_hub',
    region: 'all'
  },
  // Chennai
  {
    id: 'loc_chn_omr',
    name: 'OMR IT Expressway (Tidel Park)',
    subtitle: 'Rajiv Gandhi Salai, Taramani, Chennai',
    coordinates: [12.9890, 80.2474],
    category: 'it_hub',
    region: 'all'
  },
  {
    id: 'loc_chn_central',
    name: 'Chennai Central MGR Station',
    subtitle: 'Central Metro Hub, Park Town, Chennai',
    coordinates: [13.0827, 80.2707],
    category: 'transit',
    region: 'all'
  },
  // Ahmedabad & Gujarat Corridors
  {
    id: 'loc_amd_sg_highway',
    name: 'SG Highway (ISKCON Cross Road)',
    subtitle: 'Commercial Corridor, Ahmedabad, Gujarat',
    coordinates: [23.0298, 72.5074],
    category: 'landmark',
    region: 'all'
  },
  {
    id: 'loc_amd_gift_city',
    name: 'GIFT City Financial Hub',
    subtitle: 'Gandhinagar-Ahmedabad Tech Corridor, Gujarat',
    coordinates: [23.1610, 72.6841],
    category: 'it_hub',
    region: 'all'
  },
  {
    id: 'loc_surat_ringroad',
    name: 'Surat (Athwa Gate / Ring Road)',
    subtitle: 'Dumas Road & Diamond Bourse Hub, Surat, Gujarat',
    coordinates: [21.1702, 72.8311],
    category: 'district_hq',
    region: 'all'
  },
  {
    id: 'loc_vadodara_alkapuri',
    name: 'Vadodara (Alkapuri / Central Station)',
    subtitle: 'RC Dutt Road Commercial Hub, Vadodara, Gujarat',
    coordinates: [22.3106, 73.1812],
    category: 'district_hq',
    region: 'all'
  },
  // Rajasthan
  {
    id: 'loc_jaipur_mi_road',
    name: 'Jaipur (MI Road / Malviya Nagar Hub)',
    subtitle: 'Jawahar Circle & Central Arterial, Jaipur, Rajasthan',
    coordinates: [26.8530, 75.8050],
    category: 'district_hq',
    region: 'all'
  },
  // Uttar Pradesh
  {
    id: 'loc_lucknow_gomtinagar',
    name: 'Lucknow (Gomti Nagar / Hazratganj)',
    subtitle: 'Shaheed Path & IT City Corridor, Lucknow, UP',
    coordinates: [26.8500, 80.9950],
    category: 'district_hq',
    region: 'all'
  },
  {
    id: 'loc_kanpur_mallroad',
    name: 'Kanpur (Mall Road / Z Square)',
    subtitle: 'Civil Lines Arterial, Kanpur, Uttar Pradesh',
    coordinates: [26.4670, 80.3500],
    category: 'district_hq',
    region: 'all'
  },
  {
    id: 'loc_varanasi_cantt',
    name: 'Varanasi (Cantt Station / Sigra)',
    subtitle: 'Godowlia-Varanasi Junction Corridor, Uttar Pradesh',
    coordinates: [25.3280, 82.9860],
    category: 'transit',
    region: 'all'
  },
  // Madhya Pradesh
  {
    id: 'loc_indore_vijaynagar',
    name: 'Indore (Vijay Nagar / Super Corridor)',
    subtitle: 'BRTS Corridor & IT Park, Indore, Madhya Pradesh',
    coordinates: [22.7533, 75.8937],
    category: 'it_hub',
    region: 'all'
  },
  {
    id: 'loc_bhopal_mpnagar',
    name: 'Bhopal (MP Nagar Zone 1 / VIP Road)',
    subtitle: 'Capital Commercial Corridor, Bhopal, MP',
    coordinates: [23.2330, 77.4340],
    category: 'district_hq',
    region: 'all'
  },
  // Punjab & Haryana
  {
    id: 'loc_chandigarh_sec17',
    name: 'Chandigarh (Sector 17 Plaza / IT Park)',
    subtitle: 'Madhya Marg Arterial, Chandigarh Tricity',
    coordinates: [30.7398, 76.7827],
    category: 'district_hq',
    region: 'all'
  },
  // Bihar & Jharkhand
  {
    id: 'loc_patna_dakbungalow',
    name: 'Patna (Dak Bungalow / Bailey Road)',
    subtitle: 'Frazer Road Commercial Junction, Patna, Bihar',
    coordinates: [25.6090, 85.1370],
    category: 'district_hq',
    region: 'all'
  },
  {
    id: 'loc_ranchi_mainroad',
    name: 'Ranchi (Albert Ekka Chowk / Main Road)',
    subtitle: 'Harmu Bypass Corridor, Ranchi, Jharkhand',
    coordinates: [23.3640, 85.3240],
    category: 'district_hq',
    region: 'all'
  },
  // Odisha
  {
    id: 'loc_bbsr_infocity',
    name: 'Bhubaneswar (Patia InfoCity / KIIT)',
    subtitle: 'Janpath & Nandankanan Road, Bhubaneswar, Odisha',
    coordinates: [20.3533, 85.8190],
    category: 'it_hub',
    region: 'all'
  },
  // Kerala
  {
    id: 'loc_kochi_mgroad',
    name: 'Kochi (MG Road / Infopark Kakkanad)',
    subtitle: 'Kochi Metro Corridor & Seaport-Airport Road, Kerala',
    coordinates: [9.9723, 76.2784],
    category: 'it_hub',
    region: 'all'
  },
  // Andhra Pradesh
  {
    id: 'loc_vizag_siripuram',
    name: 'Visakhapatnam (Siripuram / Beach Road)',
    subtitle: 'VIP Road & Madhurawada IT SEZ, Visakhapatnam, AP',
    coordinates: [17.7210, 83.3150],
    category: 'it_hub',
    region: 'all'
  },
  // Assam & North East
  {
    id: 'loc_guwahati_gsroad',
    name: 'Guwahati (GS Road / Dispur Capital Hub)',
    subtitle: 'Christian Basti & Supermarket Junction, Guwahati, Assam',
    coordinates: [26.1445, 91.7900],
    category: 'district_hq',
    region: 'all'
  },
  // Uttarakhand & Himachal
  {
    id: 'loc_dehradun_rajpur',
    name: 'Dehradun (Clock Tower / Rajpur Road)',
    subtitle: 'Central Arterial Corridor, Dehradun, Uttarakhand',
    coordinates: [30.3256, 78.0437],
    category: 'district_hq',
    region: 'all'
  },
  // Goa
  {
    id: 'loc_goa_panaji',
    name: 'Goa (Panaji Dayanand Bandodkar Marg)',
    subtitle: 'Miramar-Panaji Coastal Strip, Goa',
    coordinates: [15.4909, 73.8278],
    category: 'district_hq',
    region: 'all'
  }
];

// Comprehensive pan-India landmark and transit headquarters database
export const PAN_INDIA_LANDMARKS: PuneLocation[] = [
  ...NATIONAL_METRO_LANDMARKS,
  ...MAHARASHTRA_LANDMARKS
];

// Pune Metropolitan Region landmarks (strictly Pune, not pan-India hubs)
export const PUNE_LANDMARKS: PuneLocation[] = MAHARASHTRA_LANDMARKS.filter(l => l.region === 'pune');

// Quick Strategic Highway Corridors across Maharashtra
export const STRATEGIC_CORRIDORS: StrategicCorridor[] = [
  {
    id: 'corr_pune_local',
    name: 'Pune Metro Testbed',
    badge: 'City Core',
    highway: 'NH-48 / Baner Rd',
    originId: 'loc_jspm_tathawade',
    destId: 'loc_kothrud_stand'
  },
  {
    id: 'corr_mumbai_mmr',
    name: 'Mumbai MMR Coastal',
    badge: 'Metro Corridor',
    highway: 'Bandra-Worli Sea Link / WEH',
    originId: 'loc_mumbai_bkc',
    destId: 'loc_mumbai_csmt'
  },
  {
    id: 'corr_pune_mumbai',
    name: 'Pune ⇄ Mumbai Expressway',
    badge: 'State Arterial',
    highway: 'Yashwantrao Chavan Expressway (NH-48)',
    originId: 'loc_jspm_tathawade',
    destId: 'loc_mumbai_bkc'
  },
  {
    id: 'corr_pune_nashik',
    name: 'Pune ⇄ Nashik Corridor',
    badge: 'North Link',
    highway: 'NH-60 (Pune-Nashik Highway)',
    originId: 'loc_bhumkar_chowk',
    destId: 'loc_nashik_panchavati'
  },
  {
    id: 'corr_pune_sambhaji',
    name: 'Pune ⇄ Chhatrapati Sambhaji Nagar',
    badge: 'Marathwada Link',
    highway: 'SH-27 / Samruddhi Connector',
    originId: 'loc_viman_nagar',
    destId: 'loc_aurangabad_sambhaji'
  },
  {
    id: 'corr_pune_nagpur',
    name: 'Pune ⇄ Nagpur Samruddhi',
    badge: 'Super Expressway',
    highway: 'Hindu Hrudaysamrat Samruddhi Mahamarg',
    originId: 'loc_jspm_tathawade',
    destId: 'loc_nagpur_zeromile'
  },
  {
    id: 'corr_pune_kolhapur',
    name: 'Pune ⇄ Kolhapur Highway',
    badge: 'South Corridor',
    highway: 'NH-48 Golden Quadrilateral',
    originId: 'loc_swargate',
    destId: 'loc_kolhapur_mahalaxmi'
  }
];

// Bounded in-memory spatial & geocoding caches (LRU + TTL)
const MAX_SEARCH_CACHE_ENTRIES = 100;
const MAX_REVERSE_CACHE_ENTRIES = 200;
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const REVERSE_CACHE_TTL_MS = 30 * 60 * 1000;

const searchMemoryCache = new BoundedTtlCache<string, PuneLocation[]>(MAX_SEARCH_CACHE_ENTRIES, SEARCH_CACHE_TTL_MS);
const reverseMemoryCache = new BoundedTtlCache<string, PuneLocation>(MAX_REVERSE_CACHE_ENTRIES, REVERSE_CACHE_TTL_MS);

export function clearGeocodingCachesForTests(): void {
  searchMemoryCache.clear();
  reverseMemoryCache.clear();
}

export function getGeocodingCacheSizesForTests(): { search: number; reverse: number } {
  return {
    search: searchMemoryCache.size,
    reverse: reverseMemoryCache.size,
  };
}

/**
 * Searches locations across India via local index, Mappls autosuggest, and Photon (never Nominatim search-as-you-type)
 */
export async function searchPuneLocations(
  query: string, 
  regionFilter: MaharashtraRegion = 'all',
  userCoords?: [number, number]
): Promise<PuneLocation[]> {
  const sanitized = query.replace(/[<>'";&]/g, '').trim().slice(0, 100);
  const trimmed = sanitized.toLowerCase();

  // If query is empty, provide balanced, high-priority recommendations across Pan-India
  if (!trimmed) {
    if (regionFilter === 'all') {
      const curatedPickIds = [
        'loc_delhi_cp',
        'loc_mumbai_bkc',
        'loc_blr_indiranagar',
        'loc_hyd_hitech',
        'loc_jspm_tathawade',
        'loc_mumbai_csmt',
        'loc_nashik_panchavati',
        'loc_nagpur_zeromile'
      ];
      return PAN_INDIA_LANDMARKS.filter(l => curatedPickIds.includes(l.id));
    }
    return PAN_INDIA_LANDMARKS.filter(l => l.region === regionFilter).slice(0, 8);
  }

  // Check in-memory search cache to eliminate duplicate network calls
  const cacheKey = `${trimmed}_${regionFilter}_${userCoords ? `${userCoords[0].toFixed(2)}_${userCoords[1].toFixed(2)}` : 'all'}`;
  const cached = searchMemoryCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  // 1. Instant local search across curated landmarks
  const localMatches = PAN_INDIA_LANDMARKS.filter(loc => {
    const matchesRegion = regionFilter === 'all' || loc.region === regionFilter;
    const matchesText = loc.name.toLowerCase().includes(trimmed) || 
                        loc.subtitle.toLowerCase().includes(trimmed);
    return matchesRegion && matchesText;
  });

  if (localMatches.length >= 4 && (trimmed.length <= 4 || localMatches[0].name.toLowerCase().startsWith(trimmed))) {
    return localMatches.slice(0, 8);
  }

  const isForeignAddress = (text: string): boolean =>
    /\b(pakistan|lahore|karachi|islamabad|nepal|kathmandu|bangladesh|dhaka|sri lanka|colombo|bhutan|myanmar|china|united kingdom|london)\b/i.test(text);

  const resolveIndiaCoordsViaPhoton = async (textQuery: string, expectedName?: string): Promise<[number, number] | null> => {
    try {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 2500);
      const bLat = userCoords && isWithinIndia(userCoords) ? userCoords[0] : 20.5937;
      const bLon = userCoords && isWithinIndia(userCoords) ? userCoords[1] : 78.9629;
      const pUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(textQuery)}&limit=5&lang=en&lat=${bLat}&lon=${bLon}&bbox=68,6.5,97.5,37.5`;
      const r = await fetch(pUrl, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      clearTimeout(tid);
      if (!r.ok) return null;
      const d = await r.json();
      const feats = Array.isArray(d?.features) ? d.features : [];
      const expectedTokens = expectedName
        ? expectedName.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 3)
        : [];
      let firstValid: [number, number] | null = null;
      for (const f of feats) {
        const raw = f?.geometry?.coordinates;
        if (!Array.isArray(raw) || raw.length < 2) continue;
        const c: [number, number] = [Number(Number(raw[1]).toFixed(5)), Number(Number(raw[0]).toFixed(5))];
        if (!isWithinIndia(c)) continue;
        const cc = String(f?.properties?.countrycode || '').toUpperCase();
        const country = String(f?.properties?.country || '').toLowerCase();
        if (cc && cc !== 'IN') continue;
        if (country && !country.includes('india')) continue;
        if (!firstValid) firstValid = c;
        if (expectedTokens.length === 0) return c;
        const featName = String(f?.properties?.name || '').toLowerCase();
        if (expectedTokens.every(tok => featName.includes(tok))) return c;
      }
      return expectedTokens.length === 0 ? firstValid : null;
    } catch {
      // ignore
    }
    return null;
  };

  // 1b. Primary India-native search: Mappls Autosuggest (/api/mappls/autosuggest)
  if (sanitized.length >= 2) {
    try {
      const mapplsSuggestions = await fetchMapplsAutosuggest(sanitized, userCoords);
      const mapplsResolved: PuneLocation[] = [];
      let photonLookupBudget = 2;

      for (const s of mapplsSuggestions) {
        if (!s.name || isForeignAddress(`${s.name} ${s.subtitle}`)) continue;

        let resolvedCoords: [number, number] | null = null;
        if (Array.isArray(s.coordinates) && s.coordinates.length === 2 && isWithinIndia(s.coordinates)) {
          resolvedCoords = [Number(s.coordinates[0].toFixed(5)), Number(s.coordinates[1].toFixed(5))];
        } else if (!s.coordinates) {
          // Static-key Mappls returns eLoc + placeName + placeAddress without lat/lng:
          // resolve cleanly against curated India landmarks or India-bounded Photon (never fabricate)
          const lowerName = s.name.toLowerCase();
          const localHit = PAN_INDIA_LANDMARKS.find(
            lm => lm.name.toLowerCase().includes(lowerName) || lowerName.includes(lm.name.toLowerCase().split('(')[0].trim())
          );
          if (localHit && isWithinIndia(localHit.coordinates)) {
            resolvedCoords = localHit.coordinates;
          } else if (photonLookupBudget > 0) {
            photonLookupBudget--;
            // Extract city/state (skip street address) so Photon matches the actual landmark name,
            // never a nearby arterial street (e.g. India Gate -> Kartavya Path / Central Secretariat).
            const parts = (s.subtitle || '').split(',').map(p => p.trim()).filter(Boolean);
            const nonPinParts = parts.filter(p => !/^\d{5,6}$/.test(p));
            const cityHint = nonPinParts.slice(-2).join(', ');
            const shortQuery = cityHint ? `${s.name}, ${cityHint}` : s.name;
            resolvedCoords = await resolveIndiaCoordsViaPhoton(shortQuery, s.name);
          }
        }

        if (resolvedCoords && isWithinIndia(resolvedCoords)) {
          mapplsResolved.push({
            id: s.id || `mappls_${s.eLoc}`,
            eLoc: s.eLoc,
            name: s.name,
            subtitle: s.subtitle || 'India',
            coordinates: resolvedCoords,
            category: 'landmark',
            region: 'all',
            source: 'mappls'
          });
        }
      }

      if (mapplsResolved.length > 0) {
        const combined = [...mapplsResolved, ...localMatches.filter(lm => !mapplsResolved.some(m => m.name.toLowerCase() === lm.name.toLowerCase()))].slice(0, 8);
        searchMemoryCache.set(cacheKey, combined);
        return combined;
      }
    } catch {
      // Fall through cleanly to Photon
    }
  }

  // 2. Fallback: Pan-India Live Search via Photon API (Fast, Free, Localized around user position)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const biasLat = userCoords && isWithinIndia(userCoords) ? userCoords[0] : 20.5937;
    const biasLon = userCoords && isWithinIndia(userCoords) ? userCoords[1] : 78.9629;
    const photonUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=12&lang=en&lat=${biasLat}&lon=${biasLon}&bbox=68,6.5,97.5,37.5`;
    const res = await fetch(photonUrl, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' }
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      if (data && data.features && data.features.length > 0) {
        // Strictly filter to features inside India bounds and India countrycode (rejects e.g. Lahore PK inside rect bbox)
        const indianFeatures = data.features.filter((f: any) => {
          const rawCoords = f?.geometry?.coordinates;
          if (!Array.isArray(rawCoords) || rawCoords.length < 2) return false;
          const coords: [number, number] = [Number(rawCoords[1]), Number(rawCoords[0])];
          if (!isWithinIndia(coords)) return false;
          const cc = String(f?.properties?.countrycode || '').toUpperCase();
          const country = String(f?.properties?.country || '').toLowerCase();
          if (cc && cc !== 'IN') return false;
          if (country && !country.includes('india')) return false;
          return true;
        });

        const photonLocations: PuneLocation[] = indianFeatures.map((f: any, idx: number) => {
          const props = f.properties || {};
          const coords: [number, number] = [
            Number(f.geometry.coordinates[1].toFixed(5)),
            Number(f.geometry.coordinates[0].toFixed(5))
          ];
          const name = props.name || props.street || query;
          const subtitleParts = [props.street, props.district, props.city, props.state, props.postcode].filter(Boolean);
          const subtitle = subtitleParts.length > 0 ? subtitleParts.join(', ') : 'India';

          return {
            id: `photon_${coords[0]}_${coords[1]}_${idx}`,
            name,
            subtitle,
            coordinates: coords,
            category: 'landmark',
            region: 'all'
          };
        });

        if (photonLocations.length > 0 || localMatches.length > 0) {
          const combined = [...localMatches.slice(0, 2), ...photonLocations].slice(0, 8);
          searchMemoryCache.set(cacheKey, combined);
          return combined;
        }
      }
    }
  } catch {
    // Photon timeout or network failure; fall back to local matches only (never call Nominatim in search-as-you-type)
  }

  const finalLocal = localMatches.slice(0, 8);
  searchMemoryCache.set(cacheKey, finalLocal);
  return finalLocal;
}

export function parseCoordinates(query: string): [number, number] | null {
  if (!query) return null;
  let cleaned = query.trim().replace(/[\[\]\(\)\{\}°]/g, '');
  
  let isSouth = false;
  let isWest = false;
  if (/s/i.test(cleaned)) isSouth = true;
  if (/w/i.test(cleaned)) isWest = true;
  cleaned = cleaned.replace(/[nsewNSEW]/g, '').trim();

  const match = cleaned.match(/^([-+]?\d{1,2}(?:\.\d+)?)[,\s;/]+([-+]?\d{1,3}(?:\.\d+)?)$/);
  if (match) {
    let lat = parseFloat(match[1]);
    let lng = parseFloat(match[2]);

    if (isSouth && lat > 0) lat = -lat;
    if (isWest && lng > 0) lng = -lng;

    if (lat > 50 && lat < 90 && lng > 10 && lng < 40) {
      const temp = lat;
      lat = lng;
      lng = temp;
    }

    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return [Number(lat.toFixed(5)), Number(lng.toFixed(5))];
    }
  }
  return null;
}

export async function reverseGeocode(coords: [number, number], zoom: number = 18): Promise<PuneLocation> {
  const [lat, lng] = coords;
  const reverseKey = `${zoom}_${lat.toFixed(4)}_${lng.toFixed(4)}`;
  const cachedLoc = reverseMemoryCache.get(reverseKey);
  if (cachedLoc) return cachedLoc;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=${zoom}&addressdetails=1`, {
      signal: controller.signal,
      headers: { 'Accept': 'application/json' }
    });
    clearTimeout(timeoutId);
    if (res.ok) {
      const data = await res.json();
      const area = data.address?.suburb || data.address?.neighbourhood || data.address?.road;
      const city = data.address?.city || data.address?.town || data.address?.county || data.address?.state || 'India';
      const rawName = zoom <= 14 ? (area || data.name) : (data.name || area);
      const name = rawName
        ? (city && city !== 'India' && !rawName.toLowerCase().includes(city.toLowerCase()) ? `${rawName}, ${city}` : rawName)
        : `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
      const subtitle = [data.address?.suburb || data.address?.road, city, data.address?.state].filter(Boolean).join(', ');
      const locObj: PuneLocation = {
        id: `custom_${lat.toFixed(5)}_${lng.toFixed(5)}`,
        name,
        subtitle: subtitle || `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`,
        coordinates: coords,
        category: 'landmark'
      };
      reverseMemoryCache.set(reverseKey, locObj);
      return locObj;
    }
  } catch {
    // fallback
  }

  const fallbackLoc: PuneLocation = {
    id: `custom_${lat.toFixed(5)}_${lng.toFixed(5)}`,
    name: `Custom Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    subtitle: `Coordinates: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
    coordinates: coords,
    category: 'landmark'
  };
  reverseMemoryCache.set(reverseKey, fallbackLoc);
  return fallbackLoc;
}

const loggedGeoWarnings = new Set<string>();
function warnGeoOnce(key: string, msg: string): void {
  if (loggedGeoWarnings.has(key)) return;
  loggedGeoWarnings.add(key);
  console.warn(msg);
}

export function getUserCurrentLocation(
  forceFresh: boolean = false,
  onRefresh?: (coords: [number, number], accuracy: number) => void
): Promise<PuneLocation> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Geolocation is not supported by your browser'));
      return;
    }

    let hasResolved = false;

    const formatAccuracySuffix = (accuracy?: number) => {
      if (typeof accuracy !== 'number' || !Number.isFinite(accuracy)) return '';
      const rounded = Math.round(accuracy);
      return rounded > 150 ? ` · ±${rounded} m (low accuracy)` : ` · ±${rounded} m`;
    };

    const commitAndResolve = async (lat: number, lng: number, isRealGps: boolean = true, accuracy?: number) => {
      if (hasResolved) return;
      hasResolved = true;

      const coords: [number, number] = [Number(lat.toFixed(5)), Number(lng.toFixed(5))];

      if (isRealGps) {
        writeCachedGps(coords, accuracy);
      }

      const accText = formatAccuracySuffix(accuracy);
      try {
        const enriched = await reverseGeocode(coords);
        enriched.id = `gps_${Date.now()}`;
        enriched.name = enriched.name || '📍 Your Live Location';
        enriched.subtitle = `${enriched.subtitle} (${isRealGps ? 'Live GPS' : 'Recent GPS'}${accText})`;
        resolve(enriched);
      } catch {
        resolve({
          id: `gps_${Date.now()}`,
          name: '📍 Your Live Location',
          subtitle: `GPS: ${coords[0].toFixed(4)}°N, ${coords[1].toFixed(4)}°E${accText}`,
          coordinates: coords,
          category: 'landmark'
        });
      }
    };

    // Only a FRESH cache entry (<= 2 min) may resolve immediately, and a real geolocation read still runs
    const cached = readCachedGps();
    if (!forceFresh && cached.entry && cached.isFresh) {
      commitAndResolve(cached.entry.coords[0], cached.entry.coords[1], false, cached.entry.accuracy);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const freshCoords: [number, number] = [Number(pos.coords.latitude.toFixed(5)), Number(pos.coords.longitude.toFixed(5))];
          const freshAcc = pos.coords.accuracy;
          writeCachedGps(freshCoords, freshAcc);
          if (onRefresh) onRefresh(freshCoords, freshAcc);
        },
        () => {
          // ignore background refresh error
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
      );
      return;
    }

    // Stage 1: Fast initial network/Wi-Fi fix for immediate usability, then refine with high-accuracy GPS in background.
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        commitAndResolve(pos.coords.latitude, pos.coords.longitude, true, pos.coords.accuracy);
        // Background refinement so users get street-level accuracy once satellites lock in
        if (onRefresh) {
          navigator.geolocation.getCurrentPosition(
            (finePos) => {
              const fineCoords: [number, number] = [Number(finePos.coords.latitude.toFixed(5)), Number(finePos.coords.longitude.toFixed(5))];
              writeCachedGps(fineCoords, finePos.coords.accuracy);
              onRefresh(fineCoords, finePos.coords.accuracy);
            },
            () => {
              // Keep the valid initial network fix
            },
            { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
          );
        }
      },
      (err1) => {
        warnGeoOnce(`fast:${err1.message}`, `[Geolocation] Fast network fix unavailable or timed out: ${err1.message}`);

        // Permission denied: respect it. No IP-based fallback (it would send the user's IP to third
        // parties after they declined location, and city-level guesses are unsafe as a route origin).
        if (err1.code === 1) {
          reject(new Error('Location access denied. Allow location access, or type your starting point.'));
          return;
        }

        // Stage 2: High-accuracy GPS fallback (e.g., outdoors with GNSS but no Wi-Fi positioning)
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            commitAndResolve(pos.coords.latitude, pos.coords.longitude, true, pos.coords.accuracy);
          },
          (err2) => {
            warnGeoOnce(`high:${err2.message}`, `[Geolocation] High-accuracy geolocation failed: ${err2.message}`);
            reject(err2);
          },
          {
            enableHighAccuracy: true,
            maximumAge: 0,
            timeout: 20000
          }
        );
      },
      {
        enableHighAccuracy: false,
        maximumAge: forceFresh ? 0 : 60000,
        timeout: 5000
      }
    );
  });
}

export function watchUserLiveLocation(
  onUpdate: (coords: [number, number], accuracy: number) => void,
  onError?: (error: GeolocationPositionError) => void
): () => void {
  if (!navigator.geolocation) return () => {};

  let activeWatchId: number | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let useHighAccuracy = true;

  // Immediately emit cached GPS coordinates ONLY if fresh (<= 2 min)
  const cached = readCachedGps();
  if (cached.entry && cached.isFresh) {
    onUpdate(cached.entry.coords, cached.entry.accuracy ?? 45);
  }

  const clearRetryTimer = () => {
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const startWatcher = (highAccuracy: boolean) => {
    if (stopped) return;
    if (activeWatchId !== null) {
      navigator.geolocation.clearWatch(activeWatchId);
      activeWatchId = null;
    }

    let lastEmitTime = 0;
    activeWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = Date.now();
        if (now - lastEmitTime < 800) return; // Throttle to prevent main thread saturation
        lastEmitTime = now;
        const coords: [number, number] = [
          Number(pos.coords.latitude.toFixed(5)),
          Number(pos.coords.longitude.toFixed(5))
        ];
        writeCachedGps(coords, pos.coords.accuracy || 10);
        onUpdate(coords, pos.coords.accuracy || 10);
      },
      (err) => {
        // Code 3 = TIMEOUT, Code 2 = POSITION_UNAVAILABLE
        // Temporarily fall back to coarse network location, then retry high-accuracy GPS after 45 s
        if ((err.code === 3 || err.code === 2) && useHighAccuracy) {
          console.warn('[LiveGPS] High-accuracy timeout; using fused network location and retrying GPS in 45s.');
          useHighAccuracy = false;
          startWatcher(false);
          clearRetryTimer();
          retryTimer = setTimeout(() => {
            if (stopped) return;
            useHighAccuracy = true;
            startWatcher(true);
          }, 45_000);
          return;
        }
        if (onError) onError(err);
      },
      {
        enableHighAccuracy: highAccuracy,
        maximumAge: highAccuracy ? 2000 : 8000,
        timeout: highAccuracy ? 12000 : 10000
      }
    );
  };

  // Start with High-Accuracy GPS first for true street-level precision
  startWatcher(true);

  return () => {
    stopped = true;
    clearRetryTimer();
    if (activeWatchId !== null) {
      navigator.geolocation.clearWatch(activeWatchId);
      activeWatchId = null;
    }
  };
}

export interface ProgressiveLocationOptions {
  onPosition: (coords: [number, number], accuracyMeters: number, source: 'network' | 'gps') => void;
  onIpFallback?: (coords: [number, number], cityLabel: string) => void;
  onError?: (code: number, message: string) => void;
}

const IP_FALLBACK_URL = 'https://ipapi.co/json/';
const INITIAL_FIX_OPTIONS: PositionOptions = { enableHighAccuracy: false, timeout: 5000, maximumAge: 60000 };
const WATCH_GPS_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 };

/**
 * Progressive Google-Maps-style user location tracker:
 * 1. Fast initial network/Wi-Fi fix (enableHighAccuracy: false, timeout: 5s, maximumAge: 60s).
 * 2. Continuous high-accuracy GPS watchPosition refinement (enableHighAccuracy: true, timeout: 20s, maximumAge: 0).
 * 3. Graceful IP city fallback (ipapi.co) ONLY on timeout (code 3) or unavailable (code 2) — never on permission denied (code 1).
 * Returns a cleanup function that cancels the watcher and aborts any in-flight IP request.
 */
export function startProgressiveUserLocation(options: ProgressiveLocationOptions): () => void {
  const { onPosition, onIpFallback, onError } = options;
  let stopped = false;
  let hasRealFix = false;
  let ipAttempted = false;
  let watchId: number | null = null;
  let ipController: AbortController | null = null;
  let ipTimeout: ReturnType<typeof setTimeout> | null = null;

  const stopWatch = () => {
    if (watchId !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
  };

  const abortIp = () => {
    if (ipTimeout !== null) {
      clearTimeout(ipTimeout);
      ipTimeout = null;
    }
    if (ipController) {
      ipController.abort();
      ipController = null;
    }
  };

  const triggerIpFallback = () => {
    if (stopped || hasRealFix || ipAttempted || !onIpFallback) return;
    ipAttempted = true;
    ipController = new AbortController();
    const ctrl = ipController;
    ipTimeout = setTimeout(() => ctrl.abort(), 5000);

    fetch(IP_FALLBACK_URL, { signal: ctrl.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`IP lookup HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (stopped || hasRealFix) return;
        const lat = Number(data?.latitude);
        const lon = Number(data?.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
        const city = [data?.city, data?.region].filter(Boolean).join(', ') || 'your approximate city';
        onIpFallback([Number(lat.toFixed(4)), Number(lon.toFixed(4))], city);
      })
      .catch(() => {
        // Non-blocking fallback; map remains at neutral view with retry button.
      })
      .finally(() => {
        if (ipTimeout !== null) {
          clearTimeout(ipTimeout);
          ipTimeout = null;
        }
        if (ipController === ctrl) ipController = null;
      });
  };

  let lastEmitTs = 0;
  let lastCacheTs = 0;
  let bestAccuracy = Infinity;

  const emitPosition = (pos: GeolocationPosition, source: 'network' | 'gps') => {
    if (stopped) return;
    const now = Date.now();
    const accuracy = Number.isFinite(pos.coords.accuracy) && pos.coords.accuracy > 0
      ? pos.coords.accuracy
      : source === 'gps' ? 15 : 100;
    const materiallyTighter = hasRealFix && accuracy < bestAccuracy * 0.8;

    // Throttle steady watchPosition updates to protect low-end phone frame rates unless accuracy tightened >20%
    if (hasRealFix && source === 'gps' && !materiallyTighter && now - lastEmitTs < 1000) {
      return;
    }

    hasRealFix = true;
    lastEmitTs = now;
    if (accuracy < bestAccuracy) bestAccuracy = accuracy;
    abortIp();

    const coords: [number, number] = [
      Number(pos.coords.latitude.toFixed(5)),
      Number(pos.coords.longitude.toFixed(5)),
    ];
    // Avoid synchronous localStorage writes on every GPS tick (max once per 10s unless accuracy improved >20%)
    if (now - lastCacheTs >= 10000 || materiallyTighter || lastCacheTs === 0) {
      lastCacheTs = now;
      writeCachedGps(coords, accuracy);
    }
    onPosition(coords, accuracy, source);
  };

  const startWatch = () => {
    if (stopped || watchId !== null || typeof navigator === 'undefined' || !navigator.geolocation) return;
    watchId = navigator.geolocation.watchPosition(
      (pos) => emitPosition(pos, 'gps'),
      (err) => {
        if (stopped) return;
        if (err.code === 1) {
          stopWatch();
          abortIp();
          onError?.(err.code, err.message || 'Location permission denied.');
          return;
        }
        if (err.code === 2 || err.code === 3) {
          triggerIpFallback();
          if (!hasRealFix) {
            onError?.(err.code, err.message || 'GPS signal unavailable or timed out.');
          }
        }
      },
      WATCH_GPS_OPTIONS
    );
  };

  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    triggerIpFallback();
    onError?.(2, 'Browser geolocation is not supported.');
    return () => {
      stopped = true;
      abortIp();
    };
  }

  // Stage 1: Instant initial network/Wi-Fi fix
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      emitPosition(pos, 'network');
      // Stage 2: Continuous high-accuracy GPS refinement once initial fix succeeds
      startWatch();
    },
    (err) => {
      if (stopped) return;
      if (err.code === 1) {
        // Respect permission denial: never call watchPosition or ipapi.co
        onError?.(err.code, err.message || 'Location permission denied.');
        return;
      }
      // On timeout (3) or unavailable (2): fall back to IP city center AND still attempt GPS watch
      triggerIpFallback();
      onError?.(err.code, err.message || 'Fast location fix unavailable.');
      startWatch();
    },
    INITIAL_FIX_OPTIONS
  );

  return () => {
    stopped = true;
    abortIp();
    stopWatch();
  };
}

export const searchPanIndiaLocations = searchPuneLocations;

