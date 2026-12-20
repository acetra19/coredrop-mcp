// German, Japanese and (via i18n-zh.js) Chinese / (i18n-nl.js) Dutch for the generated CalloutCore texts (questions, details, bot reasons).
// Rule based on purpose: the texts come from a fixed set of templates, so fixed patterns translate them exactly,
// for free and also for questions that already exist. Anything a rule does not know stays English.
import { FUN_Q, FUN_S } from './fun.js';
import { zh } from './i18n-zh.js';
import { nl } from './i18n-nl.js';
export const LANGS = ['en', 'de', 'ja', 'zh', 'nl'];

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON3 = MONTHS.map((m) => m.slice(0, 3));
const DE_MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DE_DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const JA_DAYS = ['月', '火', '水', '木', '金', '土', '日'];
const ZH_DAYS = ['一', '二', '三', '四', '五', '六', '日'];
const NL_MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const NL_DAYS = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const mi = (name) => { const i = MONTHS.indexOf(name); return i >= 0 ? i : MON3.indexOf(name); };

/** A date phrase as the English templates write it → { de, ja, zh, nl, kind } (kind: day | eom | full | ny | settle | other). */
function date(d) {
  let m;
  if ((m = d.match(/^(\w+day) (\d+) (\w+), (\d\d:\d\d)$/)) && DAYS.includes(m[1]) && mi(m[3]) >= 0) {
    const i = mi(m[3]), w = DAYS.indexOf(m[1]);
    return { kind: 'day', de: `${DE_DAYS[w]}, ${m[2]}. ${DE_MONTHS[i]}, ${m[4]}`, ja: `${i + 1}月${m[2]}日(${JA_DAYS[w]}) ${m[4]}`, zh: `${i + 1}月${m[2]}日（周${ZH_DAYS[w]}）${m[4]}`, nl: `${NL_DAYS[w]} ${m[2]} ${NL_MONTHS[i]}, ${m[4]}` };
  }
  if ((m = d.match(/^the end of (\w+) (\d{4})$/)) && mi(m[1]) >= 0) return { kind: 'eom', de: `Ende ${DE_MONTHS[mi(m[1])]} ${m[2]}`, ja: `${m[2]}年${mi(m[1]) + 1}月末`, zh: `${m[2]}年${mi(m[1]) + 1}月底`, nl: `eind ${NL_MONTHS[mi(m[1])]} ${m[2]}` };
  if ((m = d.match(/^(\d+) (\w+) (\d{4})$/)) && mi(m[2]) >= 0) return { kind: 'full', de: `${m[1]}. ${DE_MONTHS[mi(m[2])]} ${m[3]}`, ja: `${m[3]}年${mi(m[2]) + 1}月${m[1]}日`, zh: `${m[3]}年${mi(m[2]) + 1}月${m[1]}日`, nl: `${m[1]} ${NL_MONTHS[mi(m[2])]} ${m[3]}` };
  if ((m = d.match(/^(\d+) (\w+) (\d{4}), (\d\d:\d\d) CET$/)) && mi(m[2]) >= 0) return { kind: 'full', de: `${m[1]}. ${DE_MONTHS[mi(m[2])]} ${m[3]}, ${m[4]} Uhr`, ja: `${m[3]}年${mi(m[2]) + 1}月${m[1]}日 ${m[4]} (CET)`, zh: `${m[3]}年${mi(m[2]) + 1}月${m[1]}日 ${m[4]}（CET）`, nl: `${m[1]} ${NL_MONTHS[mi(m[2])]} ${m[3]}, ${m[4]} uur` };
  if ((m = d.match(/^(\d+) (\w+)$/)) && mi(m[2]) >= 0) return { kind: 'full', de: `${m[1]}. ${DE_MONTHS[mi(m[2])]}`, ja: `${mi(m[2]) + 1}月${m[1]}日`, zh: `${mi(m[2]) + 1}月${m[1]}日`, nl: `${m[1]} ${NL_MONTHS[mi(m[2])]}` };
  if (d === 'DATE') return { kind: 'full', de: 'DATE', ja: 'DATE', zh: 'DATE', nl: 'DATE' }; // template examples
  if (d === 'New Year') return { kind: 'ny', de: 'Neujahr', ja: '年明け', zh: '新年', nl: 'Nieuwjaar' };
  if (d === 'the settle time') return { kind: 'settle', de: 'dem Auflösezeitpunkt', ja: '確定時刻', zh: '结算时刻', nl: 'het moment van de uitslag' };
  if (d === 'the last day of the month, 20:00 CET') return { kind: 'other', de: 'dem letzten Tag des Monats, 20:00 Uhr', ja: '月末日 20:00 (CET)', zh: '当月最后一天 20:00（CET）', nl: 'de laatste dag van de maand, 20:00 uur' };
  return null;
}
/** German preposition + date. */
function deAt(prep, d) {
  if (d.kind === 'eom') return (prep === 'at' ? '' : 'bis ') + d.de;
  if (d.kind === 'ny') return prep === 'before' ? 'vor Neujahr' : 'bis Neujahr';
  if (prep === 'by' || prep === 'until') return 'bis ' + (d.kind === 'full' ? 'zum ' : '') + d.de;
  if (prep === 'before') return 'vor ' + d.de;
  return 'am ' + d.de;
}

const PFX = { Daily: ['Täglich', '毎日'], Weekly: ['Wöchentlich', '毎週'], Monthly: ['Monatlich', '毎月'], 'End of week': ['Zum Wochenende', '週末'], 'End of month': ['Zum Monatsende', '月末'], 'End of year': ['Zum Jahresende', '年末'] };

// Each rule: [regex on the English question without prefix, (match, L) => text] where L(i) gives the translated date of group i.
const Q = [
  [/^Will Derek be mentioned in the next Core Chronicles\?$/, (m, d, lang) => (lang === 'de' ? 'Wird Derek in den nächsten Core Chronicles erwähnt?' : '次のCore ChroniclesでDerekの名前は出る？')],
  ...FUN_Q,
  [/^will 1 (XCB|CTN) be above (\$[\d.,]+)( \(today's price\))? (on|at|by) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Liegt 1 ${m[1]} ${deAt(m[4], d(5))} über ${m[2]}${m[3] ? ' (heutiger Kurs)' : ''}?`
    : `${d(5).ja}に1 ${m[1]}は${m[2]}${m[3] ? '(現在値)' : ''}を上回る？`, 5],
  [/^will 1 (XCB|CTN) cost at least (\$[\d.,]+)( \(today's price\))? (on|at|by) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Kostet 1 ${m[1]} ${deAt(m[4], d(5))} mindestens ${m[2]}${m[3] ? ' (heutiger Kurs)' : ''}?`
    : `${d(5).ja}に1 ${m[1]}は${m[2]}${m[3] ? '(現在値)' : ''}以上？`, 5],
  [/^what will (XCB|CTN)'s market cap be (on|at) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie hoch ist die Marktkapitalisierung von ${m[1]} ${deAt(m[2], d(3))}?` : `${d(3).ja}の${m[1]}の時価総額は？`, 3],
  [/^what will 1 (XCB|CTN) cost in USD on (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Was kostet 1 ${m[1]} ${deAt('on', d(2))} in USD?` : `${d(2).ja}の1 ${m[1]}の価格(USD)は？`, 2],
  [/^will (XCB|CTN)'s market cap be at least (\$[\d.,]+M?) on (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Liegt die Marktkapitalisierung von ${m[1]} ${deAt('on', d(3))} bei mindestens ${m[2]}?` : `${d(3).ja}に${m[1]}の時価総額は${m[2]}以上？`, 3],
  [/^how many dOckie holders will there be (on|at) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie viele dOckie-Halter gibt es ${deAt(m[1], d(2))}?` : `${d(2).ja}のdOckie保有者数は？`, 2],
  [/^Will Core's big marketing campaign start before 31 January 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Startet Cores große Marketingkampagne vor dem 31. Januar 2027?' : 'Coreの大規模マーケティングキャンペーンは2027年1月31日までに始まる？')],
  [/^Will CorePort go live for everyone before the end of 2026\?$/i, (m, d, lang) => (lang === 'de' ? 'Geht CorePort noch vor Ende 2026 für alle live?' : 'CorePortは2026年内に一般公開される？')],
  [/^Will CorePort go live for everyone before 31 January 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Geht CorePort vor dem 31. Januar 2027 für alle live?' : 'CorePortは2027年1月31日までに一般公開される？')],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until Sunday 27 December, 20:00\?$/i, (m, d, lang) => (lang === 'de' ? 'XCB gegen CTN: Legt XCB bis Sonntag, 27. Dezember, 20:00 Uhr prozentual mehr zu als CTN?' : 'XCB対CTN:12月27日(日) 20:00までにXCBはCTNより大きく(%で)上がる？')],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until 31 December 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'XCB gegen CTN: Legt XCB bis zum 31. Dezember 2027 prozentual mehr zu als CTN?' : 'XCB対CTN：2027年12月31日までにXCBはCTNより大きく（%で）上がる？')],
  [/^How many callers will CalloutCore have by 31 December 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Wie viele Caller hat CalloutCore bis zum 31. Dezember 2027?' : '2027年12月31日までにCalloutCoreの参加者は何人になる？')],
  [/^Will the Ethereum ↔ XCB bridge be open to everyone before the end of 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Ist die Ethereum-↔-XCB-Brücke vor Ende 2027 für alle offen?' : 'Ethereum↔XCBブリッジは2027年内に誰でも使えるようになる？')],
  [/^Will another exchange besides Ping start trading XCB in 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Nimmt 2027 neben Ping eine weitere Börse den Handel mit XCB auf?' : '2027年にPing以外の取引所でもXCBの取引が始まる？')],
  [/^Will ARAX file its 2025 annual report \(10-K\) with the SEC before the end of 2026\?$/i, (m, d, lang) => (lang === 'de' ? 'Reicht ARAX den Jahresbericht 2025 (10-K) noch vor Ende 2026 bei der SEC ein?' : 'ARAXは2025年の年次報告書（10-K）を2026年内にSECへ提出する？')],
  [/^will a Core Minute or Core Chronicle mention Derek between Wednesday and (.+)\?$/i, (m, d, lang) => (lang === 'de' ? `Wird Derek zwischen Mittwoch und ${d(1).de} Uhr in einer Core Minute oder Core Chronicle erwähnt?` : `水曜から${d(1).ja}までのCore MinuteまたはCore ChronicleでDerekの名前は出る？`), 1],
  [/^Will Ping Exchange list a new token before 31 December 2026\?$/i, (m, d, lang) => (lang === 'de' ? 'Listet Ping Exchange vor dem 31. Dezember 2026 einen neuen Token?' : 'Ping Exchangeは2026年12月31日までに新しいトークンを上場する？')],
  [/^Will physical Wall Money cards be shipped by 28 February 2027\?$/i, (m, d, lang) => (lang === 'de' ? 'Werden die physischen Wall-Money-Karten bis zum 28. Februar 2027 verschickt?' : 'Wall Moneyの物理カードは2027年2月28日までに発送される？')],
  [/^How many callers will CalloutCore have by 31 December 2026\?$/i, (m, d, lang) => (lang === 'de' ? 'Wie viele Caller hat CalloutCore bis zum 31. Dezember 2026?' : '2026年12月31日までにCalloutCoreの予想参加者は何人になる？')],
  [/^How many players will call this very question before (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie viele Spieler tippen ${deAt('by', d(1))} auf genau diese Frage?` : `${d(1).ja}までに、まさにこの質問に何人が予想する？`, 1],
  [/^Lucky 7: will the XCB price on (.+) end in a 7\?$/i, (m, d, lang) => lang === 'de'
    ? `Glücks-7: Endet der XCB-Kurs ${deAt('on', d(1))} auf eine 7?` : `ラッキー7：${d(1).ja}のXCB価格は7で終わる？`, 1],
  [/^Block race: will Core reach block ([\d,]+) before New Year\?$/i, (m, d, lang) => lang === 'de'
    ? `Blockrennen: Erreicht Core vor Silvester Block ${m[1].replace(/,/g, '.')}?` : `ブロックレース：年明け前にCoreはブロック${m[1]}に到達する？`],
  [/^New Year coin flip: will the first Core block of 2027 have an even number\?$/i, (m, d, lang) => lang === 'de'
    ? 'Neujahrs-Münzwurf: Hat der erste Core-Block 2027 eine gerade Nummer?' : '新年コイントス：2027年最初のCoreブロックの番号は偶数？'],
  [/^how many QPON coupons will be issued (?:from now until|by) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie viele QPON-Gutscheine werden ${deAt('by', d(1))} ausgestellt?` : `${d(1).ja}までに発行されるQPONクーポンの数は？`, 1],
  [/^how much dOckie will be burned on the dOckie Wall (?:from now until|by) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie viel dOckie wird ${deAt('by', d(1))} auf der dOckie-Wand verbrannt?` : `${d(1).ja}までにdOckieウォールでバーンされるdOckieの量は？`, 1],
  [/^will dOckie have at least ([\d,]+) holders (?:at|by) (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Hat dOckie ${deAt('at', d(2))} mindestens ${m[1].replace(/,/g, '.')} Halter?` : `${d(2).ja}にdOckieの保有者は${m[1]}以上？`, 2],
  [/^will the dOckie Wall reach ([\d,]+) dOckie burned by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Erreicht die dOckie-Wand ${deAt('by', d(2))} ${m[1].replace(/,/g, '.')} verbrannte dOckie?` : `${d(2).ja}までにdOckieウォールのバーン量は${m[1]}に届く？`, 2],
  [/^will at least ([\d,]+) dOckie be burned on the dOckie Wall by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Werden ${deAt('by', d(2))} mindestens ${m[1].replace(/,/g, '.')} dOckie auf der dOckie-Wand verbrannt?` : `${d(2).ja}までにdOckieウォールで${m[1]} dOckie以上がバーンされる？`, 2],
  [/^will someone post on the dOckie Wall before (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Postet jemand ${deAt('before', d(1))} auf der dOckie-Wand?` : `${d(1).ja}より前にdOckieウォールに誰かが投稿する？`, 1],
  [/^will the dOckie Wall have at least ([\d,]+) posts by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Hat die dOckie-Wand ${deAt('by', d(2))} mindestens ${m[1].replace(/,/g, '.')} Posts?` : `${d(2).ja}までにdOckieウォールの投稿は${m[1]}件以上？`, 2],
  [/^will Ping Exchange be listed on CoinMarketCap by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wird die Börse Ping ${deAt('by', d(1))} auf CoinMarketCap gelistet?` : `${d(1).ja}までにPing取引所はCoinMarketCapに掲載される？`, 1],
  [/^will dOckie be listed in the official Core token registry by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Wird dOckie ${deAt('by', d(1))} in die offizielle Core-Token-Liste aufgenommen?` : `${d(1).ja}までにdOckieは公式Coreトークンリストに掲載される？`, 1],
  [/^will the token (.+) be in the official Core token registry by (.+)\?$/i, (m, d, lang) => lang === 'de'
    ? `Steht der Token ${m[1]} ${deAt('by', d(2))} in der offiziellen Core-Token-Liste?` : `${d(2).ja}までにトークン${m[1]}は公式Coreトークンリストに載る？`, 2],
  [/^how many views will the next (Short|video) on (.+) get in its first 24 hours\?$/i, (m, d, lang) => lang === 'de'
    ? `Wie viele Aufrufe bekommt das nächste ${m[1] === 'Short' ? 'Short' : 'Video'} auf ${m[2]} in den ersten 24 Stunden?` : `${m[2]}の次の${m[1] === 'Short' ? 'ショート' : '動画'}は最初の24時間で何回再生される？`, 0],
];

function question(text, lang) {
  let pfx = '', rest = text;
  const p = text.match(/^(Daily|Weekly|Monthly|End of week|End of month|End of year): (.+)$/);
  if (p) { pfx = PFX[p[1]][lang === 'de' ? 0 : 1] + (lang === 'de' ? ': ' : '：'); rest = p[2]; }
  for (const [re, f, di] of Q) {
    const m = rest.match(re); if (!m) continue;
    const cache = {};
    const d = (i) => (cache[i] ||= date(m[i]));
    if (di && !d(di)) return text; // unknown date format: keep English
    return pfx + f(m, d, lang);
  }
  return text;
}

const num = (s, lang) => (lang === 'de' ? s.replace(/,/g, '.') : s);
const C3 = ['(?:XCB|CTN)'];
// Detail sentences
const S = [
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(18 Dec 2026\)\.$/, (m, lang) => (lang === 'de' ? `Startpreise: XCB ${m[1]}, CTN ${m[2]} (18. Dez. 2026).` : `開始価格:XCB ${m[1]}、CTN ${m[2]}(2026年12月18日)。`)],
  [/^YES if XCB's change in % up to Sunday 27 December, 20:00 CET is bigger than CTN's \(median of the last hour for both\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn die prozentuale Veränderung von XCB bis Sonntag, 27. Dezember, 20:00 Uhr größer ist als die von CTN (bei beiden Median der letzten Stunde).' : '12月27日(日) 20:00 (CET)までのXCBの変化率(%)がCTNより大きければYES(どちらも直前1時間の中央値)。')],
  [/^If both fall, the smaller loss wins\.$/, (m, lang) => (lang === 'de' ? 'Fallen beide, gewinnt der kleinere Verlust.' : '両方下落した場合は下落幅の小さい方の勝ち。')],
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(19 Dec 2026\)\.$/, (m, lang) => (lang === 'de' ? `Startpreise: XCB ${m[1]}, CTN ${m[2]} (19. Dez. 2026).` : `開始価格：XCB ${m[1]}、CTN ${m[2]}（2026年12月19日）。`)],
  [/^YES if XCB's change in % up to 31 December 2027, 23:59 CET is bigger than CTN's \(median of the last hour for both\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn die prozentuale Veränderung von XCB bis zum 31. Dezember 2027, 23:59 Uhr größer ist als die von CTN (bei beiden Median der letzten Stunde).' : '2027年12月31日 23:59 (CET)までのXCBの変化率(%)がCTNより大きければYES（どちらも直前1時間の中央値）。')],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2027, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'Gezählt werden alle, die bis zum 31. Dezember 2027, 23:59 Uhr mindestens einen Tipp auf CalloutCore abgegeben haben.' : '2027年12月31日 23:59 (CET)までにCalloutCoreで1回以上予想した全プレイヤーを数えます。')],
  [/^YES if anyone can move assets between Ethereum and Core over an official Core bridge \(like the one teased for Swaptopia\) by 31 December 2027, 23:59 CET \(a closed test does not count\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn bis zum 31. Dezember 2027, 23:59 Uhr jeder über eine offizielle Core-Brücke (wie die für Swaptopia angeteaserte) Werte zwischen Ethereum und Core bewegen kann (ein geschlossener Test zählt nicht).' : '2027年12月31日 23:59 (CET)までに、Core公式ブリッジ（Swaptopiaで予告されたものなど）を使って誰でもEthereumとCoreの間で資産を移動できればYES（クローズドテストは対象外）。')],
  [/^YES if a centralized exchange other than Ping opens spot trading for XCB between 1 January and 31 December 2027, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn eine andere zentrale Börse als Ping zwischen dem 1. Januar und dem 31. Dezember 2027, 23:59 Uhr den Spothandel mit XCB eröffnet.' : '2027年1月1日から12月31日 23:59 (CET)までに、Ping以外の中央集権型取引所がXCBの現物取引を開始すればYES。')],
  [/^An announcement alone or a DEX pool does not count\.$/, (m, lang) => (lang === 'de' ? 'Eine bloße Ankündigung oder ein DEX-Pool zählt nicht.' : '発表だけ、またはDEXのプールは対象外です。')],
  [/^ARAX Holdings \(ARAT\) is the listed company behind Core\.$/, (m, lang) => (lang === 'de' ? 'ARAX Holdings (ARAT) ist das börsennotierte Unternehmen hinter Core.' : 'ARAX Holdings（ARAT）はCoreの背後にある上場企業です。')],
  [/^YES if its Form 10-K for the fiscal year ended 31 October 2025 shows a filing date of 31 December 2026 or earlier on SEC EDGAR\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn das Formular 10-K für das am 31. Oktober 2025 beendete Geschäftsjahr bei SEC EDGAR mit Einreichungsdatum 31. Dezember 2026 oder früher steht.' : '2025年10月31日に終了した会計年度のForm 10-Kが、SEC EDGARで2026年12月31日以前の提出日で掲載されていればYES。')],
  [/^Quarterly reports, late-filing notices and announcements do not count\.$/, (m, lang) => (lang === 'de' ? 'Quartalsberichte, Verspätungsmeldungen und Ankündigungen zählen nicht.' : '四半期報告書、提出遅延の通知、発表だけでは対象外です。')],
  [/^Resolved by hand by the CalloutCore team, based on SEC EDGAR\.$/, (m, lang) => (lang === 'de' ? 'Wird vom CalloutCore-Team von Hand aufgelöst, anhand von SEC EDGAR.' : 'SEC EDGARをもとに、CalloutCoreチームが手動で確定します。')],
  [/^Counts every video on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, published from Wednesday, 00:00 to Sunday, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'Es zählt jedes Video auf dem YouTube-Kanal CoDeTech mit Core Chronicle(s) oder Core Minute im Titel, das von Mittwoch, 00:00 Uhr bis Sonntag, 23:59 Uhr erscheint.' : 'CoDeTechのYouTubeチャンネルで、タイトルにCore Chronicle(s)またはCore Minuteを含み、水曜0:00から日曜23:59 (CET)までに公開されたすべての動画が対象です。')],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description of at least one of them\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn der Name Derek in mindestens einem davon gesagt wird, im Bild steht oder in Titel oder Beschreibung vorkommt.' : 'そのうち1本でもDerekの名前が話される、画面に映る、またはタイトルか説明文に書かれていればYES。')],
  [/^NO if none of them mentions Derek or no such video appears\.$/, (m, lang) => (lang === 'de' ? 'NEIN, wenn keines davon Derek erwähnt oder kein solches Video erscheint.' : 'どの動画にもDerekが出てこない場合、または該当する動画がない場合はNO。')],
  [/^Calls close on Tuesday, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'Tippen geht bis Dienstag, 23:59 Uhr.' : '予想の締切は火曜23:59 (CET)です。')],
  [/^YES if Ping opens trading for at least one token that was not tradable there on 18 December 2026, by 31 December 2026, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn Ping bis zum 31. Dezember 2026, 23:59 Uhr den Handel für mindestens einen Token eröffnet, der dort am 18. Dezember 2026 nicht handelbar war.' : '2026年12月31日 23:59 (CET)までに、2026年12月18日時点で取引できなかったトークンをPingが少なくとも1つ取引開始すればYES。')],
  [/^An announcement alone does not count\.$/, (m, lang) => (lang === 'de' ? 'Eine Ankündigung allein zählt nicht.' : '発表だけではカウントしません。')],
  [/^Counts for the next upload on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, short or long\.$/, (m, lang) => (lang === 'de' ? 'Es zählt das nächste Video auf dem YouTube-Kanal CoDeTech mit Core Chronicle(s) oder Core Minute im Titel, egal ob kurz oder lang.' : 'CoDeTechのYouTubeチャンネルで、タイトルにCore Chronicle(s)またはCore Minuteを含む次の動画が対象です(長さは問いません)。')],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn der Name Derek gesagt wird, im Bild steht oder in Titel oder Beschreibung vorkommt.' : 'Derekの名前が話される、画面に表示される、またはタイトルか説明文に書かれていればYES。')],
  [/^Resolved by hand by the CalloutCore team\.$/, (m, lang) => (lang === 'de' ? 'Wird vom CalloutCore-Team von Hand aufgelöst.' : 'CalloutCoreチームが手動で判定します。')],
  [/^Calls close the moment the video is published\.$/, (m, lang) => (lang === 'de' ? 'Tipps schließen, sobald das Video online ist.' : '動画が公開された時点で締め切ります。')],
  ...FUN_S,
  [/^(Quick daily call: |Up or down\? )?(XCB|CTN) price on Ping \(the exchange where (?:XCB and CTN trade|XCB trades)\), median of the last hour before (.+?)(, vs\. the price when this question opened)?\.$/, (m, lang) => {
    const d = date(m[3]); if (!d) return null;
    return lang === 'de'
      ? `${m[1] ? (m[1].startsWith('Quick') ? 'Schneller Tagestipp: ' : 'Hoch oder runter? ') : ''}${m[2]}-Kurs auf Ping (der Börse, an der XCB und CTN gehandelt werden), Median der letzten Stunde vor ${d.kind === 'settle' ? d.de : d.de}${m[4] ? ', verglichen mit dem Kurs beim Start dieser Frage' : ''}.`
      : `${m[1] ? (m[1].startsWith('Quick') ? 'デイリー予想：' : '上がる？下がる？ ') : ''}Ping(XCBとCTNが取引される取引所)の${m[2]}価格、${d.ja}前の直近1時間の中央値${m[4] ? '。この質問が始まった時点の価格と比較' : ''}。`;
  }],
  [/^(XCB|CTN) price on Ping \(median of the last hour\) at (.+)\.$/, (m, lang) => { const d = date(m[2]); if (!d) return null; return lang === 'de' ? `${m[1]}-Kurs auf Ping (Median der letzten Stunde) ${d.kind === 'settle' ? 'zum Auflösezeitpunkt' : 'am ' + d.de}.` : `${d.ja}時点のPingでの${m[1]}価格(直近1時間の中央値)。`; }],
  [/^Market cap = (XCB|CTN) price on Ping \(median of the last hour\) × circulating supply \(([\d,]+) (XCB|CTN)\)\.$/, (m, lang) => lang === 'de'
    ? `Marktkapitalisierung = ${m[1]}-Kurs auf Ping (Median der letzten Stunde) × Umlaufmenge (${num(m[2], lang)} ${m[3]}).` : `時価総額 = Pingでの${m[1]}価格(直近1時間の中央値) × 流通量(${m[2]} ${m[3]})。`],
  [/^Today: (.+)\.$/, (m, lang) => (lang === 'de' ? `Heute: ${m[1]}.` : `現在：${m[1]}。`)],
  [/^Now ([\d,]+)\.$/, (m, lang) => (lang === 'de' ? `Aktuell: ${num(m[1], lang)}.` : `現在：${m[1]}。`)],
  [/^Closest (?:guess|call) wins\.$/, (m, lang) => (lang === 'de' ? 'Der genaueste Tipp gewinnt.' : '最も近い予想が勝ち。')],
  [/^A new one opens every day\.$/, (m, lang) => (lang === 'de' ? 'Jeden Tag startet eine neue.' : '毎日新しい質問が始まります。')],
  [/^A new weekly question opens every week\.$/, (m, lang) => (lang === 'de' ? 'Jede Woche startet eine neue.' : '毎週新しい質問が始まります。')],
  [/^Addresses holding any dOckie, counted on chain( on the last day of the month, 20:00 CET)?\.$/, (m, lang) => lang === 'de'
    ? `Adressen, die dOckie halten, auf der Kette gezählt${m[1] ? ' am letzten Tag des Monats, 20:00 Uhr' : ''}.` : `dOckieを保有するアドレス数(オンチェーンで集計${m[1] ? '、月末日 20:00 CET' : ''})。`],
  [/^Addresses holding any dOckie, counted from the token's on-chain transfers \(burn address excluded\)\.$/, (m, lang) => lang === 'de'
    ? 'Adressen, die dOckie halten, gezählt aus den Überweisungen auf der Kette (ohne Burn-Adresse).' : 'dOckieを保有するアドレス数(オンチェーンの送金から集計、バーンアドレスを除く)。'],
  [/^YES if a new public marketing campaign for Core that reaches beyond the crypto community \(like the planned street campaigns\) has visibly started by 31 January 2027, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn bis zum 31. Januar 2027, 23:59 Uhr eine neue öffentliche Marketingkampagne für Core sichtbar gestartet ist, die über die Krypto-Community hinausgeht (wie die geplanten Straßenkampagnen).' : '2027年1月31日 23:59 (CET)までに、暗号資産コミュニティの外にも届くCoreの新しい公開マーケティングキャンペーン(予定されているストリートキャンペーンなど)が目に見えて始まっていればYES。')],
  [/^YES if CorePort is publicly released and usable by anyone by 31 December 2026, 23:59 CET \(a closed beta or a teaser does not count\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn CorePort bis zum 31. Dezember 2026, 23:59 Uhr öffentlich veröffentlicht und für alle nutzbar ist (eine geschlossene Beta oder ein Teaser zählt nicht).' : '2026年12月31日 23:59 (CET)までにCorePortが一般公開され、誰でも使えるようになればYES(クローズドベータやティーザーは対象外)。')],
  [/^YES if CorePort is publicly released and usable by anyone by 31 January 2027, 23:59 CET \(a closed beta does not count\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn CorePort bis zum 31. Januar 2027, 23:59 Uhr öffentlich veröffentlicht und für alle nutzbar ist (eine geschlossene Beta zählt nicht).' : '2027年1月31日 23:59 (CET)までにCorePortが一般公開され、誰でも使えるようになればYES(クローズドベータは対象外)。')],
  [/^YES if the first physical Wall Money cards have been sent out to customers by 28 February 2027, 23:59 CET \(virtual cards and test cards for the team do not count\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn die ersten physischen Wall-Money-Karten bis zum 28. Februar 2027, 23:59 Uhr an Kunden verschickt wurden (virtuelle Karten und Testkarten fürs Team zählen nicht).' : '2027年2月28日 23:59 (CET)までに最初のWall Money物理カードが顧客に発送されていればYES(バーチャルカードとチーム用テストカードは対象外)。')],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2026, 23:59 CET\.$/, (m, lang) => (lang === 'de' ? 'Gezählt werden alle, die bis zum 31. Dezember 2026, 23:59 Uhr mindestens einen Tipp auf CalloutCore abgegeben haben.' : '2026年12月31日 23:59 (CET)までにCalloutCoreで1回以上予想した全プレイヤーを数えます。')],
  [/^Now (\d+) callers; the bot expects about 2 new ones a day\.$/, (m, lang) => (lang === 'de' ? `Jetzt ${m[1]} Caller; der Bot rechnet mit etwa 2 neuen pro Tag.` : `現在${m[1]}人。ボットは1日約2人の増加を予想。`)],
  [/^Resolved by hand by the CalloutCore team, based on official Core channels\.$/, (m, lang) => (lang === 'de' ? 'Wird vom CalloutCore-Team von Hand aufgelöst, anhand der offiziellen Core-Kanäle.' : 'Coreの公式チャンネルをもとに、CalloutCoreチームが手動で確定します。')],
  [/^Counts the players with a call on this question when it closes\.$/, (m, lang) => (lang === 'de' ? 'Gezählt werden die Spieler mit einem Tipp auf diese Frage, wenn sie schließt.' : '締切時点でこの質問に予想しているプレイヤー数を数えます。')],
  [/^Yes, your call counts too\.$/, (m, lang) => (lang === 'de' ? 'Ja, dein Tipp zählt mit.' : 'もちろんあなたの予想も数に入ります。')],
  [/^XCB price on Ping, median of the last hour before (.+), rounded to 4 decimals\.$/, (m, lang) => { const d = date(m[1]); if (!d) return null; return lang === 'de' ? `XCB-Kurs auf Ping, Median der letzten Stunde vor ${d.de}, auf 4 Nachkommastellen gerundet.` : `Pingでの${d.ja}直前1時間のXCB価格の中央値(小数点以下4桁に丸める)。`; }],
  [/^YES if the last digit is a 7 \(like \$0\.0287\)\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn die letzte Ziffer eine 7 ist (z. B. $0.0287).' : '最後の桁が7ならYES(例：$0.0287)。')],
  [/^YES if block ([\d,]+) is mined before 1 January 2027, 00:00 CET \(Berlin\), read straight from the chain\.$/, (m, lang) => (lang === 'de' ? `JA, wenn Block ${m[1].replace(/,/g, '.')} vor dem 1. Januar 2027, 00:00 Uhr (Berlin) gemint wird, direkt von der Chain gelesen.` : `2027年1月1日 0:00 (ベルリン時間)より前にブロック${m[1]}が生成されればYES。チェーンから直接読み取ります。`)],
  [/^One block takes about 7\.3 seconds, so it is close\.$/, (m, lang) => (lang === 'de' ? 'Ein Block dauert etwa 7,3 Sekunden, es wird also knapp.' : '1ブロックは約7.3秒なので、ぎりぎりです。')],
  [/^The first block mined at or after 1 January 2027, 00:00 CET \(Berlin\)\.$/, (m, lang) => (lang === 'de' ? 'Der erste Block, der am 1. Januar 2027 ab 00:00 Uhr (Berlin) gemint wird.' : '2027年1月1日 0:00 (ベルリン時間)以降に最初に生成されるブロック。')],
  [/^YES if its number is even\.$/, (m, lang) => (lang === 'de' ? 'JA, wenn seine Nummer gerade ist.' : 'その番号が偶数ならYES。')],
  [/^Pure luck, so 50 % is the honest call\.$/, (m, lang) => (lang === 'de' ? 'Reines Glück, 50 % ist also der ehrliche Tipp.' : '完全な運なので、50%が正直な予想です。')],
  [/^New QPON minted on the Load Qpon contract \((\S+)\) until then \(total then minus ([\d,]+) now\)\.$/, (m, lang) => (lang === 'de' ? `Neu gemintete QPON auf dem Load-Qpon-Contract (${m[1]}) bis dahin (Gesamtzahl dann minus ${num(m[2], lang)} heute).` : `それまでにLoad Qponコントラクト(${m[1]})で新たにミントされるQPON(その時点の合計から現在の${m[2]}を引いた数)。`)],
  [/^New QPON minted on the Load Qpon contract \((\S+)\) until the last day of the month, 20:00 CET \(total then minus ([\d,]+) now\)\.$/, (m, lang) => (lang === 'de' ? `Neu gemintete QPON auf dem Load-Qpon-Contract (${m[1]}) bis zum letzten Tag des Monats, 20:00 Uhr (Gesamtzahl dann minus ${num(m[2], lang)} heute).` : `月末日 20:00 (CET)までにLoad Qponコントラクト(${m[1]})で新たにミントされるQPON(その時点の合計から現在の${m[2]}を引いた数)。`)],
  [/^Burned dOckie between (.+?) and the last day of the month, 20:00 CET \(total then minus ([\d,]+) now\)\.$/, (m, lang) => { const d = date(m[1]); if (!d) return null; return lang === 'de' ? `Verbrannte dOckie zwischen ${d.de} und dem letzten Tag des Monats, 20:00 Uhr (Gesamtwert dann minus ${num(m[2], lang)} heute).` : `${d.ja}から月末日 20:00 (CET)までにバーンされたdOckie(その時点の合計から現在の${m[2]}を引いた量)。`; }],
  [/^Counts visible posts at (.+)\.$/, (m, lang) => { const d = date(m[1]); if (!d) return null; return lang === 'de' ? `Zählt die sichtbaren Posts am ${d.de}.` : `${d.ja}時点の表示中の投稿数。`; }],
  [/^Visible posts on the dOckie Wall at the resolution time\.$/, (m, lang) => (lang === 'de' ? 'Sichtbare Posts auf der dOckie-Wand zum Auflösezeitpunkt.' : '確定時刻のdOckieウォールの表示中の投稿数。')],
  [/^Resolves YES if Ping \(the exchange where XCB and CTN trade\) appears in the CoinMarketCap exchange list by (.+)\.$/, (m, lang) => { const d = date(m[1]); if (!d) return null; return lang === 'de' ? `JA, wenn Ping (die Börse, an der XCB und CTN gehandelt werden) bis zum ${d.de} in der Börsenliste von CoinMarketCap steht.` : `${d.ja}までにPing(XCBとCTNが取引される取引所)がCoinMarketCapの取引所リストに載ればYES。`; }],
  [/^Resolves YES if dOckie appears in the bchainhub well-known token list by (.+)\.$/, (m, lang) => { const d = date(m[1]); if (!d) return null; return lang === 'de' ? `JA, wenn dOckie bis zum ${d.de} in der bchainhub-Token-Liste (well-known) steht.` : `${d.ja}までにdOckieがbchainhubのwell-knownトークンリストに載ればYES。`; }],
  [/^Resolves YES if the wall has at least ([\d,]+) posts by then \(now ([\d,]+)\)\.$/, (m, lang) => lang === 'de'
    ? `JA, wenn die Wand bis dahin mindestens ${num(m[1], lang)} Posts hat (aktuell ${num(m[2], lang)}).` : `その時点でウォールの投稿が${m[1]}件以上ならYES(現在${m[2]}件)。`],
  [/^A post burns 1,000 dOckie\.$/, (m, lang) => (lang === 'de' ? 'Ein Post verbrennt 1.000 dOckie.' : '1回の投稿で1,000 dOckieがバーンされます。')],
  [/^Total dOckie sent to the burn address(, as shown on the wall)?(?:,? at (.+?))?\.$/, (m, lang) => { const d = m[2] ? date(m[2]) : null; if (m[2] && !d) return null; return lang === 'de' ? `Gesamtmenge dOckie, die an die Burn-Adresse ging${m[1] ? ' (wie auf der Wand angezeigt)' : ''}${d ? ', am ' + d.de : ''}.` : `${d ? d.ja + '時点で' : ''}バーンアドレスに送られたdOckieの合計${m[1] ? '(ウォールの表示どおり)' : ''}。`; }],
  [/^Checked against coreblockchain\.net\/\.well-known\/tokens\.$/, (m, lang) => (lang === 'de' ? 'Geprüft mit coreblockchain.net/.well-known/tokens.' : 'coreblockchain.net/.well-known/tokensで確認。')],
];
function details(text, lang) {
  const parts = String(text || '').split(/(?<=\.)\s+(?=[A-Z])/);
  const out = [];
  for (const p of parts) {
    let done = null;
    for (const [re, f] of S) { const m = p.match(re); if (m) { done = f(m, lang); break; } }
    if (done === null) return text; // one unknown sentence: keep the whole text English rather than mixing
    out.push(done);
  }
  return out.join(lang === 'ja' ? '' : ' ');
}
void C3;

const W = [
  ...FUN_S,
  [/^So far XCB ([+-][\d.]+) %, CTN ([+-][\d.]+) %\.$/, (m, lang) => (lang === 'de' ? `Bisher XCB ${m[1].replace('.', ',')} %, CTN ${m[2].replace('.', ',')} %.` : `ここまでXCB ${m[1]}%、CTN ${m[2]}%。`)],
  [/^Now (.+?), (has to hold that level|needs ([+-]?[\d.]+) %) in (\d+) (h|days); typical daily move ±([\d.]+) %\.$/, (m, lang) => lang === 'de'
    ? `Aktuell ${m[1]}, ${m[3] === undefined ? 'muss das Niveau halten' : 'braucht ' + m[3].replace('.', ',') + ' %'} in ${m[4]} ${m[5] === 'h' ? 'Std.' : 'Tagen'}; typische Tagesbewegung ±${m[6].replace('.', ',')} %.`
    : `現在${m[1]}。${m[4]}${m[5] === 'h' ? '時間' : '日'}で${m[3] === undefined ? 'この水準を維持する必要あり' : m[3] + '%の変動が必要'}。1日の典型的な変動は±${m[6]}%。`],
  [/^Random walk: best guess is today's (.+?); 2 in 3 chance between (.+?) and (.+?)\.$/, (m, lang) => lang === 'de'
    ? `Zufallspfad: bester Tipp ist der heutige Wert ${m[1]}; mit 2 zu 3 Chance zwischen ${m[2]} und ${m[3]}.` : `ランダムウォーク：最善の予想は今日の${m[1]}。3回に2回は${m[2]}〜${m[3]}の範囲。`],
  [/^Now (.+?), trend \+([\d.]+)\/day → about (.+?) by then, target (.+?)\.$/, (m, lang) => lang === 'de'
    ? `Aktuell ${m[1]}, Trend +${m[2].replace('.', ',')}/Tag → etwa ${m[3]} bis dahin, Ziel ${m[4]}.` : `現在${m[1]}、傾向 +${m[2]}/日 → その時点で約${m[3]}、目標${m[4]}。`],
  [/^Now (.+?), trend \+([\d.]+)\/day over 14 days\.$/, (m, lang) => lang === 'de'
    ? `Aktuell ${m[1]}, Trend +${m[2].replace('.', ',')}/Tag über 14 Tage.` : `現在${m[1]}、過去14日間の傾向 +${m[2]}/日。`],
  [/^A guess for launch week: a handful of early callers\.$/, (m, lang) => (lang === 'de' ? 'Schätzung für die Startwoche: eine Handvoll früher Spieler.' : 'ローンチ週の推測：初期プレイヤーは数人。')],
  [/^One digit out of ten: 10 %\.$/, (m, lang) => (lang === 'de' ? 'Eine Ziffer von zehn: 10 %.' : '10個の数字のうち1つ：10%。')],
  [/^Pure coin flip\.$/, (m, lang) => (lang === 'de' ? 'Reiner Münzwurf.' : '純粋なコイントス。')],
  [/^Now block ([\d,]+), ([\d.]+) s per block → about ([\d,]+) at New Year\.$/, (m, lang) => (lang === 'de' ? `Jetzt Block ${m[1].replace(/,/g, '.')}, ${m[2].replace('.', ',')} s pro Block → etwa ${m[3].replace(/,/g, '.')} zu Silvester.` : `現在ブロック${m[1]}、1ブロック${m[2]}秒 → 年明けには約${m[3]}。`)],
  [/^It is already on CoinMarketCap\.$/, (m, lang) => (lang === 'de' ? 'Sie steht schon auf CoinMarketCap.' : 'すでにCoinMarketCapに載っています。')],
  [/^Not on CoinMarketCap yet, and the deadline is close\.$/, (m, lang) => (lang === 'de' ? 'Noch nicht auf CoinMarketCap, und die Frist ist knapp.' : 'まだCoinMarketCapになく、期限も近いです。')],
  [/^It is already in the registry\.$/, (m, lang) => (lang === 'de' ? 'Er steht schon in der Liste.' : 'すでにリストに載っています。')],
  [/^Not listed yet; registry additions are rare, so the bot starts low\.$/, (m, lang) => (lang === 'de' ? 'Noch nicht gelistet; neue Einträge sind selten, deshalb startet der Bot niedrig.' : 'まだ未掲載。追加はまれなのでBotは低めからスタート。')],
  [/^Average of the channel's recent (shorts|videos)\.$/, (m, lang) => (lang === 'de' ? `Durchschnitt der letzten ${m[1] === 'shorts' ? 'Shorts' : 'Videos'} des Kanals.` : `チャンネルの最近の${m[1] === 'shorts' ? 'ショート' : '動画'}の平均。`)],
  [/^No history for this channel yet\.$/, (m, lang) => (lang === 'de' ? 'Für diesen Kanal gibt es noch keine Daten.' : 'このチャンネルの履歴はまだありません。')],
];
function why(text, lang) {
  for (const [re, f] of W) { const m = String(text || '').match(re); if (m) return f(m, lang); }
  return text;
}

// Error messages the CalloutCore API returns (exact text; unknown ones stay English).
const E = {
  'Please log in with CorePass.': ['Bitte melde dich mit CorePass an.', 'CorePassでログインしてください。'],
  'Caller not found': ['Spieler nicht gefunden.', 'プレイヤーが見つかりません。'],
  'Forbidden': ['Nicht erlaubt.', '許可されていません。'],
  'CalloutCore is for verified CorePass accounts. Complete the identity verification (ID card, passport, residence permit or driver license) in your CorePass app, then try again.': ['CalloutCore ist für verifizierte CorePass-Konten. Schließ die Identitätsprüfung (Personalausweis, Reisepass, Aufenthaltstitel oder Führerschein) in deiner CorePass-App ab und versuch es dann nochmal.', 'CalloutCoreは認証済みのCorePassアカウント専用です。CorePassアプリで本人確認(身分証、パスポート、在留カード、運転免許証)を完了してから、もう一度お試しください。'],
  'Choose between 1 % and 99 %.': ['Wähle zwischen 1 % und 99 %.', '1%から99%の間で選んでください。'],
  'Enough reasons for today.': ['Für heute genug Begründungen.', '今日の理由はもう十分です。'],
  'Enter a Core token address (cb…).': ['Gib eine Core-Token-Adresse ein (cb…).', 'Coreトークンのアドレスを入力してください(cb…)。'],
  'Enter a positive number.': ['Gib eine positive Zahl ein.', '正の数を入力してください。'],
  'Invalid number': ['Ungültige Zahl.', '無効な数値です。'],
  'Invalid value': ['Ungültiger Wert.', '無効な値です。'],
  'Make your call first.': ['Gib zuerst deinen Tipp ab.', '先に予想してください。'],
  'Name: 3–20 characters, letters, numbers, _ . -': ['Name: 3–20 Zeichen, Buchstaben, Zahlen, _ . -', '名前:3〜20文字、英数字と _ . -'],
  'One moment, please.': ['Einen Moment, bitte.', '少々お待ちください。'],
  'Pick a date between 3 and 180 days from now.': ['Wähle ein Datum zwischen 3 und 180 Tagen ab heute.', '今日から3〜180日後の日付を選んでください。'],
  'That name is reserved.': ['Dieser Name ist reserviert.', 'その名前は予約されています。'],
  'That name is taken.': ['Dieser Name ist schon vergeben.', 'その名前はすでに使われています。'],
  'Picture too large (max 48 KB).': ['Bild zu groß (max. 48 KB).', '画像が大きすぎます(最大48KB)。'],
  'Please use a JPG, PNG or WebP picture.': ['Bitte nimm ein JPG-, PNG- oder WebP-Bild.', 'JPG、PNG、WebPの画像を使ってください。'],
  'Please wait a moment before uploading again.': ['Bitte warte kurz, bevor du erneut hochlädst.', '少し待ってからもう一度アップロードしてください。'],
  'The picture check is busy. Please try again in a minute.': ['Die Bildprüfung ist gerade beschäftigt. Bitte versuch es in einer Minute noch mal.', '画像チェックが混み合っています。1分後にもう一度お試しください。'],
  "This picture can't be used. Please choose another one.": ['Dieses Bild kann nicht verwendet werden. Bitte nimm ein anderes.', 'この画像は使用できません。別の画像を選んでください。'],
  'That question already exists.': ['Diese Frage gibt es schon.', 'その質問はすでにあります。'],
  'This question is closed.': ['Diese Frage ist geschlossen.', 'この質問は締め切られました。'],
  'This token is already listed.': ['Dieser Token ist schon gelistet.', 'このトークンはすでに掲載されています。'],
  'Too many open questions right now. Try again later.': ['Gerade sind zu viele Fragen offen. Versuch es später nochmal.', '現在受付中の質問が多すぎます。後でもう一度お試しください。'],
  'Unknown avatar': ['Unbekannter Avatar.', '不明なアバターです。'],
  'Unknown color': ['Unbekannte Farbe.', '不明なカラーです。'],
  'Unknown question': ['Unbekannte Frage.', '不明な質問です。'],
  'Unknown reason': ['Unbekannte Begründung.', '不明な理由です。'],
  'Unknown template': ['Unbekannte Vorlage.', '不明なテンプレートです。'],
  'Channel not found': ['Kanal nicht gefunden.', 'チャンネルが見つかりません。'],
  'Verification service unavailable, try again in a minute.': ['Die Prüfung ist gerade nicht erreichbar, versuch es in einer Minute nochmal.', '認証サービスが利用できません。1分後にもう一度お試しください。'],
  'You can add 2 questions per day.': ['Du kannst 2 Fragen pro Tag hinzufügen.', '質問は1日2つまで追加できます。'],
  'You can change your name once a week.': ['Du kannst deinen Namen einmal pro Woche ändern.', '名前の変更は週に1回までです。'],
  'No addresses or hashes.': ['Keine Adressen oder Hashes.', 'アドレスやハッシュは使えません。'],
  'No e-mail addresses.': ['Keine E-Mail-Adressen.', 'メールアドレスは使えません。'],
  'No links, please.': ['Bitte keine Links.', 'リンクは使えません。'],
  'No phone numbers.': ['Keine Telefonnummern.', '電話番号は使えません。'],
  "Please don't shout.": ['Bitte nicht schreien.', '大文字ばかりはやめてください。'],
  "That reason can't be posted.": ['Diese Begründung kann nicht gepostet werden.', 'この理由は投稿できません。'],
  'Too many repeated characters.': ['Zu viele wiederholte Zeichen.', '同じ文字の繰り返しが多すぎます。'],
  'Too short.': ['Zu kurz.', '短すぎます。'],
};
function error(text, lang) {
  const e = E[text]; if (e) return e[lang === 'de' ? 0 : 1];
  const m = String(text).match(/^Max (\d+) characters\.$/); if (m) return lang === 'de' ? `Höchstens ${m[1]} Zeichen.` : `${m[1]}文字までです。`;
  return text;
}

/** kind: 'q' (question) | 'd' (detail) | 'w' (bot reason) | 'e' (error) */
export function tr(text, lang, kind) {
  if (text && lang === 'zh') { try { return zh(String(text), kind, date); } catch { return text; } }
  if (text && lang === 'nl') { try { return nl(String(text), kind, date); } catch { return text; } }
  if (!text || (lang !== 'de' && lang !== 'ja')) return text;
  try { return kind === 'q' ? question(text, lang) : kind === 'd' ? details(text, lang) : kind === 'e' ? error(text, lang) : why(text, lang); } catch { return text; }
}
