// Simplified Chinese for the generated CalloutCore texts. Same idea as i18n.js: fixed patterns, unknown texts stay English.
// Each rule: [regex, (match, d) => text, date groups]; d(i) = Chinese date of group i. A new question template needs a rule here too.
const PFX = { Daily: '每日', Weekly: '每周', Monthly: '每月', 'End of week': '周末', 'End of month': '月底', 'End of year': '年底' };
const T = (m) => (m ? '（当前价格）' : ' ');

const Q = [
  [/^Will Derek be mentioned in the next Core Chronicles\?$/, () => '下一期 Core Chronicles 会提到 Derek 吗？'],
  [/^Dog race: will XCB do better than CTN until (.+)\?$/, (m, d) => `赛狗：到${d(1)}，XCB 的表现会好于 CTN 吗？`, [1]],
  [/^Herd check: how many players will call this question before (.+)\?$/, (m, d) => `羊群检测：${d(1)}之前会有多少玩家预测这个问题？`, [1]],
  [/^Sleepy chart: will XCB move less than ([\d.]+) % until (.+)\?$/, (m, d) => `瞌睡行情：到${d(2)}，XCB 的波动会小于 ${m[1]}% 吗？`, [2]],
  [/^Fresh paws: how many new callers will join CalloutCore until (.+)\?$/, (m, d) => `新爪印：到${d(1)}，会有多少新玩家加入 CalloutCore？`, [1]],
  [/^Christmas special: what will be the best time in dOckie Hook on (.+)\?$/, (m, d) => `圣诞特别题：${d(1)}，dOckie Hook 的最快成绩会是多少？`, [1]],
  [/^will 1 (XCB|CTN) be above (\$[\d.,]+)( \(today's price\))? (?:on|at|by) (.+)\?$/i, (m, d) => `${d(4)}，1 ${m[1]} 会高于 ${m[2]}${T(m[3])}吗？`, [4]],
  [/^will 1 (XCB|CTN) cost at least (\$[\d.,]+)( \(today's price\))? (?:on|at|by) (.+)\?$/i, (m, d) => `${d(4)}，1 ${m[1]} 的价格会达到 ${m[2]}${T(m[3])}或以上吗？`, [4]],
  [/^what will (XCB|CTN)'s market cap be (?:on|at) (.+)\?$/i, (m, d) => `${d(2)} ${m[1]} 的市值会是多少？`, [2]],
  [/^what will 1 (XCB|CTN) cost in USD on (.+)\?$/i, (m, d) => `${d(2)}，1 ${m[1]} 的美元价格会是多少？`, [2]],
  [/^will (XCB|CTN)'s market cap be at least (\$[\d.,]+M?) on (.+)\?$/i, (m, d) => `${d(3)} ${m[1]} 的市值会达到 ${m[2]} 或以上吗？`, [3]],
  [/^how many dOckie holders will there be (?:on|at) (.+)\?$/i, (m, d) => `${d(1)}会有多少 dOckie 持有者？`, [1]],
  [/^Will Core's big marketing campaign start before 31 January 2027\?$/i, () => 'Core 的大型营销活动会在 2027年1月31日之前启动吗？'],
  [/^Will CorePort go live for everyone before the end of 2026\?$/i, () => 'CorePort 会在 2026 年底前向所有人开放吗？'],
  [/^Will CorePort go live for everyone before 31 January 2027\?$/i, () => 'CorePort 会在 2027年1月31日之前向所有人开放吗？'],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until Sunday 27 December, 20:00\?$/i, () => 'XCB 对 CTN：到12月27日（周日）20:00，XCB 的涨幅（%）会超过 CTN 吗？'],
  [/^XCB vs CTN: will XCB gain more than CTN \(in %\) until 31 December 2027\?$/i, () => 'XCB 对 CTN：到 2027年12月31日，XCB 的涨幅（%）会超过 CTN 吗？'],
  [/^How many callers will CalloutCore have by 31 December 2027\?$/i, () => '到 2027年12月31日，CalloutCore 会有多少玩家？'],
  [/^Will the Ethereum ↔ XCB bridge be open to everyone before the end of 2027\?$/i, () => 'Ethereum ↔ XCB 跨链桥会在 2027 年底前向所有人开放吗？'],
  [/^Will another exchange besides Ping start trading XCB in 2027\?$/i, () => '2027 年会有 Ping 以外的交易所开始交易 XCB 吗？'],
  [/^Will ARAX file its 2025 annual report \(10-K\) with the SEC before the end of 2026\?$/i, () => 'ARAX 会在 2026 年底前向 SEC 提交 2025 年年度报告（10-K）吗？'],
  [/^will a Core Minute or Core Chronicle mention Derek between Wednesday and (.+)\?$/i, (m, d) => `从周三到${d(1)}，Core Minute 或 Core Chronicle 会提到 Derek 吗？`, [1]],
  [/^Will Ping Exchange list a new token before 31 December 2026\?$/i, () => 'Ping 交易所会在 2026年12月31日之前上线新代币吗？'],
  [/^Will physical Wall Money cards be shipped by 28 February 2027\?$/i, () => 'Wall Money 实体卡会在 2027年2月28日之前寄出吗？'],
  [/^How many callers will CalloutCore have by 31 December 2026\?$/i, () => '到 2026年12月31日，CalloutCore 会有多少玩家？'],
  [/^How many players will call this very question before (.+)\?$/i, (m, d) => `${d(1)}之前，会有多少玩家预测这个问题本身？`, [1]],
  [/^Lucky 7: will the XCB price on (.+) end in a 7\?$/i, (m, d) => `幸运 7：${d(1)} XCB 价格的末位会是 7 吗？`, [1]],
  [/^Block race: will Core reach block ([\d,]+) before New Year\?$/i, (m) => `区块竞速：Core 会在新年之前达到区块 ${m[1]} 吗？`],
  [/^New Year coin flip: will the first Core block of 2027 have an even number\?$/i, () => '新年抛硬币：2027 年第一个 Core 区块的编号会是偶数吗？'],
  [/^how many QPON coupons will be issued (?:from now until|by) (.+)\?$/i, (m, d) => `到${d(1)}会发行多少张 QPON 优惠券？`, [1]],
  [/^how much dOckie will be burned on the dOckie Wall (?:from now until|by) (.+)\?$/i, (m, d) => `到${d(1)}，dOckie 留言墙上会销毁多少 dOckie？`, [1]],
  [/^will dOckie have at least ([\d,]+) holders (?:at|by) (.+)\?$/i, (m, d) => `${d(2)} dOckie 的持有者会达到 ${m[1]} 或以上吗？`, [2]],
  [/^will the dOckie Wall reach ([\d,]+) dOckie burned by (.+)\?$/i, (m, d) => `到${d(2)}，dOckie 留言墙的总销毁量会达到 ${m[1]} dOckie 吗？`, [2]],
  [/^will at least ([\d,]+) dOckie be burned on the dOckie Wall by (.+)\?$/i, (m, d) => `到${d(2)}，dOckie 留言墙上会销毁至少 ${m[1]} dOckie 吗？`, [2]],
  [/^will someone post on the dOckie Wall before (.+)\?$/i, (m, d) => `${d(1)}之前会有人在 dOckie 留言墙上发帖吗？`, [1]],
  [/^will the dOckie Wall have at least ([\d,]+) posts by (.+)\?$/i, (m, d) => `到${d(2)}，dOckie 留言墙的帖子会达到 ${m[1]} 条或以上吗？`, [2]],
  [/^will Ping Exchange be listed on CoinMarketCap by (.+)\?$/i, (m, d) => `到${d(1)}，Ping 交易所会被 CoinMarketCap 收录吗？`, [1]],
  [/^will dOckie be listed in the official Core token registry by (.+)\?$/i, (m, d) => `到${d(1)}，dOckie 会被收录进 Core 官方代币列表吗？`, [1]],
  [/^will the token (.+) be in the official Core token registry by (.+)\?$/i, (m, d) => `到${d(2)}，代币 ${m[1]} 会出现在 Core 官方代币列表中吗？`, [2]],
  [/^how many views will the next (Short|video) on (.+) get in its first 24 hours\?$/i, (m) => `${m[2]} 的下一个${/short/i.test(m[1]) ? ' Short ' : '视频'}在前 24 小时内会有多少次观看？`],
];

// Sentences used in both details and bot reasons
const FUN = [
  [/^Price change in percent from the opening of this question to the settle time, both on Ping \(median of the last hour\)\.$/, () => '从本题开启到结算时刻的价格变化百分比，两者均以 Ping 为准（最近一小时的中位数）。'],
  [/^A tie counts as NO\.$/, () => '持平算 NO。'],
  [/^Counts the players with a call on this question when it closes, yours included\.$/, () => '统计截止时预测了本题的玩家人数，包括你。'],
  [/^Up or down does not matter, only the distance from the price when this question opened\.$/, () => '涨跌无关紧要，只看与本题开启时价格的差距。'],
  [/^XCB price on Ping \(median of the last hour\)\.$/, () => 'Ping 上的 XCB 价格（最近一小时的中位数）。'],
  [/^Counts players who make their very first call between the opening of this question and the settle time\.$/, () => '统计在本题开启到结算时刻之间首次做出预测的玩家人数。'],
  [/^Recent best times: ([\d., ]+) s\.$/, (m) => `近期最快成绩：${m[1]} 秒。`],
  [/^In seconds, best finish on the course of Christmas Day \(midnight to midnight UTC\)\.$/, () => '以秒为单位，12月25日赛道上的最快完赛成绩（UTC 0 点至 24 点）。'],
  [/^Nobody finishes = cancelled\.$/, () => '无人完赛则本题取消。'],
  [/^Both coins move about the same on a normal day\.$/, () => '平常日子里两种币的波动差不多。'],
  [/^The line sits close to a typical daily move of XCB\.$/, () => '这条线接近 XCB 的典型单日波动。'],
  [/^The average of recent questions\.$/, () => '近期问题的平均值。'],
  [/^The average of the last days\.$/, () => '最近几天的平均值。'],
  [/^The average of the recent best times\.$/, () => '近期最快成绩的平均值。'],
];

const S = [
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(18 Dec 2026\)\.$/, (m) => `起始价格：XCB ${m[1]}，CTN ${m[2]}（2026年12月18日）。`],
  [/^YES if XCB's change in % up to Sunday 27 December, 20:00 CET is bigger than CTN's \(median of the last hour for both\)\.$/, () => '到12月27日（周日）20:00（CET），若 XCB 的变化百分比大于 CTN，则为 YES（两者均取最近一小时的中位数）。'],
  [/^If both fall, the smaller loss wins\.$/, () => '若两者都下跌，跌幅较小的一方获胜。'],
  [/^Start prices: XCB (\$[\d.]+), CTN (\$[\d.]+) \(19 Dec 2026\)\.$/, (m) => `起始价格：XCB ${m[1]}，CTN ${m[2]}（2026年12月19日）。`],
  [/^YES if XCB's change in % up to 31 December 2027, 23:59 CET is bigger than CTN's \(median of the last hour for both\)\.$/, () => '若到 2027年12月31日 23:59（CET）XCB 的涨跌幅（%）大于 CTN，则为 YES（两者均取最后一小时的中位数）。'],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2027, 23:59 CET\.$/, () => '统计在 2027年12月31日 23:59（CET）之前于 CalloutCore 至少预测过一次的所有玩家。'],
  [/^YES if anyone can move assets between Ethereum and Core over an official Core bridge \(like the one teased for Swaptopia\) by 31 December 2027, 23:59 CET \(a closed test does not count\)\.$/, () => '若在 2027年12月31日 23:59（CET）之前，任何人都能通过 Core 官方跨链桥（如 Swaptopia 预告的那座）在 Ethereum 与 Core 之间转移资产，则为 YES（封闭测试不算）。'],
  [/^YES if a centralized exchange other than Ping opens spot trading for XCB between 1 January and 31 December 2027, 23:59 CET\.$/, () => '若 Ping 以外的中心化交易所在 2027年1月1日至12月31日 23:59（CET）期间开放 XCB 现货交易，则为 YES。'],
  [/^An announcement alone or a DEX pool does not count\.$/, () => '仅发布公告或 DEX 资金池不算。'],
  [/^ARAX Holdings \(ARAT\) is the listed company behind Core\.$/, () => 'ARAX Holdings（ARAT）是 Core 背后的上市公司。'],
  [/^YES if its Form 10-K for the fiscal year ended 31 October 2025 shows a filing date of 31 December 2026 or earlier on SEC EDGAR\.$/, () => '若截至 2025年10月31日财年的 Form 10-K 在 SEC EDGAR 上显示的提交日期为 2026年12月31日或更早，则为 YES。'],
  [/^Quarterly reports, late-filing notices and announcements do not count\.$/, () => '季度报告、延迟提交通知和公告都不算。'],
  [/^Resolved by hand by the CalloutCore team, based on SEC EDGAR\.$/, () => '由 CalloutCore 团队根据 SEC EDGAR 人工判定。'],
  [/^Counts every video on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, published from Wednesday, 00:00 to Sunday, 23:59 CET\.$/, () => '统计 CoDeTech YouTube 频道上标题含 Core Chronicle(s) 或 Core Minute、并于周三 00:00 至周日 23:59（CET）发布的所有视频。'],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description of at least one of them\.$/, () => '只要其中至少一个视频说出 Derek 这个名字、在画面上出现，或写在标题或简介中，则为 YES。'],
  [/^NO if none of them mentions Derek or no such video appears\.$/, () => '若这些视频都没有提到 Derek，或没有此类视频发布，则为 NO。'],
  [/^Calls close on Tuesday, 23:59 CET\.$/, () => '预测于周二 23:59（CET）截止。'],
  [/^YES if Ping opens trading for at least one token that was not tradable there on 18 December 2026, by 31 December 2026, 23:59 CET\.$/, () => '若 Ping 在 2026年12月31日 23:59（CET）之前开放至少一种在 2026年12月18日尚不能在该处交易的代币，则为 YES。'],
  [/^An announcement alone does not count\.$/, () => '仅有公告不算。'],
  [/^Counts for the next upload on the CoDeTech YouTube channel with Core Chronicle\(s\) or Core Minute in the title, short or long\.$/, () => '以 CoDeTech YouTube 频道下一个标题含 Core Chronicle(s) 或 Core Minute 的视频为准，长短均可。'],
  [/^YES if the name Derek is spoken, shown on screen or written in the title or description\.$/, () => '若 Derek 这个名字被说出、出现在画面上，或写在标题或简介中，则为 YES。'],
  [/^Resolved by hand by the CalloutCore team\.$/, () => '由 CalloutCore 团队人工判定。'],
  [/^Calls close the moment the video is published\.$/, () => '视频发布的那一刻停止预测。'],
  [/^(Quick daily call: |Up or down\? )?(XCB|CTN) price on Ping \(the exchange where (?:XCB and CTN trade|XCB trades)\), median of the last hour before (.+?)(, vs\. the price when this question opened)?\.$/,
    (m, d) => `${m[1] ? (m[1].startsWith('Quick') ? '每日快速预测：' : '涨还是跌？') : ''}Ping（XCB 和 CTN 的交易所）上的 ${m[2]} 价格，取${d(3)}前一小时的中位数${m[4] ? '，与本题开启时的价格比较' : ''}。`, [3]],
  [/^(XCB|CTN) price on Ping \(median of the last hour\) at (.+)\.$/, (m, d) => `${d(2)} Ping 上的 ${m[1]} 价格（最近一小时的中位数）。`, [2]],
  [/^Market cap = (XCB|CTN) price on Ping \(median of the last hour\) × circulating supply \(([\d,]+) (XCB|CTN)\)\.$/, (m) => `市值 = Ping 上的 ${m[1]} 价格（最近一小时的中位数）× 流通量（${m[2]} ${m[3]}）。`],
  [/^Today: (.+)\.$/, (m) => `目前：${m[1]}。`],
  [/^Now ([\d,]+)\.$/, (m) => `目前：${m[1]}。`],
  [/^Closest (?:guess|call) wins\.$/, () => '最接近的预测获胜。'],
  [/^A new one opens every day\.$/, () => '每天都会开启新的一题。'],
  [/^A new weekly question opens every week\.$/, () => '每周都会开启新的一题。'],
  [/^Addresses holding any dOckie, counted on chain( on the last day of the month, 20:00 CET)?\.$/, (m) => `持有 dOckie 的地址数，按链上数据统计${m[1] ? '（当月最后一天 20:00 CET）' : ''}。`],
  [/^Addresses holding any dOckie, counted from the token's on-chain transfers \(burn address excluded\)\.$/, () => '持有 dOckie 的地址数，根据该代币的链上转账统计（不含销毁地址）。'],
  [/^YES if a new public marketing campaign for Core that reaches beyond the crypto community \(like the planned street campaigns\) has visibly started by 31 January 2027, 23:59 CET\.$/, () => '若在 2027年1月31日 23:59（CET）之前，Core 有一场触达加密圈以外人群的新公开营销活动（如计划中的街头活动）已明显启动，则为 YES。'],
  [/^YES if CorePort is publicly released and usable by anyone by 31 December 2026, 23:59 CET \(a closed beta or a teaser does not count\)\.$/, () => '若 CorePort 在 2026年12月31日 23:59（CET）之前公开发布且任何人都能使用，则为 YES（封闭测试或预告不算）。'],
  [/^YES if CorePort is publicly released and usable by anyone by 31 January 2027, 23:59 CET \(a closed beta does not count\)\.$/, () => '若 CorePort 在 2027年1月31日 23:59（CET）之前公开发布且任何人都能使用，则为 YES（封闭测试不算）。'],
  [/^YES if the first physical Wall Money cards have been sent out to customers by 28 February 2027, 23:59 CET \(virtual cards and test cards for the team do not count\)\.$/, () => '若首批 Wall Money 实体卡在 2027年2月28日 23:59（CET）之前已寄给客户，则为 YES（虚拟卡和团队测试卡不算）。'],
  [/^Counts every player who has made at least one call on CalloutCore by 31 Dec 2026, 23:59 CET\.$/, () => '统计在 2026年12月31日 23:59（CET）之前于 CalloutCore 至少预测过一次的所有玩家。'],
  [/^Now (\d+) callers; the bot expects about 2 new ones a day\.$/, (m) => `目前 ${m[1]} 位玩家；Bot 预计每天新增约 2 位。`],
  [/^Resolved by hand by the CalloutCore team, based on official Core channels\.$/, () => '由 CalloutCore 团队根据 Core 官方渠道人工判定。'],
  [/^Counts the players with a call on this question when it closes\.$/, () => '统计截止时预测了本题的玩家人数。'],
  [/^Yes, your call counts too\.$/, () => '没错，你的预测也算在内。'],
  [/^XCB price on Ping, median of the last hour before (.+), rounded to 4 decimals\.$/, (m, d) => `Ping 上的 XCB 价格，取${d(1)}前一小时的中位数，四舍五入到小数点后 4 位。`, [1]],
  [/^YES if the last digit is a 7 \(like \$0\.0287\)\.$/, () => '若末位数字是 7，则为 YES（如 $0.0287）。'],
  [/^YES if block ([\d,]+) is mined before 1 January 2027, 00:00 CET \(Berlin\), read straight from the chain\.$/, (m) => `若区块 ${m[1]} 在 2027年1月1日 00:00（柏林时间）之前被挖出，则为 YES，直接从链上读取。`],
  [/^One block takes about 7\.3 seconds, so it is close\.$/, () => '一个区块约需 7.3 秒，所以悬念很大。'],
  [/^The first block mined at or after 1 January 2027, 00:00 CET \(Berlin\)\.$/, () => '2027年1月1日 00:00（柏林时间）起挖出的第一个区块。'],
  [/^YES if its number is even\.$/, () => '若其编号为偶数，则为 YES。'],
  [/^Pure luck, so 50 % is the honest call\.$/, () => '纯靠运气，所以 50% 才是诚实的预测。'],
  [/^New QPON minted on the Load Qpon contract \((\S+)\) until (then|the last day of the month, 20:00 CET) \(total then minus ([\d,]+) now\)\.$/, (m) => `到${m[2] === 'then' ? '那时' : '当月最后一天 20:00（CET）'}为止，在 Load Qpon 合约（${m[1]}）上新铸造的 QPON（届时总量减去目前的 ${m[3]}）。`],
  [/^Burned dOckie between (.+?) and the last day of the month, 20:00 CET \(total then minus ([\d,]+) now\)\.$/, (m, d) => `从${d(1)}到当月最后一天 20:00（CET）之间销毁的 dOckie（届时总量减去目前的 ${m[2]}）。`, [1]],
  [/^Counts visible posts at (.+)\.$/, (m, d) => `统计${d(1)}可见的帖子数。`, [1]],
  [/^Visible posts on the dOckie Wall at the resolution time\.$/, () => '结算时刻 dOckie 留言墙上可见的帖子数。'],
  [/^Resolves YES if Ping \(the exchange where XCB and CTN trade\) appears in the CoinMarketCap exchange list by (.+)\.$/, (m, d) => `若到${d(1)} Ping（XCB 和 CTN 的交易所）出现在 CoinMarketCap 的交易所列表中，则为 YES。`, [1]],
  [/^Resolves YES if dOckie appears in the bchainhub well-known token list by (.+)\.$/, (m, d) => `若到${d(1)} dOckie 出现在 bchainhub 的 well-known 代币列表中，则为 YES。`, [1]],
  [/^Resolves YES if the wall has at least ([\d,]+) posts by then \(now ([\d,]+)\)\.$/, (m) => `若届时留言墙至少有 ${m[1]} 条帖子，则为 YES（目前 ${m[2]} 条）。`],
  [/^A post burns 1,000 dOckie\.$/, () => '每发一帖销毁 1,000 dOckie。'],
  [/^Total dOckie sent to the burn address(, as shown on the wall)?(?:,? at (.+?))?\.$/, (m, d) => `${m[2] ? d(2) : ''}发送到销毁地址的 dOckie 总量${m[1] ? '（与留言墙显示一致）' : ''}。`, [2]],
  [/^Checked against coreblockchain\.net\/\.well-known\/tokens\.$/, () => '依据 coreblockchain.net/.well-known/tokens 核对。'],
  ...FUN,
];

const W = [
  ...FUN,
  [/^So far XCB ([+-][\d.]+) %, CTN ([+-][\d.]+) %\.$/, (m) => `目前 XCB ${m[1]}%，CTN ${m[2]}%。`],
  [/^Now (.+?), (has to hold that level|needs ([+-]?[\d.]+) %) in (\d+) (h|days); typical daily move ±([\d.]+) %\.$/, (m) => `目前 ${m[1]}，${m[4]} ${m[5] === 'h' ? '小时' : '天'}内${m[3] === undefined ? '需保持该水平' : '需变动 ' + m[3] + '%'}；典型单日波动 ±${m[6]}%。`],
  [/^Random walk: best guess is today's (.+?); 2 in 3 chance between (.+?) and (.+?)\.$/, (m) => `随机游走：最佳估计是今天的 ${m[1]}；有三分之二的概率在 ${m[2]} 到 ${m[3]} 之间。`],
  [/^Now (.+?), trend \+([\d.]+)\/day → about (.+?) by then, target (.+?)\.$/, (m) => `目前 ${m[1]}，趋势 +${m[2]}/天 → 届时约 ${m[3]}，目标 ${m[4]}。`],
  [/^Now (.+?), trend \+([\d.]+)\/day over 14 days\.$/, (m) => `目前 ${m[1]}，过去 14 天的趋势为 +${m[2]}/天。`],
  [/^A guess for launch week: a handful of early callers\.$/, () => '对上线首周的估计：少数几位早期玩家。'],
  [/^One digit out of ten: 10 %\.$/, () => '十个数字中的一个：10%。'],
  [/^Pure coin flip\.$/, () => '纯粹的抛硬币。'],
  [/^Now block ([\d,]+), ([\d.]+) s per block → about ([\d,]+) at New Year\.$/, (m) => `目前区块 ${m[1]}，每个区块 ${m[2]} 秒 → 新年时约为 ${m[3]}。`],
  [/^It is already on CoinMarketCap\.$/, () => '它已经在 CoinMarketCap 上了。'],
  [/^Not on CoinMarketCap yet, and the deadline is close\.$/, () => '尚未上 CoinMarketCap，而且期限将至。'],
  [/^It is already in the registry\.$/, () => '它已经在列表中了。'],
  [/^Not listed yet; registry additions are rare, so the bot starts low\.$/, () => '尚未收录；列表很少新增，所以 Bot 从低概率开始。'],
  [/^Average of the channel's recent (shorts|videos)\.$/, (m) => `该频道近期${m[1] === 'shorts' ? ' Shorts ' : '视频'}的平均值。`],
  [/^No history for this channel yet\.$/, () => '该频道还没有历史数据。'],
];

const E = {
  'Please log in with CorePass.': '请用 CorePass 登录。', 'Caller not found': '找不到该玩家。', 'Forbidden': '不允许此操作。',
  'CalloutCore is for verified CorePass accounts. Complete the identity verification (ID card, passport, residence permit or driver license) in your CorePass app, then try again.': 'CalloutCore 仅限已认证的 CorePass 账户。请在 CorePass 应用中完成身份认证（身份证、护照、居留许可或驾照），然后再试一次。',
  'Choose between 1 % and 99 %.': '请选择 1% 到 99% 之间的值。', 'Enough reasons for today.': '今天的理由已经够多了。', 'Enter a Core token address (cb…).': '请输入 Core 代币地址（cb…）。',
  'Enter a positive number.': '请输入正数。', 'Invalid number': '数字无效。', 'Invalid value': '数值无效。', 'Make your call first.': '请先做出你的预测。',
  'Name: 3–20 characters, letters, numbers, _ . -': '名称：3–20 个字符，字母、数字、_ . -', 'One moment, please.': '请稍等。', 'Pick a date between 3 and 180 days from now.': '请选择从今天起 3 到 180 天之间的日期。',
  'That name is reserved.': '该名称已被保留。', 'That name is taken.': '该名称已被使用。', 'Picture too large (max 48 KB).': '图片太大（最大 48 KB）。', 'Please use a JPG, PNG or WebP picture.': '请使用 JPG、PNG 或 WebP 图片。',
  'Please wait a moment before uploading again.': '请稍等片刻再上传。', 'The picture check is busy. Please try again in a minute.': '图片审核繁忙。请一分钟后再试。', "This picture can't be used. Please choose another one.": '这张图片无法使用。请换一张。',
  'That question already exists.': '这个问题已经存在。', 'This question is closed.': '这个问题已截止。', 'This token is already listed.': '该代币已被收录。', 'Too many open questions right now. Try again later.': '目前进行中的问题太多。请稍后再试。',
  'Unknown avatar': '未知头像。', 'Unknown color': '未知颜色。', 'Unknown question': '未知问题。', 'Unknown reason': '未知理由。', 'Unknown template': '未知模板。', 'Channel not found': '找不到该频道。',
  'Verification service unavailable, try again in a minute.': '认证服务暂时不可用，请一分钟后再试。', 'You can add 2 questions per day.': '每天可以添加 2 个问题。', 'You can change your name once a week.': '名称每周只能修改一次。',
  'No addresses or hashes.': '不能包含地址或哈希。', 'No e-mail addresses.': '不能包含邮箱地址。', 'No links, please.': '请不要放链接。', 'No phone numbers.': '不能包含电话号码。', "Please don't shout.": '请不要全部大写。',
  "That reason can't be posted.": '这条理由无法发布。', 'Too many repeated characters.': '重复字符太多。', 'Too short.': '太短了。',
};

/** First matching rule → text, or null (unknown text or unknown date). */
function apply(rules, s, date) {
  for (const [re, f, ds] of rules) {
    const m = s.match(re); if (!m) continue;
    const c = {}; for (const i of ds || []) if (m[i] !== undefined) { const x = date(m[i]); if (!x) return null; c[i] = x.zh; }
    return f(m, (i) => c[i]);
  }
  return null;
}
export const ZH_ERRORS = E;
/** kind as in i18n.js tr(); date = its date parser ({ zh }). Unknown texts come back unchanged. */
export function zh(text, kind, date) {
  if (kind === 'q') {
    const p = text.match(/^(Daily|Weekly|Monthly|End of week|End of month|End of year): (.+)$/);
    const r = apply(Q, p ? p[2] : text, date); return r === null ? text : (p ? PFX[p[1]] + '：' : '') + r;
  }
  if (kind === 'd') {
    const out = text.split(/(?<=\.)\s+(?=[A-Z])/).map((s) => apply(S, s, date));
    return out.includes(null) ? text : out.join('');
  }
  if (kind === 'e') { const m = text.match(/^Max (\d+) characters\.$/); return m ? `最多 ${m[1]} 个字符。` : E[text] || text; }
  return apply(W, text, date) ?? text;
}
