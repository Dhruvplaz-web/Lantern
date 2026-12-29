export interface ShiftEmployeeRecord {
  id: string;
  employeeName: string;
  department: string;
  shiftWindow: string;
  cabNumber: string;
  driverName: string;
  driverPhone: string;
  vendorName: string;
  pickupAddress: string;
  dropAddress: string;
  status: 'in_transit' | 'safe_arrival' | 'deviation_alert' | 'escort_required';
  crossTrackMeters: number | null;
  lastPing: string;
  escortVerified: boolean | null;
  coordinates?: [number, number];
  isDemo?: boolean;
}

export interface CsvParseResult {
  records: ShiftEmployeeRecord[];
  errors: string[];
  totalDataRows: number;
}

export interface FleetKpiMetrics {
  totalEmployees: number;
  inTransitCount: number;
  arrivedCount: number;
  alertCount: number;
  onRoutePercent: number;
  withCoordinatesCount: number;
  escortRecordedCount: number;
  vendorSummary: string;
}

export const INITIAL_DEMO_ROSTER: ShiftEmployeeRecord[] = [
  {
    id: 'EMP-9021',
    employeeName: 'Ananya Sharma',
    department: 'Cloud Ops / SRE',
    shiftWindow: '21:00 - 05:30 IST',
    cabNumber: 'MH 12 QX 4492',
    driverName: 'Ramesh Pawar',
    driverPhone: '+91 98220 11982',
    vendorName: 'Hinjawadi Fleet Logistics',
    pickupAddress: 'Hinjawadi Phase 3 SEZ, Pune',
    dropAddress: 'Kothrud Stand, Pune',
    status: 'in_transit',
    crossTrackMeters: 14,
    lastPing: 'Sample telemetry (demo)',
    escortVerified: true,
    coordinates: [18.5912, 73.7389],
    isDemo: true
  },
  {
    id: 'EMP-9044',
    employeeName: 'Priya Iyer',
    department: 'Financial Crime / AML',
    shiftWindow: '22:00 - 06:30 IST',
    cabNumber: 'MH 14 TR 7810',
    driverName: 'Sanjay Ghorpade',
    driverPhone: '+91 98902 44321',
    vendorName: 'SwiftTransit Corporate',
    pickupAddress: 'Magarpatta Cybercity, Tower 7',
    dropAddress: 'Viman Nagar, Datta Mandir Chowk',
    status: 'in_transit',
    crossTrackMeters: 22,
    lastPing: 'Sample telemetry (demo)',
    escortVerified: true,
    coordinates: [18.5185, 73.8420],
    isDemo: true
  },
  {
    id: 'EMP-9108',
    employeeName: 'Meera Deshmukh',
    department: 'Global Security Operations Center',
    shiftWindow: '20:30 - 05:00 IST',
    cabNumber: 'MH 12 JK 3110',
    driverName: 'Vikas Jadhav',
    driverPhone: '+91 97654 33210',
    vendorName: 'CityShield Mobility',
    pickupAddress: 'EON IT Park, Kharadi',
    dropAddress: 'Baner High Street, Pune',
    status: 'deviation_alert',
    crossTrackMeters: 94,
    lastPing: 'Sample telemetry (demo)',
    escortVerified: false,
    coordinates: [18.5550, 73.7925],
    isDemo: true
  },
  {
    id: 'EMP-8991',
    employeeName: 'Tanvi Kulkarni',
    department: 'Customer Escalations',
    shiftWindow: '19:00 - 03:30 IST',
    cabNumber: 'MH 12 AB 9988',
    driverName: 'Mahesh Gaikwad',
    driverPhone: '+91 98228 90123',
    vendorName: 'Hinjawadi Fleet Logistics',
    pickupAddress: 'Senapati Bapat Road Tech Zone',
    dropAddress: 'Aundh Gaon, Pune',
    status: 'safe_arrival',
    crossTrackMeters: 6,
    lastPing: 'Sample telemetry (demo)',
    escortVerified: true,
    coordinates: [18.5365, 73.8315],
    isDemo: true
  }
];

export function formatDisplayValue(val?: string | null): string {
  const trimmed = (val || '').trim();
  return trimmed ? trimmed : 'Not provided';
}

export function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim());
  return result.map((c) => c.replace(/^["']|["']$/g, '').trim());
}

/**
 * Parses uploaded roster CSV rows without synthesizing random coordinates,
 * random deviation numbers, or fake phone numbers. Reports bad rows with
 * exact 1-based line numbers.
 */
export function parseShiftRosterCsv(text: string): CsvParseResult {
  const rawLines = text.split(/\r?\n/);
  const nonEmptyLines: Array<{ lineNumber: number; raw: string }> = [];
  rawLines.forEach((raw, idx) => {
    if (raw.trim()) {
      nonEmptyLines.push({ lineNumber: idx + 1, raw: raw.trim() });
    }
  });

  if (nonEmptyLines.length < 2) {
    return {
      records: [],
      errors: ['CSV must include a header row and at least one non-empty data row.'],
      totalDataRows: 0
    };
  }

  const records: ShiftEmployeeRecord[] = [];
  const errors: string[] = [];

  for (let i = 1; i < nonEmptyLines.length; i++) {
    const { lineNumber, raw } = nonEmptyLines[i];
    const cols = parseCsvLine(raw);

    if (cols.length < 6) {
      errors.push(`Line ${lineNumber}: expected at least 6 columns (found ${cols.length}).`);
      continue;
    }

    const employeeName = cols[1]?.trim() || '';
    const cabNumber = cols[4]?.trim() || '';
    if (!employeeName || !cabNumber) {
      errors.push(`Line ${lineNumber}: missing required Employee Name or Cab Number.`);
      continue;
    }

    let coordinates: [number, number] | undefined;
    const rawLat = cols[10]?.trim();
    const rawLng = cols[11]?.trim();
    if (rawLat || rawLng) {
      const lat = Number(rawLat);
      const lng = Number(rawLng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        coordinates = [lat, lng];
      } else {
        errors.push(`Line ${lineNumber}: invalid latitude/longitude ("${rawLat || ''}", "${rawLng || ''}"); coordinates omitted.`);
      }
    }

    let crossTrackMeters: number | null = null;
    const rawCrossTrack = cols[12]?.trim();
    if (rawCrossTrack) {
      const parsedCt = Number(rawCrossTrack);
      if (Number.isFinite(parsedCt) && parsedCt >= 0) {
        crossTrackMeters = Math.round(parsedCt);
      }
    }

    let escortVerified: boolean | null = null;
    const rawEscort = (cols[13] || '').trim().toLowerCase();
    if (rawEscort === 'yes' || rawEscort === 'true' || rawEscort === '1') escortVerified = true;
    else if (rawEscort === 'no' || rawEscort === 'false' || rawEscort === '0') escortVerified = false;

    const statusRaw = (cols[14] || '').trim().toLowerCase();
    const status: ShiftEmployeeRecord['status'] =
      statusRaw === 'safe_arrival' || statusRaw === 'deviation_alert' || statusRaw === 'escort_required'
        ? statusRaw
        : crossTrackMeters !== null && crossTrackMeters > 85
          ? 'deviation_alert'
          : 'in_transit';

    records.push({
      id: cols[0]?.trim() || `ROW-${lineNumber}`,
      employeeName,
      department: cols[2]?.trim() || '',
      shiftWindow: cols[3]?.trim() || '',
      cabNumber,
      driverName: cols[5]?.trim() || '',
      driverPhone: cols[6]?.trim() || '',
      vendorName: cols[7]?.trim() || '',
      pickupAddress: cols[8]?.trim() || '',
      dropAddress: cols[9]?.trim() || '',
      status,
      crossTrackMeters,
      lastPing: 'Imported via CSV (live ping not connected)',
      escortVerified,
      coordinates,
      isDemo: false
    });
  }

  return {
    records,
    errors,
    totalDataRows: nonEmptyLines.length - 1
  };
}

export function computeFleetKpis(roster: ShiftEmployeeRecord[]): FleetKpiMetrics {
  const totalEmployees = roster.length;
  const inTransitCount = roster.filter((r) => r.status === 'in_transit').length;
  const arrivedCount = roster.filter((r) => r.status === 'safe_arrival').length;
  const alertCount = roster.filter((r) => r.status === 'deviation_alert').length;
  const onRoutePercent =
    totalEmployees === 0
      ? 0
      : Math.round(((totalEmployees - alertCount) / totalEmployees) * 100);
  const withCoordinatesCount = roster.filter((r) => Boolean(r.coordinates)).length;
  const escortRecordedCount = roster.filter((r) => r.escortVerified === true).length;

  const vendorCounts = new Map<string, number>();
  for (const r of roster) {
    const label = (r.vendorName || '').trim() || 'Unspecified vendor';
    vendorCounts.set(label, (vendorCounts.get(label) || 0) + 1);
  }
  const vendorSummary =
    totalEmployees === 0
      ? 'No rows loaded'
      : Array.from(vendorCounts.entries())
          .slice(0, 3)
          .map(([name, count]) => `${count} ${name}`)
          .join(' · ');

  return {
    totalEmployees,
    inTransitCount,
    arrivedCount,
    alertCount,
    onRoutePercent,
    withCoordinatesCount,
    escortRecordedCount,
    vendorSummary
  };
}

export function buildTripSummaryCsv(roster: ShiftEmployeeRecord[]): string {
  const header =
    'Employee ID,Employee Name,Department,Shift Window,Cab Plate,Driver Name,Driver Phone,Vendor,Pickup Address,Drop Address,Status,CrossTrack Meters,Escort Recorded,Export Timestamp\n';
  const ts = new Date().toISOString();
  const rows = roster
    .map((r) => {
      const cells = [
        r.id,
        r.employeeName,
        formatDisplayValue(r.department),
        formatDisplayValue(r.shiftWindow),
        r.cabNumber,
        formatDisplayValue(r.driverName),
        formatDisplayValue(r.driverPhone),
        formatDisplayValue(r.vendorName),
        formatDisplayValue(r.pickupAddress),
        formatDisplayValue(r.dropAddress),
        r.status,
        r.crossTrackMeters === null ? 'Not provided' : String(r.crossTrackMeters),
        r.escortVerified === null ? 'Not provided' : r.escortVerified ? 'YES' : 'NO',
        ts
      ];
      return cells.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',');
    })
    .join('\n');

  return `${header}${rows}`;
}
