/**
 * Words used in night-map route explanations and turn instructions, in English, Hindi and
 * Marathi. (Translations should be reviewed by native speakers before launch.)
 */
export type Lang = 'en' | 'hi' | 'mr';

type Fn<A extends unknown[] = []> = (...a: A) => string;

export interface PlannerText {
  routeName: { fastest: string; safe: string; balanced: string; transit: string };
  tagline: { fastest: string; safe: string; balanced: string; transit: string };
  hour: Fn<[number]>;
  km: Fn<[number]>;
  sameAsFastest: string;
  compared: Fn<[string[], string]>;
  comparedScoreOnly: Fn<[string]>;
  noExtraTime: string;
  minLonger: Fn<[number]>;
  avoidsDark: Fn<[string]>;
  moreOpen: Fn<[number]>;
  skipsUnderpass: string;
  avoidsReports: string;
  cappedSafe: string;
  litMapped: Fn<[string, string]>;
  darkStretch: Fn<[string]>;
  openPlaces: Fn<[number, string]>;
  noOpenPlaces: Fn<[string]>;
  nearPolice: Fn<[string]>;
  underpass: string;
  steps: string;
  unpaved: Fn<[string]>;
  noFootpath: Fn<[string]>;
  nearReport: string;
  satelliteDark: Fn<[string]>;
  openCountry: Fn<[string]>;
  lightingEstimated: string;
  warnDark: Fn<[string, string]>;
  warnUnderpass: string;
  dataNote: Fn<[string, string[], string | null]>;
  sources: { osm: string; nasa: string; ghsl: string; mapillary: string };
  sameRouteSafe: string;
  sameRouteBalanced: string;
  transitNote: string;
  // segments & turns
  road: { footpath: string; unpaved: string; steps: string; service: string; unnamed: string };
  light: { lit: string; unlit: string; probablyLit: string; unknown: string; probablyDark: string };
  noteLighting: Fn<[string]>;
  noteOpen: Fn<[number, string]>;
  noteUnderpass: string;
  noteSteps: string;
  noteReport: string;
  headOff: Fn<[string]>;
  turn: Fn<['left' | 'right' | 'slight left' | 'slight right' | 'sharp left' | 'sharp right', string]>;
  turnAround: Fn<[string]>;
  arrive: string;
  nextDark: string;
}

const join = (lang: Lang, items: string[]) => {
  const and = lang === 'en' ? 'and' : lang === 'hi' ? 'और' : 'आणि';
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`;
};

const kmFmt = (m: number, kmWord: string, mWord: string) =>
  m >= 1000 ? `${(m / 1000).toFixed(1)} ${kmWord}` : `${Math.round(m / 10) * 10} ${mWord}`;

function hour12(h: number, am: string, pm: string) {
  const hh = h % 24;
  return `${hh % 12 === 0 ? 12 : hh % 12} ${hh < 12 ? am : pm}`;
}

const EN: PlannerText = {
  routeName: { fastest: 'Fastest', safe: 'Safest', balanced: 'Balanced', transit: 'Road route' },
  tagline: {
    fastest: 'Least travel time; not chosen for safety',
    safe: 'Prefers lit, busy roads with places open at this hour',
    balanced: 'A little longer for a better safety score',
    transit: 'Road route; no live bus or train times',
  },
  hour: h => hour12(h, 'am', 'pm'),
  km: m => kmFmt(m, 'km', 'm'),
  sameAsFastest: 'Same as the fastest route: no safer option nearby that stays within the time limit.',
  compared: (bits, time) => `Compared with the fastest route: ${join('en', bits)} (${time}).`,
  comparedScoreOnly: time => `Scores higher for safety than the fastest route (${time}).`,
  noExtraTime: 'no extra time',
  minLonger: n => `about ${n} min longer`,
  avoidsDark: d => `avoids ${d} of likely-dark road`,
  moreOpen: n => `passes ${n} more open places`,
  skipsUnderpass: 'skips an underpass',
  avoidsReports: 'stays away from recent citizen reports',
  cappedSafe: 'A safer path may exist, but it would take much longer, so this one is kept within 1.6× the fastest time.',
  litMapped: (a, b) => `${a} of ${b} is on roads mapped as lit.`,
  darkStretch: d => `${d} is on roads that are unlit or probably dark.`,
  openPlaces: (n, at) => `Passes about ${n} place${n === 1 ? '' : 's'} likely open at ${at} (shops, eateries, fuel, pharmacies).`,
  noOpenPlaces: at => `No places along this route are known to be open at ${at}.`,
  nearPolice: d => `Comes within ${d} of a police station.`,
  underpass: 'Includes an underpass or covered passage.',
  steps: 'Includes steps.',
  unpaved: d => `${d} is unpaved.`,
  noFootpath: d => `${d} is along a busy road with no footpath mapped.`,
  nearReport: 'Passes near a recent citizen report.',
  satelliteDark: d => `${d} shows no light in NASA satellite images at night.`,
  openCountry: d => `${d} runs through open country with no buildings nearby.`,
  lightingEstimated: 'Lighting is not mapped for most of this route, so it is estimated from the road type and open places.',
  warnDark: (d, at) => `Includes ${d} of road that is unlit or probably dark at ${at}.`,
  warnUnderpass: 'Includes an underpass at night.',
  dataNote: (at, src, date) => `Safety estimate for ${at} from ${src.join(', ')}${date ? ` (map data ${date})` : ''}. It is a guide, not a guarantee.`,
  sources: { osm: 'OpenStreetMap', nasa: 'NASA night-light satellite data', ghsl: 'EU built-up area maps', mapillary: 'streetlights seen in Mapillary photos' },
  sameRouteSafe: 'No safer path within the time limit; the fastest route is also the best-scoring one.',
  sameRouteBalanced: 'No safer path within the time limit for a balanced route.',
  transitNote: 'Live bus and train times are not available yet; this is the balanced road route.',
  road: { footpath: 'footpath', unpaved: 'unpaved path', steps: 'steps', service: 'service lane', unnamed: 'unnamed road' },
  light: { lit: 'mapped as lit', unlit: 'mapped as unlit', probablyLit: 'probably lit (estimate)', unknown: 'lighting unknown', probablyDark: 'probably dark (estimate)' },
  noteLighting: w => `Lighting: ${w}`,
  noteOpen: (n, at) => `${n} place${n === 1 ? '' : 's'} likely open at ${at}`,
  noteUnderpass: 'Underpass or covered passage',
  noteSteps: 'Steps',
  noteReport: 'Recent citizen report nearby',
  headOff: r => `Head off on ${r}`,
  turn: (m, r) => `Turn ${m} onto ${r}`,
  turnAround: r => `Turn around onto ${r}`,
  arrive: 'Arrive at your destination',
  nextDark: 'Next stretch is likely dark',
};

const HI_TURN: Record<string, string> = {
  left: 'बाएँ', right: 'दाएँ', 'slight left': 'हल्का बाएँ', 'slight right': 'हल्का दाएँ', 'sharp left': 'तेज़ बाएँ', 'sharp right': 'तेज़ दाएँ',
};
const MR_TURN: Record<string, string> = {
  left: 'डावीकडे', right: 'उजवीकडे', 'slight left': 'थोडे डावीकडे', 'slight right': 'थोडे उजवीकडे', 'sharp left': 'पूर्ण डावीकडे', 'sharp right': 'पूर्ण उजवीकडे',
};

const HI: PlannerText = {
  routeName: { fastest: 'सबसे तेज़', safe: 'सबसे सुरक्षित', balanced: 'संतुलित', transit: 'सड़क मार्ग' },
  tagline: {
    fastest: 'सबसे कम समय; सुरक्षा के लिए नहीं चुना गया',
    safe: 'रोशनी वाली, चहल-पहल वाली सड़कें और इस समय खुली जगहें',
    balanced: 'थोड़ा लंबा, पर बेहतर सुरक्षा अनुमान',
    transit: 'सड़क मार्ग; बस/ट्रेन का लाइव समय नहीं',
  },
  hour: h => {
    const hh = h % 24;
    const n = hh % 12 === 0 ? 12 : hh % 12;
    const part = hh < 5 ? 'रात' : hh < 12 ? 'सुबह' : hh < 16 ? 'दोपहर' : hh < 19 ? 'शाम' : 'रात';
    return `${part} ${n} बजे`;
  },
  km: m => kmFmt(m, 'किमी', 'मीटर'),
  sameAsFastest: 'सबसे तेज़ रास्ते जैसा ही: समय-सीमा के भीतर पास में कोई ज़्यादा सुरक्षित रास्ता नहीं है।',
  compared: (bits, time) => `सबसे तेज़ रास्ते की तुलना में: ${join('hi', bits)} (${time})।`,
  comparedScoreOnly: time => `सबसे तेज़ रास्ते से ज़्यादा सुरक्षित अनुमान (${time})।`,
  noExtraTime: 'कोई अतिरिक्त समय नहीं',
  minLonger: n => `लगभग ${n} मिनट ज़्यादा`,
  avoidsDark: d => `${d} संभावित अंधेरी सड़क से बचता है`,
  moreOpen: n => `${n} और खुली जगहों से गुज़रता है`,
  skipsUnderpass: 'अंडरपास से बचता है',
  avoidsReports: 'हाल की नागरिक रिपोर्टों से दूर रहता है',
  cappedSafe: 'इससे सुरक्षित रास्ता हो सकता है, पर उसमें बहुत ज़्यादा समय लगेगा, इसलिए यह सबसे तेज़ समय के 1.6 गुना के भीतर रखा गया है।',
  litMapped: (a, b) => `${b} में से ${a} ऐसी सड़कों पर है जिन्हें रोशनी वाली दर्ज किया गया है।`,
  darkStretch: d => `${d} बिना रोशनी या संभावित अंधेरी सड़कों पर है।`,
  openPlaces: (n, at) => `${at} खुली होने की संभावना वाली लगभग ${n} जगहों से गुज़रता है (दुकानें, ढाबे, पेट्रोल पंप, दवा दुकानें)।`,
  noOpenPlaces: at => `इस रास्ते पर ${at} कोई जगह खुली होने की जानकारी नहीं है।`,
  nearPolice: d => `पुलिस स्टेशन से ${d} तक पास आता है।`,
  underpass: 'इसमें अंडरपास या ढका रास्ता है।',
  steps: 'इसमें सीढ़ियाँ हैं।',
  unpaved: d => `${d} कच्चा रास्ता है।`,
  noFootpath: d => `${d} व्यस्त सड़क के किनारे है जहाँ फ़ुटपाथ दर्ज नहीं है।`,
  nearReport: 'हाल की एक नागरिक रिपोर्ट के पास से गुज़रता है।',
  satelliteDark: d => `${d} पर रात में नासा के उपग्रह चित्रों में कोई रोशनी नहीं दिखती।`,
  openCountry: d => `${d} खुले इलाके से गुज़रता है जहाँ पास में कोई इमारत नहीं है।`,
  lightingEstimated: 'इस रास्ते के ज़्यादातर हिस्से की रोशनी दर्ज नहीं है, इसलिए सड़क के प्रकार और खुली जगहों से अनुमान लगाया गया है।',
  warnDark: (d, at) => `इसमें ${d} ऐसी सड़क है जो ${at} बिना रोशनी या संभावित अंधेरी है।`,
  warnUnderpass: 'रात में अंडरपास शामिल है।',
  dataNote: (at, src, date) => `${at} के लिए सुरक्षा अनुमान, स्रोत: ${src.join(', ')}${date ? ` (मैप डेटा ${date})` : ''}। यह एक मार्गदर्शन है, गारंटी नहीं।`,
  sources: { osm: 'OpenStreetMap', nasa: 'नासा का रात्रि-प्रकाश उपग्रह डेटा', ghsl: 'EU बसावट मानचित्र', mapillary: 'Mapillary तस्वीरों में दिखी स्ट्रीटलाइट' },
  sameRouteSafe: 'समय-सीमा में कोई ज़्यादा सुरक्षित रास्ता नहीं; सबसे तेज़ रास्ता ही सबसे अच्छा अनुमान वाला है।',
  sameRouteBalanced: 'संतुलित रास्ते के लिए समय-सीमा में कोई ज़्यादा सुरक्षित रास्ता नहीं।',
  transitNote: 'बस और ट्रेन का लाइव समय अभी उपलब्ध नहीं है; यह संतुलित सड़क मार्ग है।',
  road: { footpath: 'फ़ुटपाथ', unpaved: 'कच्चा रास्ता', steps: 'सीढ़ियाँ', service: 'सर्विस लेन', unnamed: 'बिना नाम की सड़क' },
  light: { lit: 'रोशनी दर्ज', unlit: 'बिना रोशनी दर्ज', probablyLit: 'शायद रोशनी (अनुमान)', unknown: 'रोशनी अज्ञात', probablyDark: 'शायद अंधेरा (अनुमान)' },
  noteLighting: w => `रोशनी: ${w}`,
  noteOpen: (n, at) => `${at} ${n} जगहें खुली होने की संभावना`,
  noteUnderpass: 'अंडरपास या ढका रास्ता',
  noteSteps: 'सीढ़ियाँ',
  noteReport: 'पास में हाल की नागरिक रिपोर्ट',
  headOff: r => `${r} पर चलना शुरू करें`,
  turn: (m, r) => `${HI_TURN[m]} मुड़कर ${r} पर जाएँ`,
  turnAround: r => `वापस मुड़कर ${r} पर जाएँ`,
  arrive: 'आप अपनी मंज़िल पर पहुँच गए',
  nextDark: 'आगे का हिस्सा शायद अंधेरा है',
};

const MR: PlannerText = {
  routeName: { fastest: 'सर्वात जलद', safe: 'सर्वात सुरक्षित', balanced: 'संतुलित', transit: 'रस्ता मार्ग' },
  tagline: {
    fastest: 'सर्वात कमी वेळ; सुरक्षेसाठी निवडलेला नाही',
    safe: 'उजेड असलेले, वर्दळीचे रस्ते आणि या वेळी उघडी ठिकाणे',
    balanced: 'थोडा जास्त वेळ, चांगला सुरक्षा अंदाज',
    transit: 'रस्ता मार्ग; बस/ट्रेनच्या थेट वेळा नाहीत',
  },
  hour: h => {
    const hh = h % 24;
    const n = hh % 12 === 0 ? 12 : hh % 12;
    const part = hh < 5 ? 'पहाटे' : hh < 12 ? 'सकाळी' : hh < 17 ? 'दुपारी' : hh < 20 ? 'संध्याकाळी' : 'रात्री';
    return `${part} ${n} वाजता`;
  },
  km: m => kmFmt(m, 'किमी', 'मीटर'),
  sameAsFastest: 'सर्वात जलद मार्गासारखाच: वेळेच्या मर्यादेत जवळ यापेक्षा सुरक्षित पर्याय नाही.',
  compared: (bits, time) => `सर्वात जलद मार्गाच्या तुलनेत: ${join('mr', bits)} (${time}).`,
  comparedScoreOnly: time => `सर्वात जलद मार्गापेक्षा सुरक्षेचा अंदाज जास्त (${time}).`,
  noExtraTime: 'जास्त वेळ नाही',
  minLonger: n => `सुमारे ${n} मिनिटे जास्त`,
  avoidsDark: d => `${d} अंधाऱ्या असण्याची शक्यता असलेला रस्ता टाळतो`,
  moreOpen: n => `${n} अधिक उघड्या ठिकाणांवरून जातो`,
  skipsUnderpass: 'भुयारी मार्ग टाळतो',
  avoidsReports: 'अलीकडील नागरिक तक्रारींपासून दूर राहतो',
  cappedSafe: 'यापेक्षा सुरक्षित मार्ग असू शकतो, पण त्याला खूप जास्त वेळ लागेल, म्हणून हा मार्ग सर्वात जलद वेळेच्या 1.6 पटीत ठेवला आहे.',
  litMapped: (a, b) => `${b} पैकी ${a} उजेड असल्याची नोंद असलेल्या रस्त्यांवर आहे.`,
  darkStretch: d => `${d} उजेड नसलेल्या किंवा अंधाऱ्या असण्याची शक्यता असलेल्या रस्त्यांवर आहे.`,
  openPlaces: (n, at) => `${at} उघडी असण्याची शक्यता असलेल्या सुमारे ${n} ठिकाणांवरून जातो (दुकाने, हॉटेल, पेट्रोल पंप, औषध दुकाने).`,
  noOpenPlaces: at => `या मार्गावर ${at} कोणतेही ठिकाण उघडे असल्याची माहिती नाही.`,
  nearPolice: d => `पोलीस ठाण्यापासून ${d} अंतरापर्यंत जवळ येतो.`,
  underpass: 'यात भुयारी मार्ग किंवा झाकलेला रस्ता आहे.',
  steps: 'यात पायऱ्या आहेत.',
  unpaved: d => `${d} कच्चा रस्ता आहे.`,
  noFootpath: d => `${d} गर्दीच्या रस्त्याच्या कडेने आहे जिथे फूटपाथची नोंद नाही.`,
  nearReport: 'अलीकडील नागरिक तक्रारीजवळून जातो.',
  satelliteDark: d => `${d} भागात रात्री नासाच्या उपग्रह चित्रांत उजेड दिसत नाही.`,
  openCountry: d => `${d} मोकळ्या भागातून जातो, जवळ इमारती नाहीत.`,
  lightingEstimated: 'या मार्गाच्या बहुतेक भागाच्या उजेडाची नोंद नाही, म्हणून रस्त्याचा प्रकार आणि उघडी ठिकाणे यांवरून अंदाज केला आहे.',
  warnDark: (d, at) => `यात ${d} असा रस्ता आहे जो ${at} उजेडाविना किंवा अंधारा असण्याची शक्यता आहे.`,
  warnUnderpass: 'रात्रीच्या वेळी भुयारी मार्ग समाविष्ट आहे.',
  dataNote: (at, src, date) => `${at} साठी सुरक्षा अंदाज, स्रोत: ${src.join(', ')}${date ? ` (नकाशा माहिती ${date})` : ''}. हे मार्गदर्शन आहे, हमी नाही.`,
  sources: { osm: 'OpenStreetMap', nasa: 'नासाची रात्र-प्रकाश उपग्रह माहिती', ghsl: 'EU वस्ती नकाशे', mapillary: 'Mapillary छायाचित्रांत दिसलेले पथदिवे' },
  sameRouteSafe: 'वेळेच्या मर्यादेत यापेक्षा सुरक्षित मार्ग नाही; सर्वात जलद मार्गच सर्वोत्तम अंदाजाचा आहे.',
  sameRouteBalanced: 'संतुलित मार्गासाठी वेळेच्या मर्यादेत यापेक्षा सुरक्षित मार्ग नाही.',
  transitNote: 'बस आणि ट्रेनच्या थेट वेळा अद्याप उपलब्ध नाहीत; हा संतुलित रस्ता मार्ग आहे.',
  road: { footpath: 'फूटपाथ', unpaved: 'कच्चा रस्ता', steps: 'पायऱ्या', service: 'सर्व्हिस लेन', unnamed: 'नाव नसलेला रस्ता' },
  light: { lit: 'उजेडाची नोंद', unlit: 'उजेड नसल्याची नोंद', probablyLit: 'बहुधा उजेड (अंदाज)', unknown: 'उजेड माहीत नाही', probablyDark: 'बहुधा अंधार (अंदाज)' },
  noteLighting: w => `उजेड: ${w}`,
  noteOpen: (n, at) => `${at} ${n} ठिकाणे उघडी असण्याची शक्यता`,
  noteUnderpass: 'भुयारी मार्ग किंवा झाकलेला रस्ता',
  noteSteps: 'पायऱ्या',
  noteReport: 'जवळ अलीकडील नागरिक तक्रार',
  headOff: r => `${r} वरून निघा`,
  turn: (m, r) => `${MR_TURN[m]} वळून ${r} वर जा`,
  turnAround: r => `मागे वळून ${r} वर जा`,
  arrive: 'तुम्ही पोहोचलात',
  nextDark: 'पुढचा भाग बहुधा अंधारा आहे',
};

export function plannerText(lang: Lang | string | undefined): PlannerText {
  return lang === 'hi' ? HI : lang === 'mr' ? MR : EN;
}
