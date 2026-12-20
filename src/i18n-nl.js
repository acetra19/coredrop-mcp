// Dutch for the generated CalloutCore texts. Same rules format as i18n-zh.js; unknown texts stay English.
// d(i) = date object of group i ({ kind, nl }); at/by/before add the Dutch preposition.
const PFX = { Daily: 'Dagelijks', Weekly: 'Wekelijks', Monthly: 'Maandelijks', 'End of week': 'Einde van de week', 'End of month': 'Einde van de maand', 'End of year': 'Einde van het jaar' };
const at = (d) => (d.kind === 'eom' ? d.nl : d.kind === 'ny' ? 'met Nieuwjaar' : 'op ' + d.nl);
const by = (d) => (d.kind === 'eom' ? 'tot ' + d.nl : d.kind === 'ny' ? 'vóór Nieuwjaar' : 'uiterlijk ' + (d.kind === 'settle' || d.kind === 'other' ? 'op ' : '') + d.nl);
const before = (d) => 'vóór ' + d.nl;
const prep = (p, d) => (/^by$/i.test(p) ? by(d) : at(d));
const n = (s) => String(s).replace(/,/g, '.');
const c = (s) => String(s).replace('.', ',');
const T = (m) => (m ? ' (koers van vandaag)' : '');

const Q = [
  [/^Will Derek be mentioned in the next Core Chronicles\?$/, () => 'Wordt Derek genoemd in de volgende Core Chronicles?'],
  [/^Dog race: will XCB do better than CTN until (.+)\?$/, (m, d) => `Hondenrace: doet XCB het tot ${d(1).nl} beter dan CTN?`, [1]],
  [/^Herd check: how many players will call this question before (.+)\?$/, (m, d) => `Kuddecheck: hoeveel spelers voorspellen deze vraag ${before(d(1))}?`, [1]],
  [/^Sleepy chart: will XCB move less than ([\d.]+) % until (.+)\?$/, (m, d) => `Slaperige grafiek: beweegt XCB tot ${d(2).nl} minder dan ${c(m[1])}%?`, [2]],
  [/^Fresh paws: how many new callers will join CalloutCore until (.+)\?$/, (m, d) => `Verse pootjes: hoeveel nieuwe spelers komen er tot ${d(1).nl} bij CalloutCore?`, [1]],
  [/^Christmas special: what will be the best time in dOckie Hook on (.+)\?$/, (m, d) => `Kerstspecial: wat wordt de beste tijd in dOckie Hook op ${d(1).nl}?`, [1]],
  [/^will 1 (XCB|CTN) be above (\$[\d.,]+)( \(today's price\))? (on|at|by) (.+)\?$/i, (m, d) => `Staat 1 ${m[1]} ${prep(m[4], d(5))} boven ${m[2]}${T(m[3])}?`, [5]],
  [/^will 1 (XCB|CTN) cost at least (\$[\d.,]+)( \(today's price\))? (on|at|by) (.+)\?$/i, (m, d) => `Kost 1 ${m[1]} ${prep(m[4], d(5))} minstens ${m[2]}${T(m[3])}?`, [5]],
  [/^what will (XCB|CTN)'s market cap be (?:on|at) (.+)\?$/i, (m, d) => `Wat is de marktkapitalisatie van ${m[1]} ${at(d(2))}?`, [2]],
  [/^what will 1 (XCB|CTN) cost in USD on (.+)\?$/i, (m, d) => `Wat kost 1 ${m[1]} ${at(d(2))} in USD?`, [2]],
  [/^will (XCB|CTN)'s market cap be at least (\$[\d.,]+M?) on (.+)\?$/i, (m, d) => `Is de marktkapitalisatie van ${m[1]} ${at(d(3))} minstens ${m[2]}?`, [3]],
  [/^how many dOckie holders will there be (?:on|at) (.+)\?$/i, (m, d) => `Hoeveel dOckie-houders zijn er ${at(d(1))}?`, [1]],
  [/^Will Core's big marketing campaign start before 31 January 2027\?$/i, () => 'Start de grote marketingcampagne van Core vóór 31 januari 2027?'],
  [/^Will CorePort go live for everyone before the end of 2026\?$/i, () => 'Gaat CorePort nog vóór eind 2026 live voor iedereen?'],
  [/^Will CorePort go live for everyone before 31 January 2027\?$/i, () => 'Gaat CorePort vóór 31 januari 2027 live voor iedereen?'],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until Sunday 27 December, 20:00\?$/i, () => 'XCB tegen CTN: stijgt XCB tot zondag 27 december, 20:00 procentueel meer dan CTN?'],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until 31 December 2027\?$/i, () => 'XCB tegen CTN: stijgt XCB tot 31 december 2027 procentueel meer dan CTN?'],
  [/^How many callers will CalloutCore have by 31 December 2027\?$/i, () => 'Hoeveel spelers heeft CalloutCore op 31 december 2027?'],
  [/^Will the Ethereum ↔ XCB bridge be open to everyone before the end of 2027\?$/i, () => 'Is de Ethereum ↔ XCB-brug vóór eind 2027 open voor iedereen?'],
  [/^Will another exchange besides Ping start trading XCB in 2027\?$/i, () => 'Start in 2027 naast Ping nog een andere beurs met de handel in XCB?'],
  [/^Will ARAX file its 2025 annual report \(10-K\) with the SEC before the end of 2026\?$/i, () => 'Dient ARAX zijn jaarverslag over 2025 (10-K) nog vóór eind 2026 in bij de SEC?'],
  [/^will a Core Minute or Core Chronicle mention Derek between Wednesday and (.+)\?$/i, (m, d) => `Wordt Derek tussen woensdag en ${d(1).nl} genoemd in een Core Minute of Core Chronicle?`, [1]],
  [/^Will Ping Exchange list a new token before 31 December 2026\?$/i, () => 'Noteert Ping Exchange vóór 31 december 2026 een nieuwe token?'],
  [/^Will physical Wall Money cards be shipped by 28 February 2027\?$/i, () => 'Worden de fysieke Wall Money-kaarten uiterlijk 28 februari 2027 verstuurd?'],
  [/^How many callers will CalloutCore have by 31 December 2026\?$/i, () => 'Hoeveel spelers heeft CalloutCore op 31 december 2026?'],
  [/^How many players will call this very question before (.+)\?$/i, (m, d) => `Hoeveel spelers voorspellen precies deze vraag ${before(d(1))}?`, [1]],
  [/^Lucky 7: will the XCB price on (.+) end in a 7\?$/i, (m, d) => `Geluksgetal 7: eindigt de XCB-koers ${at(d(1))} op een 7?`, [1]],
  [/^Block race: will Core reach block ([\d,]+) before New Year\?$/i, (m) => `Blokrace: bereikt Core vóór Nieuwjaar blok ${n(m[1])}?`],
  [/^New Year coin flip: will the first Core block of 2027 have an even number\?$/i, () => 'Nieuwjaars-kop-of-munt: heeft het eerste Core-blok van 2027 een even nummer?'],
  [/^how many QPON coupons will be issued (?:from now until|by) (.+)\?$/i, (m, d) => `Hoeveel QPON-coupons worden er ${by(d(1))} uitgegeven?`, [1]],
  [/^how much dOckie will be burned on the dOckie Wall (?:from now until|by) (.+)\?$/i, (m, d) => `Hoeveel dOckie wordt er ${by(d(1))} verbrand op de dOckie-muur?`, [1]],
  [/^will dOckie have at least ([\d,]+) holders (at|by) (.+)\?$/i, (m, d) => `Heeft dOckie ${prep(m[2], d(3))} minstens ${n(m[1])} houders?`, [3]],
  [/^will the dOckie Wall reach ([\d,]+) dOckie burned by (.+)\?$/i, (m, d) => `Bereikt de dOckie-muur ${by(d(2))} ${n(m[1])} verbrande dOckie?`, [2]],
  [/^will at least ([\d,]+) dOckie be burned on the dOckie Wall by (.+)\?$/i, (m, d) => `Wordt er ${by(d(2))} minstens ${n(m[1])} dOckie verbrand op de dOckie-muur?`, [2]],
  [/^will someone post on the dOckie Wall before (.+)\?$/i, (m, d) => `Plaatst iemand ${before(d(1))} iets op de dOckie-muur?`, [1]],
  [/^will the dOckie Wall have at least ([\d,]+) posts by (.+)\?$/i, (m, d) => `Heeft de dOckie-muur ${by(d(2))} minstens ${n(m[1])} berichten?`, [2]],
  [/^will Ping Exchange be listed on CoinMarketCap by (.+)\?$/i, (m, d) => `Staat Ping Exchange ${by(d(1))} op CoinMarketCap?`, [1]],
  [/^will dOckie be listed in the official Core token registry by (.+)\?$/i, (m, d) => `Wordt dOckie ${by(d(1))} opgenomen in de officiële Core-tokenlijst?`, [1]],
  [/^will the token (.+) be in the official Core token registry by (.+)\?$/i, (m, d) => `Staat de token ${m[1]} ${by(d(2))} in de officiële Core-tokenlijst?`, [2]],
  [/^how many views will the next (Short|video) on (.+) get in its first 24 hours\?$/i, (m) => `Hoeveel weergaven krijgt de volgende ${/short/i.test(m[1]) ? 'Short' : 'video'} op ${m[2]} in de eerste 24 uur?`],
];

// Sentences used in both details and bot reasons
const FUN = [
  [/^Price change in percent from the opening of this question to the settle time, both on Ping \(median of the last hour\)\.$/, () => 'Koersverandering in procenten vanaf de start van deze vraag tot de uitslag, beide op Ping (mediaan van het laatste uur).'],
  [/^A tie counts as NO\.$/, () => 'Gelijk telt als NEE.'],
  [/^Counts the players with a call on this question when it closes, yours included\.$/, () => 'Telt de spelers die deze vraag hebben voorspeld op het moment dat hij sluit, jij inbegrepen.'],
  [/^Up or down does not matter, only the distance from the price when this question opened\.$/, () => 'Omhoog of omlaag maakt niet uit, alleen de afstand tot de koers bij de start van deze vraag.'],
  [/^XCB price on Ping \(median of the last hour\)\.$/, () => 'XCB-koers op Ping (mediaan van het laatste uur).'],
  [/^Counts players who make their very first call between the opening of this question and the settle time\.$/, () => 'Telt spelers die tussen de start van deze vraag en de uitslag hun allereerste voorspelling doen.'],
  [/^Recent best times: ([\d., ]+) s\.$/, (m) => `Recente beste tijden: ${m[1].split(', ').map(c).join(' / ')} s.`],
  [/^In seconds, best finish on the course of Christmas Day \(midnight to midnight UTC\)\.$/, () => 'In seconden, snelste finish op het parcours van 25 december (middernacht tot middernacht UTC).'],
  [/^Nobody finishes = cancelled\.$/, () => 'Haalt niemand de finish, dan vervalt de vraag.'],
  [/^Both coins move about the same on a normal day\.$/, () => 'Op een normale dag bewegen beide coins ongeveer even veel.'],
  [/^The line sits close to a typical daily move of XCB\.$/, () => 'De grens ligt dicht bij een normale dagbeweging van XCB.'],
  [/^The average of recent questions\.$/, () => 'Het gemiddelde van recente vragen.'],
  [/^The average of the last days\.$/, () => 'Het gemiddelde van de laatste dagen.'],
  [/^The average of the recent best times\.$/, () => 'Het gemiddelde van de recente beste tijden.'],
];

const S = [
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(18 Dec 2026\)\.$/, (m) => `Startkoersen: XCB ${m[1]}, CTN ${m[2]} (18 dec. 2026).`],
  [/^YES if XCB's change in % up to Sunday 27 December, 20:00 CET is bigger than CTN's \(median of the last hour for both\)\.$/, () => 'JA als de procentuele verandering van XCB tot zondag 27 december, 20:00 uur groter is dan die van CTN (voor beide de mediaan van het laatste uur).'],
  [/^If both fall, the smaller loss wins\.$/, () => 'Dalen ze allebei, dan wint het kleinste verlies.'],
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(19 Dec 2026\)\.$/, (m) => `Startkoersen: XCB ${m[1]}, CTN ${m[2]} (19 dec. 2026).`],
  [/^YES if XCB's change in % up to 31 December 2027, 23:59 CET is bigger than CTN's \(median of the last hour for both\)\.$/, () => 'JA als de procentuele verandering van XCB tot 31 december 2027, 23:59 uur groter is dan die van CTN (voor beide de mediaan van het laatste uur).'],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2027, 23:59 CET\.$/, () => 'Telt alle spelers die uiterlijk 31 december 2027, 23:59 uur minstens één voorspelling op CalloutCore hebben gedaan.'],
  [/^YES if anyone can move assets between Ethereum and Core over an official Core bridge \(like the one teased for Swaptopia\) by 31 December 2027, 23:59 CET \(a closed test does not count\)\.$/, () => 'JA als iedereen uiterlijk 31 december 2027, 23:59 uur via een officiële Core-brug (zoals die voor Swaptopia is aangekondigd) tegoeden tussen Ethereum en Core kan verplaatsen (een gesloten test telt niet).'],
  [/^YES if a centralized exchange other than Ping opens spot trading for XCB between 1 January and 31 December 2027, 23:59 CET\.$/, () => 'JA als een andere gecentraliseerde beurs dan Ping tussen 1 januari en 31 december 2027, 23:59 uur de spothandel in XCB opent.'],
  [/^An announcement alone or a DEX pool does not count\.$/, () => 'Alleen een aankondiging of een DEX-pool telt niet.'],
  [/^ARAX Holdings \(ARAT\) is the listed company behind Core\.$/, () => 'ARAX Holdings (ARAT) is het beursgenoteerde bedrijf achter Core.'],
  [/^YES if its Form 10-K for the fiscal year ended 31 October 2025 shows a filing date of 31 December 2026 or earlier on SEC EDGAR\.$/, () => 'JA als het formulier 10-K over het boekjaar dat eindigde op 31 oktober 2025 op SEC EDGAR staat met indieningsdatum 31 december 2026 of eerder.'],
  [/^Quarterly reports, late-filing notices and announcements do not count\.$/, () => 'Kwartaalverslagen, meldingen van vertraging en aankondigingen tellen niet.'],
  [/^Resolved by hand by the CalloutCore team, based on SEC EDGAR\.$/, () => 'Wordt door het CalloutCore-team met de hand beslist, op basis van SEC EDGAR.'],
  [/^Counts every video on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, published from Wednesday, 00:00 to Sunday, 23:59 CET\.$/, () => 'Telt elke video op het YouTube-kanaal CoDeTech met Core Chronicle(s) of Core Minute in de titel die van woensdag 00:00 tot en met zondag 23:59 uur verschijnt.'],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description of at least one of them\.$/, () => 'JA als de naam Derek in minstens één daarvan wordt uitgesproken, in beeld komt of in de titel of beschrijving staat.'],
  [/^NO if none of them mentions Derek or no such video appears\.$/, () => 'NEE als geen enkele video Derek noemt of er geen zo’n video verschijnt.'],
  [/^Calls close on Tuesday, 23:59 CET\.$/, () => 'Voorspellen kan tot dinsdag 23:59 uur.'],
  [/^YES if Ping opens trading for at least one token that was not tradable there on 18 December 2026, by 31 December 2026, 23:59 CET\.$/, () => 'JA als Ping uiterlijk 31 december 2026, 23:59 uur de handel opent voor minstens één token die daar op 18 december 2026 nog niet verhandelbaar was.'],
  [/^An announcement alone does not count\.$/, () => 'Alleen een aankondiging telt niet.'],
  [/^Counts for the next upload on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, short or long\.$/, () => 'Het gaat om de volgende video op het YouTube-kanaal CoDeTech met Core Chronicle(s) of Core Minute in de titel, kort of lang.'],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description\.$/, () => 'JA als de naam Derek wordt uitgesproken, in beeld komt of in de titel of beschrijving staat.'],
  [/^Resolved by hand by the CalloutCore team\.$/, () => 'Wordt door het CalloutCore-team met de hand beslist.'],
  [/^Calls close the moment the video is published\.$/, () => 'Voorspellen kan tot het moment dat de video online komt.'],
  [/^(Quick daily call: |Up or down\? )?(XCB|CTN) price on Ping \(the exchange where (?:XCB and CTN trade|XCB trades)\), median of the last hour before (.+?)(, vs\. the price when this question opened)?\.$/,
    (m, d) => `${m[1] ? (m[1].startsWith('Quick') ? 'Snelle dagvraag: ' : 'Omhoog of omlaag? ') : ''}${m[2]}-koers op Ping (de beurs waar XCB en CTN worden verhandeld), mediaan van het laatste uur ${before(d(3))}${m[4] ? ', vergeleken met de koers bij de start van deze vraag' : ''}.`, [3]],
  [/^(XCB|CTN) price on Ping \(median of the last hour\) at (.+)\.$/, (m, d) => `${m[1]}-koers op Ping (mediaan van het laatste uur) ${at(d(2))}.`, [2]],
  [/^Market cap = (XCB|CTN) price on Ping \(median of the last hour\) × circulating supply \(([\d,]+) (XCB|CTN)\)\.$/, (m) => `Marktkapitalisatie = ${m[1]}-koers op Ping (mediaan van het laatste uur) × aantal in omloop (${n(m[2])} ${m[3]}).`],
  [/^Today: (.+)\.$/, (m) => `Vandaag: ${m[1]}.`],
  [/^Now ([\d,]+)\.$/, (m) => `Nu ${n(m[1])}.`],
  [/^Closest (?:guess|call) wins\.$/, () => 'Wie er het dichtst bij zit, wint.'],
  [/^A new one opens every day\.$/, () => 'Elke dag start er een nieuwe.'],
  [/^A new weekly question opens every week\.$/, () => 'Elke week start er een nieuwe.'],
  [/^Addresses holding any dOckie, counted on chain( on the last day of the month, 20:00 CET)?\.$/, (m) => `Adressen die dOckie bezitten, geteld op de chain${m[1] ? ' op de laatste dag van de maand, 20:00 uur' : ''}.`],
  [/^Addresses holding any dOckie, counted from the token's on-chain transfers \(burn address excluded\)\.$/, () => 'Adressen die dOckie bezitten, geteld uit de overboekingen op de chain (zonder het burn-adres).'],
  [/^YES if a new public marketing campaign for Core that reaches beyond the crypto community \(like the planned street campaigns\) has visibly started by 31 January 2027, 23:59 CET\.$/, () => 'JA als er uiterlijk 31 januari 2027, 23:59 uur zichtbaar een nieuwe openbare marketingcampagne voor Core is gestart die verder reikt dan de cryptocommunity (zoals de geplande straatcampagnes).'],
  [/^YES if CorePort is publicly released and usable by anyone by 31 December 2026, 23:59 CET \(a closed beta or a teaser does not count\)\.$/, () => 'JA als CorePort uiterlijk 31 december 2026, 23:59 uur openbaar is uitgebracht en door iedereen te gebruiken is (een gesloten bèta of teaser telt niet).'],
  [/^YES if CorePort is publicly released and usable by anyone by 31 January 2027, 23:59 CET \(a closed beta does not count\)\.$/, () => 'JA als CorePort uiterlijk 31 januari 2027, 23:59 uur openbaar is uitgebracht en door iedereen te gebruiken is (een gesloten bèta telt niet).'],
  [/^YES if the first physical Wall Money cards have been sent out to customers by 28 February 2027, 23:59 CET \(virtual cards and test cards for the team do not count\)\.$/, () => 'JA als de eerste fysieke Wall Money-kaarten uiterlijk 28 februari 2027, 23:59 uur naar klanten zijn verstuurd (virtuele kaarten en testkaarten voor het team tellen niet).'],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2026, 23:59 CET\.$/, () => 'Telt alle spelers die uiterlijk 31 december 2026, 23:59 uur minstens één voorspelling op CalloutCore hebben gedaan.'],
  [/^Now (\d+) callers; the bot expects about 2 new ones a day\.$/, (m) => `Nu ${m[1]} spelers; de bot verwacht er ongeveer 2 per dag bij.`],
  [/^Resolved by hand by the CalloutCore team, based on official Core channels\.$/, () => 'Wordt door het CalloutCore-team met de hand beslist, op basis van de officiële Core-kanalen.'],
  [/^Counts the players with a call on this question when it closes\.$/, () => 'Telt de spelers die deze vraag hebben voorspeld op het moment dat hij sluit.'],
  [/^Yes, your call counts too\.$/, () => 'Ja, jouw voorspelling telt ook mee.'],
  [/^XCB price on Ping, median of the last hour before (.+), rounded to 4 decimals\.$/, (m, d) => `XCB-koers op Ping, mediaan van het laatste uur ${before(d(1))}, afgerond op 4 decimalen.`, [1]],
  [/^YES if the last digit is a 7 \(like \$0\.0287\)\.$/, () => 'JA als het laatste cijfer een 7 is (zoals $0.0287).'],
  [/^YES if block ([\d,]+) is mined before 1 January 2027, 00:00 CET \(Berlin\), read straight from the chain\.$/, (m) => `JA als blok ${n(m[1])} vóór 1 januari 2027, 00:00 uur (Berlijn) wordt gemined, rechtstreeks van de chain gelezen.`],
  [/^One block takes about 7\.3 seconds, so it is close\.$/, () => 'Eén blok duurt ongeveer 7,3 seconden, dus het wordt spannend.'],
  [/^The first block mined at or after 1 January 2027, 00:00 CET \(Berlin\)\.$/, () => 'Het eerste blok dat vanaf 1 januari 2027, 00:00 uur (Berlijn) wordt gemined.'],
  [/^YES if its number is even\.$/, () => 'JA als het nummer even is.'],
  [/^Pure luck, so 50 % is the honest call\.$/, () => 'Puur geluk, dus 50% is de eerlijke voorspelling.'],
  [/^New QPON minted on the Load Qpon contract \((\S+)\) until (then|the last day of the month, 20:00 CET) \(total then minus ([\d,]+) now\)\.$/, (m) => `Nieuwe QPON gemint op het Load Qpon-contract (${m[1]}) tot ${m[2] === 'then' ? 'dan' : 'de laatste dag van de maand, 20:00 uur'} (totaal dan min ${n(m[3])} nu).`],
  [/^Burned dOckie between (.+?) and the last day of the month, 20:00 CET \(total then minus ([\d,]+) now\)\.$/, (m, d) => `Verbrande dOckie tussen ${d(1).nl} en de laatste dag van de maand, 20:00 uur (totaal dan min ${n(m[2])} nu).`, [1]],
  [/^Counts visible posts at (.+)\.$/, (m, d) => `Telt de zichtbare berichten ${at(d(1))}.`, [1]],
  [/^Visible posts on the dOckie Wall at the resolution time\.$/, () => 'Zichtbare berichten op de dOckie-muur op het moment van de uitslag.'],
  [/^Resolves YES if Ping \(the exchange where XCB and CTN trade\) appears in the CoinMarketCap exchange list by (.+)\.$/, (m, d) => `JA als Ping (de beurs waar XCB en CTN worden verhandeld) ${by(d(1))} in de beurzenlijst van CoinMarketCap staat.`, [1]],
  [/^Resolves YES if dOckie appears in the bchainhub well-known token list by (.+)\.$/, (m, d) => `JA als dOckie ${by(d(1))} in de well-known-tokenlijst van bchainhub staat.`, [1]],
  [/^Resolves YES if the wall has at least ([\d,]+) posts by then \(now ([\d,]+)\)\.$/, (m) => `JA als de muur dan minstens ${n(m[1])} berichten heeft (nu ${n(m[2])}).`],
  [/^A post burns 1,000 dOckie\.$/, () => 'Eén bericht verbrandt 1.000 dOckie.'],
  [/^Total dOckie sent to the burn address(, as shown on the wall)?(?:,? at (.+?))?\.$/, (m, d) => `Totaal aantal dOckie dat naar het burn-adres is gestuurd${m[1] ? ' (zoals getoond op de muur)' : ''}${m[2] ? ', ' + at(d(2)) : ''}.`, [2]],
  [/^Checked against coreblockchain\.net\/\.well-known\/tokens\.$/, () => 'Gecontroleerd met coreblockchain.net/.well-known/tokens.'],
  ...FUN,
];

const W = [
  ...FUN,
  [/^So far XCB ([+-][\d.]+) %, CTN ([+-][\d.]+) %\.$/, (m) => `Tot nu toe XCB ${c(m[1])}%, CTN ${c(m[2])}%.`],
  [/^Now (.+?), (has to hold that level|needs ([+-]?[\d.]+) %) in (\d+) (h|days); typical daily move ±([\d.]+) %\.$/, (m) => `Nu ${m[1]}, ${m[3] === undefined ? 'moet dat niveau vasthouden' : 'heeft ' + c(m[3]) + '% nodig'} in ${m[4]} ${m[5] === 'h' ? 'uur' : 'dagen'}; normale dagbeweging ±${c(m[6])}%.`],
  [/^Random walk: best guess is today's (.+?); 2 in 3 chance between (.+?) and (.+?)\.$/, (m) => `Toevalswandeling: beste gok is de waarde van vandaag, ${m[1]}; 2 op 3 kans tussen ${m[2]} en ${m[3]}.`],
  [/^Now (.+?), trend \+([\d.]+)\/day → about (.+?) by then, target (.+?)\.$/, (m) => `Nu ${m[1]}, trend +${c(m[2])}/dag → dan ongeveer ${m[3]}, doel ${m[4]}.`],
  [/^Now (.+?), trend \+([\d.]+)\/day over 14 days\.$/, (m) => `Nu ${m[1]}, trend +${c(m[2])}/dag over 14 dagen.`],
  [/^A guess for launch week: a handful of early callers\.$/, () => 'Een schatting voor de startweek: een handvol vroege spelers.'],
  [/^One digit out of ten: 10 %\.$/, () => 'Eén cijfer van de tien: 10%.'],
  [/^Pure coin flip\.$/, () => 'Puur kop of munt.'],
  [/^Now block ([\d,]+), ([\d.]+) s per block → about ([\d,]+) at New Year\.$/, (m) => `Nu blok ${n(m[1])}, ${c(m[2])} s per blok → ongeveer ${n(m[3])} met Nieuwjaar.`],
  [/^It is already on CoinMarketCap\.$/, () => 'Hij staat al op CoinMarketCap.'],
  [/^Not on CoinMarketCap yet, and the deadline is close\.$/, () => 'Nog niet op CoinMarketCap, en de deadline is dichtbij.'],
  [/^It is already in the registry\.$/, () => 'Hij staat al in de lijst.'],
  [/^Not listed yet; registry additions are rare, so the bot starts low\.$/, () => 'Nog niet opgenomen; nieuwe vermeldingen zijn zeldzaam, dus de bot begint laag.'],
  [/^Average of the channel's recent (shorts|videos)\.$/, (m) => `Gemiddelde van de recente ${m[1] === 'shorts' ? 'Shorts' : "video's"} van het kanaal.`],
  [/^No history for this channel yet\.$/, () => 'Nog geen gegevens voor dit kanaal.'],
];

const E = {
  'Please log in with CorePass.': 'Log in met CorePass.', 'Caller not found': 'Speler niet gevonden.', 'Forbidden': 'Niet toegestaan.',
  'CalloutCore is for verified CorePass accounts. Complete the identity verification (ID card, passport, residence permit or driver license) in your CorePass app, then try again.': 'CalloutCore is voor geverifieerde CorePass-accounts. Rond de identiteitscontrole (identiteitskaart, paspoort, verblijfsvergunning of rijbewijs) af in je CorePass-app en probeer het opnieuw.',
  'Choose between 1 % and 99 %.': 'Kies tussen 1% en 99%.', 'Enough reasons for today.': 'Genoeg redenen voor vandaag.', 'Enter a Core token address (cb…).': 'Voer een Core-tokenadres in (cb…).',
  'Enter a positive number.': 'Voer een positief getal in.', 'Invalid number': 'Ongeldig getal.', 'Invalid value': 'Ongeldige waarde.', 'Make your call first.': 'Doe eerst je voorspelling.',
  'Name: 3–20 characters, letters, numbers, _ . -': 'Naam: 3–20 tekens, letters, cijfers, _ . -', 'One moment, please.': 'Een moment, alsjeblieft.', 'Pick a date between 3 and 180 days from now.': 'Kies een datum tussen 3 en 180 dagen vanaf nu.',
  'That name is reserved.': 'Die naam is gereserveerd.', 'That name is taken.': 'Die naam is al bezet.', 'Picture too large (max 48 KB).': 'Afbeelding te groot (max. 48 KB).', 'Please use a JPG, PNG or WebP picture.': 'Gebruik een JPG-, PNG- of WebP-afbeelding.',
  'Please wait a moment before uploading again.': 'Wacht even voordat je opnieuw uploadt.', 'The picture check is busy. Please try again in a minute.': 'De afbeeldingscontrole is bezet. Probeer het over een minuut opnieuw.', "This picture can't be used. Please choose another one.": 'Deze afbeelding kan niet worden gebruikt. Kies een andere.',
  'That question already exists.': 'Die vraag bestaat al.', 'This question is closed.': 'Deze vraag is gesloten.', 'This token is already listed.': 'Deze token staat al in de lijst.', 'Too many open questions right now. Try again later.': 'Er zijn nu te veel open vragen. Probeer het later opnieuw.',
  'Unknown avatar': 'Onbekende avatar.', 'Unknown color': 'Onbekende kleur.', 'Unknown question': 'Onbekende vraag.', 'Unknown reason': 'Onbekende reden.', 'Unknown template': 'Onbekend sjabloon.', 'Channel not found': 'Kanaal niet gevonden.',
  'Verification service unavailable, try again in a minute.': 'De verificatie is niet bereikbaar, probeer het over een minuut opnieuw.', 'You can add 2 questions per day.': 'Je kunt 2 vragen per dag toevoegen.', 'You can change your name once a week.': 'Je kunt je naam één keer per week wijzigen.',
  'No addresses or hashes.': 'Geen adressen of hashes.', 'No e-mail addresses.': 'Geen e-mailadressen.', 'No links, please.': 'Geen links, alsjeblieft.', 'No phone numbers.': 'Geen telefoonnummers.', "Please don't shout.": 'Niet schreeuwen, alsjeblieft.',
  "That reason can't be posted.": 'Die reden kan niet worden geplaatst.', 'Too many repeated characters.': 'Te veel herhaalde tekens.', 'Too short.': 'Te kort.',
};

/** First matching rule → text, or null (unknown text or unknown date). */
function apply(rules, s, date) {
  for (const [re, f, ds] of rules) {
    const m = s.match(re); if (!m) continue;
    const o = {}; for (const i of ds || []) if (m[i] !== undefined) { const x = date(m[i]); if (!x) return null; o[i] = x; }
    return f(m, (i) => o[i]);
  }
  return null;
}
/** kind as in i18n.js tr(); date = its date parser ({ kind, nl }). Unknown texts come back unchanged. */
export function nl(text, kind, date) {
  if (kind === 'q') {
    const p = text.match(/^(Daily|Weekly|Monthly|End of week|End of month|End of year): (.+)$/);
    const r = apply(Q, p ? p[2] : text, date); return r === null ? text : (p ? PFX[p[1]] + ': ' : '') + r;
  }
  if (kind === 'd') {
    const out = text.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => apply(S, s, date));
    return out.includes(null) ? text : out.join(' ');
  }
  if (kind === 'e') { const m = text.match(/^Max (\d+) characters\.$/); return m ? `Maximaal ${m[1]} tekens.` : E[text] || text; }
  return apply(W, text, date) ?? text;
}
