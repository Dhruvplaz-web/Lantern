/**
 * Texts for the night-safety features (arrival timer, live sharing, guardian page, offline, SOS),
 * in English, Hindi and Marathi. Translations should be reviewed by native speakers.
 *
 * The current language lives in a tiny shared store that App updates; components read it with
 * useSafetyText() instead of receiving a language prop everywhere.
 */
import { useSyncExternalStore } from 'react';

export type Lang = 'en' | 'hi' | 'mr';

let current: Lang = 'en';
const listeners = new Set<() => void>();

export function setSafetyLanguage(lang: Lang) {
  if (lang === current) return;
  current = lang;
  listeners.forEach(l => l());
}

export function getSafetyLanguage(): Lang {
  return current;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const en = {
  fbTitle: 'How did this trip feel?',
  fbSubtitle: (dest: string) => `Your answer helps Lantern check its safety estimates${dest ? ` (trip to ${dest})` : ''}. It is anonymous: no name or location is sent.`,
  fbSafe: 'Felt safe',
  fbOk: 'OK',
  fbUneasy: 'Felt uneasy',
  fbTagsTitle: 'Anything you noticed? (optional)',
  fbTags: { lit: 'Well lit', shops: 'Shops open', police: 'Police seen', dark: 'Dark stretch', isolated: 'Empty, isolated', dogs: 'Stray dogs' },
  fbComment: 'Optional note (no names or addresses, please)',
  fbSend: 'Send',
  fbSending: 'Sending…',
  fbChoose: 'Choose how it felt',
  fbThanks: 'Thank you. This helps make the next route better.',
  fbReportDark: 'Mark the exact dark or unsafe spot on the map',
  fbNotNow: 'Not now',
  fbErrServer: 'The server could not save your answer. Nothing was saved; please try again.',
  fbErrRate: 'Too many answers from this connection. Please try again later.',
  fbErrOffline: 'No connection. Nothing was saved; try again when you are online.',
  back: 'Back',
  updatesEvery: 'Updates every 10 seconds',
  retrying: 'Connection problem, retrying…',
  // arrival bar / prompt
  liveBy: (t: string) => `Live · by ${t}`,
  sharingLive: 'Sharing live',
  late: ' (late)',
  plus15: '+15 min',
  arrivedShort: "I've arrived",
  arrivedToast: 'Your guardian has been told you arrived. Sharing stopped.',
  areYouSafe: 'Are you safe?',
  plannedBy: (t: string, who: string) => `You planned to arrive by ${t}. ${who} now sees your trip as late on their tracking page.`,
  yourGuardian: 'Your guardian',
  arrivedSafely: "I've arrived safely",
  more15: "I'm OK, 15 more minutes",
  needHelp: 'I need help (SOS)',
  batteryLowTitle: 'Battery low: updates every 30 seconds to save power',
  // share dialog
  timerTitle: 'Safe-arrival timer',
  noTimer: 'No timer',
  reachIn: (m: number, route: boolean) => (route ? `Reach in ${m} min (your route)` : m >= 60 ? `Reach in ${m / 60} h` : `Reach in ${m} min`),
  timerOnHelp: `If you haven't tapped "I've arrived" by then, Lantern asks if you're safe and your guardian sees you as late. If your phone dies, they still see your last position.`,
  timerOffHelp: 'Your guardian sees where you are, but is not told if you are late.',
  reachByThenTap: (t: string) => `Reach by ${t}, then tap "I've arrived".`,
  msgWithTimer: (t: string, url: string) => `I'm on my way and sharing my live location on Lantern. I should reach by ${t}; if I don't confirm I've arrived, the page will show me as late. Open: ${url}`,
  msgNoTimer: (t: string, url: string) => `I'm sharing my live location with you on Lantern until ${t}. Open: ${url}`,
  // guardian page
  trip: (name: string) => `${name}'s trip`,
  notConfirmed: (name: string, t: string, mins: number) => `${name} has not confirmed arriving. They planned to arrive by ${t} (${mins} min ago).`,
  endedWithoutConfirm: ' Sharing has ended without confirmation; below is the last position their phone sent.',
  callThem: ' Call them. If you cannot reach them, call 112 and share the location below.',
  arrivedAt: (name: string, t: string | null) => `${name} arrived safely${t ? ` at ${t}` : ''}. Sharing has stopped and their location was deleted.`,
  stopped: (name: string) => `${name} stopped sharing their location.`,
  expired: 'This share has expired.',
  noLongerAvailable: ' Their location is no longer available.',
  alertMe: (name: string, timer: boolean) => `Alert me on this phone if ${name} ${timer ? 'is late or ' : ''}presses SOS`,
  alertsPush: '🔔 Alerts on: this phone will be notified even if you close this page.',
  alertsOpen: '🔔 Alerts on while this page stays open. (On iPhone, add Lantern to the Home Screen for alerts when closed.)',
  alertsBlocked: 'Notifications are blocked for this site. Allow them in your browser settings, or keep this page open and check it.',
  reachBy: (t: string) => `Reach by ${t}`,
  sharingUntil: (t: string) => `Sharing until ${t}`,
  lastPosition: (age: string) => `Last position ${age}`,
  waitingFirst: 'Waiting for first position…',
  batteryLow: ' (low)',
  stale: 'No new position for a while. Their phone may be locked, offline or out of battery. Consider calling them.',
  sosBanner: (name: string) => `${name} triggered SOS. Call them now; if you cannot reach them, call 112 and share the location below.`,
  openInMaps: 'Open in Maps',
  call112: 'Call 112',
  guardianFooter: 'Lantern shows the position the phone last reported. Phones can pause location updates when locked or in poor signal; always check the time shown above. Lantern does not alert police or anyone else automatically.',
  // offline & SOS
  offline: 'No internet. Routes still work where the night map is saved on this phone; SOS can text your guardians and call 112.',
  textGuardians: (n: number) => (n === 1 ? 'Text my guardian' : `Text all ${n} guardians`),
  smsOnlineHelp: 'The text opens your messaging app with your location filled in: tap Send. It works even without internet.',
  smsOfflineHelp: 'No internet: use "Call 112" or the text message. SMS works with mobile signal alone.',
  callOfflineHelp: 'No internet: use "Call 112". Calls work with mobile signal alone.',
  noLocationYet: ' Your location is not available yet, so the text says so.',
  addGuardians: ' Add guardians in your profile so you can text them in one tap.',
  // route card
  cityMapNote: '🌙 Lantern night map: every street checked for the hour you travel. Works offline in this city.',
  whyRoutes: 'Why these routes? (details)',
  // SMS (in the sender's language)
  sms: {
    from: (name: string) => `SOS from ${name} (sent with Lantern): I need help now.`,
    fromAnon: 'SOS (sent with Lantern): I need help now.',
    myLocation: 'My location',
    lastKnown: 'Last known location',
    noLocation: 'My location is not available.',
    live: 'Live',
    battery: (n: number) => `Battery ${n}%.`,
    call112: 'If you cannot reach me, call 112.',
  },
};

export type SafetyText = typeof en;

// TODO(human-review): Native-speaker Hindi & Marathi review required for all safety wording before public launch.
const hi: SafetyText = {
  fbTitle: 'यह सफ़र कैसा लगा?',
  fbSubtitle: dest => `आपका जवाब Lantern को अपने सुरक्षा अनुमान जाँचने में मदद करता है${dest ? ` (${dest} तक का सफ़र)` : ''}। यह गुमनाम है: नाम या लोकेशन नहीं भेजी जाती।`,
  fbSafe: 'सुरक्षित लगा',
  fbOk: 'ठीक',
  fbUneasy: 'असहज लगा',
  fbTagsTitle: 'कुछ ध्यान दिया? (वैकल्पिक)',
  fbTags: { lit: 'अच्छी रोशनी', shops: 'दुकानें खुली', police: 'पुलिस दिखी', dark: 'अंधेरा हिस्सा', isolated: 'सुनसान', dogs: 'आवारा कुत्ते' },
  fbComment: 'वैकल्पिक टिप्पणी (कृपया नाम या पता न लिखें)',
  fbSend: 'भेजें',
  fbSending: 'भेजा जा रहा है…',
  fbChoose: 'बताएँ कैसा लगा',
  fbThanks: 'धन्यवाद। इससे अगला रास्ता बेहतर बनेगा।',
  fbReportDark: 'मैप पर अंधेरी या असुरक्षित जगह चिह्नित करें',
  fbNotNow: 'अभी नहीं',
  fbErrServer: 'सर्वर आपका जवाब सेव नहीं कर सका। कुछ सेव नहीं हुआ; फिर कोशिश करें।',
  fbErrRate: 'इस कनेक्शन से बहुत जवाब आए। कुछ देर बाद कोशिश करें।',
  fbErrOffline: 'कनेक्शन नहीं है। कुछ सेव नहीं हुआ; ऑनलाइन होने पर फिर कोशिश करें।',
  back: 'वापस',
  updatesEvery: 'हर 10 सेकंड में अपडेट',
  retrying: 'कनेक्शन में समस्या, फिर से कोशिश…',
  liveBy: t => `लाइव · ${t} तक`,
  sharingLive: 'लाइव शेयर हो रहा है',
  late: ' (देर)',
  plus15: '+15 मिनट',
  arrivedShort: 'मैं पहुँच गई/गया',
  arrivedToast: 'आपके अभिभावक को बता दिया गया है कि आप पहुँच गए। शेयरिंग बंद हो गई।',
  areYouSafe: 'क्या आप सुरक्षित हैं?',
  plannedBy: (t, who) => `आपको ${t} तक पहुँचना था। ${who} अब ट्रैकिंग पेज पर आपकी यात्रा को देर से देख रहे हैं।`,
  yourGuardian: 'आपके अभिभावक',
  arrivedSafely: 'मैं सुरक्षित पहुँच गई/गया',
  more15: 'मैं ठीक हूँ, 15 मिनट और',
  needHelp: 'मुझे मदद चाहिए (SOS)',
  batteryLowTitle: 'बैटरी कम: बैटरी बचाने के लिए हर 30 सेकंड में अपडेट',
  timerTitle: 'सुरक्षित पहुँच टाइमर',
  noTimer: 'टाइमर नहीं',
  reachIn: (m, route) => (route ? `${m} मिनट में पहुँचूँगी/गा (आपका रास्ता)` : m >= 60 ? `${m / 60} घंटे में पहुँचूँगी/गा` : `${m} मिनट में पहुँचूँगी/गा`),
  timerOnHelp: 'अगर तब तक आपने "मैं पहुँच गई/गया" नहीं दबाया, तो Lantern पूछेगा कि आप सुरक्षित हैं या नहीं, और अभिभावक को आप देर से दिखेंगे। फ़ोन बंद हो जाए तब भी उन्हें आपकी आख़िरी लोकेशन दिखेगी।',
  timerOffHelp: 'अभिभावक देख सकते हैं कि आप कहाँ हैं, पर देर होने पर उन्हें नहीं बताया जाएगा।',
  reachByThenTap: t => `${t} तक पहुँचें, फिर "मैं पहुँच गई/गया" दबाएँ।`,
  msgWithTimer: (t, url) => `मैं रास्ते में हूँ और Lantern पर अपनी लाइव लोकेशन शेयर कर रही/रहा हूँ। मुझे ${t} तक पहुँचना है; अगर मैं पहुँचने की पुष्टि न करूँ, तो पेज मुझे देर से दिखाएगा। खोलें: ${url}`,
  msgNoTimer: (t, url) => `मैं Lantern पर ${t} तक अपनी लाइव लोकेशन आपके साथ शेयर कर रही/रहा हूँ। खोलें: ${url}`,
  trip: name => `${name} की यात्रा`,
  notConfirmed: (name, t, mins) => `${name} ने पहुँचने की पुष्टि नहीं की है। उन्हें ${t} तक पहुँचना था (${mins} मिनट पहले)।`,
  endedWithoutConfirm: ' शेयरिंग बिना पुष्टि के ख़त्म हो गई; नीचे उनके फ़ोन से भेजी गई आख़िरी लोकेशन है।',
  callThem: ' उन्हें फ़ोन करें। संपर्क न हो तो 112 पर कॉल करें और नीचे की लोकेशन बताएँ।',
  arrivedAt: (name, t) => `${name} सुरक्षित पहुँच गए${t ? ` (${t})` : ''}। शेयरिंग बंद हो गई और उनकी लोकेशन हटा दी गई।`,
  stopped: name => `${name} ने लोकेशन शेयर करना बंद कर दिया।`,
  expired: 'यह शेयर समाप्त हो गया है।',
  noLongerAvailable: ' उनकी लोकेशन अब उपलब्ध नहीं है।',
  alertMe: (name, timer) => `अगर ${name} ${timer ? 'देर करें या ' : ''}SOS दबाएँ तो इस फ़ोन पर सूचना दें`,
  alertsPush: '🔔 सूचनाएँ चालू: यह पेज बंद होने पर भी इस फ़ोन पर सूचना आएगी।',
  alertsOpen: '🔔 सूचनाएँ तभी तक जब तक यह पेज खुला है। (iPhone पर बंद पेज के लिए Lantern को होम स्क्रीन पर जोड़ें।)',
  alertsBlocked: 'इस साइट के लिए सूचनाएँ बंद हैं। ब्राउज़र सेटिंग में अनुमति दें, या यह पेज खुला रखें।',
  reachBy: t => `${t} तक पहुँचना है`,
  sharingUntil: t => `${t} तक शेयरिंग`,
  lastPosition: age => `आख़िरी लोकेशन ${age}`,
  waitingFirst: 'पहली लोकेशन का इंतज़ार…',
  batteryLow: ' (कम)',
  stale: 'कुछ देर से नई लोकेशन नहीं आई। फ़ोन लॉक, ऑफ़लाइन या बैटरी ख़त्म हो सकती है। उन्हें फ़ोन करें।',
  sosBanner: name => `${name} ने SOS दबाया है। अभी फ़ोन करें; संपर्क न हो तो 112 पर कॉल करें और नीचे की लोकेशन बताएँ।`,
  openInMaps: 'मैप में खोलें',
  call112: '112 पर कॉल करें',
  guardianFooter: 'Lantern फ़ोन की आख़िरी भेजी गई लोकेशन दिखाता है। लॉक या कमज़ोर सिग्नल में फ़ोन अपडेट रोक सकते हैं; ऊपर दिखाया समय ज़रूर देखें। Lantern पुलिस या किसी और को अपने-आप सूचना नहीं देता।',
  offline: 'इंटरनेट नहीं है। जहाँ नाइट मैप फ़ोन में सेव है वहाँ रास्ते चलते रहेंगे; SOS से अभिभावकों को SMS और 112 पर कॉल कर सकते हैं।',
  textGuardians: n => (n === 1 ? 'अभिभावक को SMS करें' : `सभी ${n} अभिभावकों को SMS करें`),
  smsOnlineHelp: 'SMS ऐप आपकी लोकेशन के साथ खुलेगा: भेजें दबाएँ। यह बिना इंटरनेट के भी काम करता है।',
  smsOfflineHelp: 'इंटरनेट नहीं: "112 पर कॉल करें" या SMS का उपयोग करें। SMS सिर्फ़ मोबाइल सिग्नल से चलता है।',
  callOfflineHelp: 'इंटरनेट नहीं: "112 पर कॉल करें"। कॉल सिर्फ़ मोबाइल सिग्नल से चलती है।',
  noLocationYet: ' आपकी लोकेशन अभी उपलब्ध नहीं है, SMS में यही लिखा जाएगा।',
  addGuardians: ' प्रोफ़ाइल में अभिभावक जोड़ें ताकि एक टैप में SMS कर सकें।',
  cityMapNote: '🌙 Lantern नाइट मैप: आपके सफ़र के समय के हिसाब से हर गली जाँची गई। इस शहर में बिना इंटरनेट भी चलता है।',
  whyRoutes: 'ये रास्ते क्यों? (विवरण)',
  sms: {
    from: name => `${name} की ओर से SOS (Lantern से भेजा गया): मुझे अभी मदद चाहिए।`,
    fromAnon: 'SOS (Lantern से भेजा गया): मुझे अभी मदद चाहिए।',
    myLocation: 'मेरी लोकेशन',
    lastKnown: 'आख़िरी ज्ञात लोकेशन',
    noLocation: 'मेरी लोकेशन उपलब्ध नहीं है।',
    live: 'लाइव',
    battery: n => `बैटरी ${n}%।`,
    call112: 'मुझसे संपर्क न हो तो 112 पर कॉल करें।',
  },
};

const mr: SafetyText = {
  fbTitle: 'हा प्रवास कसा वाटला?',
  fbSubtitle: dest => `तुमचे उत्तर Lantern ला सुरक्षा अंदाज तपासायला मदत करते${dest ? ` (${dest} पर्यंतचा प्रवास)` : ''}. हे निनावी आहे: नाव किंवा ठिकाण पाठवले जात नाही.`,
  fbSafe: 'सुरक्षित वाटले',
  fbOk: 'ठीक',
  fbUneasy: 'अस्वस्थ वाटले',
  fbTagsTitle: 'काही लक्षात आले? (ऐच्छिक)',
  fbTags: { lit: 'चांगला उजेड', shops: 'दुकाने उघडी', police: 'पोलीस दिसले', dark: 'अंधारा भाग', isolated: 'निर्जन', dogs: 'भटकी कुत्री' },
  fbComment: 'ऐच्छिक नोंद (कृपया नाव किंवा पत्ता लिहू नका)',
  fbSend: 'पाठवा',
  fbSending: 'पाठवत आहे…',
  fbChoose: 'कसे वाटले ते निवडा',
  fbThanks: 'धन्यवाद. यामुळे पुढचा मार्ग अधिक चांगला होईल.',
  fbReportDark: 'नकाशावर अंधारी किंवा असुरक्षित जागा दाखवा',
  fbNotNow: 'आत्ता नको',
  fbErrServer: 'सर्व्हर तुमचे उत्तर साठवू शकला नाही. काहीही साठवले नाही; पुन्हा प्रयत्न करा.',
  fbErrRate: 'या कनेक्शनवरून खूप उत्तरे आली. थोड्या वेळाने प्रयत्न करा.',
  fbErrOffline: 'कनेक्शन नाही. काहीही साठवले नाही; ऑनलाइन झाल्यावर पुन्हा प्रयत्न करा.',
  back: 'मागे',
  updatesEvery: 'दर 10 सेकंदांनी अपडेट',
  retrying: 'कनेक्शनमध्ये अडचण, पुन्हा प्रयत्न…',
  liveBy: t => `लाइव · ${t} पर्यंत`,
  sharingLive: 'लाइव शेअरिंग सुरू',
  late: ' (उशीर)',
  plus15: '+15 मिनिटे',
  arrivedShort: 'मी पोहोचले/पोहोचलो',
  arrivedToast: 'तुम्ही पोहोचल्याचे पालकांना कळवले. शेअरिंग थांबले.',
  areYouSafe: 'तुम्ही सुरक्षित आहात का?',
  plannedBy: (t, who) => `तुम्ही ${t} पर्यंत पोहोचणार होता. ${who} यांना ट्रॅकिंग पेजवर तुमचा प्रवास उशिरा झाल्याचे दिसत आहे.`,
  yourGuardian: 'तुमचे पालक',
  arrivedSafely: 'मी सुरक्षित पोहोचले/पोहोचलो',
  more15: 'मी ठीक आहे, अजून 15 मिनिटे',
  needHelp: 'मला मदत हवी आहे (SOS)',
  batteryLowTitle: 'बॅटरी कमी: बॅटरी वाचवण्यासाठी दर 30 सेकंदांनी अपडेट',
  timerTitle: 'सुरक्षित पोहोच टायमर',
  noTimer: 'टायमर नको',
  reachIn: (m, route) => (route ? `${m} मिनिटांत पोहोचेन (तुमचा मार्ग)` : m >= 60 ? `${m / 60} तासात पोहोचेन` : `${m} मिनिटांत पोहोचेन`),
  timerOnHelp: 'तोपर्यंत "मी पोहोचले/पोहोचलो" दाबले नाही, तर Lantern तुम्ही सुरक्षित आहात का ते विचारेल आणि पालकांना उशीर झाल्याचे दिसेल. फोन बंद पडला तरी त्यांना तुमचे शेवटचे ठिकाण दिसेल.',
  timerOffHelp: 'पालकांना तुम्ही कुठे आहात ते दिसेल, पण उशीर झाल्यास कळवले जाणार नाही.',
  reachByThenTap: t => `${t} पर्यंत पोहोचा, मग "मी पोहोचले/पोहोचलो" दाबा.`,
  msgWithTimer: (t, url) => `मी निघाले/निघालो आहे आणि Lantern वर माझे लाइव ठिकाण शेअर करत आहे. मी ${t} पर्यंत पोहोचणार आहे; मी पोहोचल्याची खात्री केली नाही तर पेजवर उशीर दिसेल. उघडा: ${url}`,
  msgNoTimer: (t, url) => `मी Lantern वर ${t} पर्यंत माझे लाइव ठिकाण तुमच्यासोबत शेअर करत आहे. उघडा: ${url}`,
  trip: name => `${name} यांचा प्रवास`,
  notConfirmed: (name, t, mins) => `${name} यांनी पोहोचल्याची खात्री केलेली नाही. ते ${t} पर्यंत पोहोचणार होते (${mins} मिनिटांपूर्वी).`,
  endedWithoutConfirm: ' खात्री न करता शेअरिंग संपले; खाली त्यांच्या फोनने पाठवलेले शेवटचे ठिकाण आहे.',
  callThem: ' त्यांना फोन करा. संपर्क न झाल्यास 112 वर कॉल करा आणि खालील ठिकाण सांगा.',
  arrivedAt: (name, t) => `${name} सुरक्षित पोहोचले${t ? ` (${t})` : ''}. शेअरिंग थांबले आणि त्यांचे ठिकाण हटवले.`,
  stopped: name => `${name} यांनी ठिकाण शेअर करणे थांबवले.`,
  expired: 'हे शेअरिंग संपले आहे.',
  noLongerAvailable: ' त्यांचे ठिकाण आता उपलब्ध नाही.',
  alertMe: (name, timer) => `${name} यांना ${timer ? 'उशीर झाला किंवा ' : ''}त्यांनी SOS दाबले तर या फोनवर सूचना द्या`,
  alertsPush: '🔔 सूचना सुरू: हे पेज बंद केले तरी या फोनवर सूचना येईल.',
  alertsOpen: '🔔 हे पेज उघडे असेपर्यंत सूचना. (iPhone वर बंद पेजसाठी Lantern होम स्क्रीनवर जोडा.)',
  alertsBlocked: 'या साइटसाठी सूचना बंद आहेत. ब्राउझर सेटिंगमध्ये परवानगी द्या, किंवा हे पेज उघडे ठेवा.',
  reachBy: t => `${t} पर्यंत पोहोचणार`,
  sharingUntil: t => `${t} पर्यंत शेअरिंग`,
  lastPosition: age => `शेवटचे ठिकाण ${age}`,
  waitingFirst: 'पहिल्या ठिकाणाची वाट पाहत आहे…',
  batteryLow: ' (कमी)',
  stale: 'काही वेळ नवीन ठिकाण आलेले नाही. फोन लॉक, ऑफलाइन किंवा बॅटरी संपलेली असू शकते. त्यांना फोन करा.',
  sosBanner: name => `${name} यांनी SOS दाबले आहे. आत्ता फोन करा; संपर्क न झाल्यास 112 वर कॉल करा आणि खालील ठिकाण सांगा.`,
  openInMaps: 'नकाशात उघडा',
  call112: '112 वर कॉल करा',
  guardianFooter: 'Lantern फोनने शेवटचे पाठवलेले ठिकाण दाखवते. लॉक किंवा कमकुवत सिग्नलमध्ये फोन अपडेट थांबवू शकतो; वर दाखवलेली वेळ नक्की पाहा. Lantern पोलीस किंवा इतर कोणालाही आपोआप कळवत नाही.',
  offline: 'इंटरनेट नाही. जिथे नाईट मॅप फोनमध्ये साठवलेला आहे तिथे मार्ग चालतील; SOS मधून पालकांना SMS आणि 112 वर कॉल करता येईल.',
  textGuardians: n => (n === 1 ? 'पालकांना SMS करा' : `सर्व ${n} पालकांना SMS करा`),
  smsOnlineHelp: 'SMS अ‍ॅप तुमच्या ठिकाणासह उघडेल: पाठवा दाबा. हे इंटरनेटशिवायही चालते.',
  smsOfflineHelp: 'इंटरनेट नाही: "112 वर कॉल करा" किंवा SMS वापरा. SMS फक्त मोबाइल सिग्नलवर चालतो.',
  callOfflineHelp: 'इंटरनेट नाही: "112 वर कॉल करा". कॉल फक्त मोबाइल सिग्नलवर चालतो.',
  noLocationYet: ' तुमचे ठिकाण अजून उपलब्ध नाही, SMS मध्ये तसेच लिहिले जाईल.',
  addGuardians: ' प्रोफाइलमध्ये पालक जोडा म्हणजे एका टॅपमध्ये SMS करता येईल.',
  cityMapNote: '🌙 Lantern नाईट मॅप: तुमच्या प्रवासाच्या वेळेनुसार प्रत्येक रस्ता तपासला. या शहरात इंटरनेटशिवायही चालतो.',
  whyRoutes: 'हे मार्ग का? (तपशील)',
  sms: {
    from: name => `${name} कडून SOS (Lantern वरून पाठवले): मला आत्ता मदत हवी आहे.`,
    fromAnon: 'SOS (Lantern वरून पाठवले): मला आत्ता मदत हवी आहे.',
    myLocation: 'माझे ठिकाण',
    lastKnown: 'शेवटचे माहीत ठिकाण',
    noLocation: 'माझे ठिकाण उपलब्ध नाही.',
    live: 'लाइव',
    battery: n => `बॅटरी ${n}%.`,
    call112: 'माझ्याशी संपर्क न झाल्यास 112 वर कॉल करा.',
  },
};

export const SAFETY_TEXT: Record<Lang, SafetyText> = { en, hi, mr };

export function safetyText(lang: Lang = current): SafetyText {
  return SAFETY_TEXT[lang] ?? en;
}

/** React hook: texts in the current app language (re-renders when it changes). */
export function useSafetyText(): SafetyText {
  const lang = useSyncExternalStore(subscribe, getSafetyLanguage, getSafetyLanguage);
  return safetyText(lang);
}
