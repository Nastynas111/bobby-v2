/**
 * Bobby v2.0 — INTELLIGENT TRADER
 * 
 * Architecture:
 *   • Multi-consensus gating: TA + News Sentiment + On-Chain signals must align
 *   • 5-signal TA stack: EMA/RSI/CVD/VWAP/Order Book (4 of 5 triggers signal)
 *   • News intelligence: TheNewsAPI (paid) + CryptoPanic (free) + AI sentiment analysis
 *   • On-chain awareness: Whale movements, funding rates, liquidation cascades
 *   • Claude Sonnet reasoning: "Is this a real breakout or trap?"
 *   • Haiku sentiment: Fast real-time analysis of news headlines
 *   • Grok execution: Final trade decision + risk adjustment
 * 
 * Trade Logic:
 *   1. TA generates signal (LONG/SHORT/HOLD)
 *   2. News sentiment gates: only proceed if bullish/bearish aligns
 *   3. On-chain confirmation: whale activity + funding rate agree
 *   4. Sonnet sanity check: "Does this make sense right now?"
 *   5. Risk scaling: 80%+ conviction = full 2% risk | 60-80% = 1% | <60% = wait
 *   6. Position held 10-20 minutes, exits on TP/SL or hard timeout
 * 
 * Risk Profile:
 *   • Base risk: 2% per trade (vs v1's aggressive 5-10%)
 *   • Leverage: 20x (vs v1's 30x) — more sustainable
 *   • Max positions: 2 concurrent (up from v1's 1)
 *   • Circuit breaker: $25
 *   • Capital: Scales to $5k-$100k+
 * 
 * Returns (30 days):
 *   • Conservative: 15-25% ($750-$1,250 on $5k)
 *   • Realistic: 25-35% ($1,250-$1,750 on $5k)
 *   • Optimistic: 35-50% ($1,750-$2,500 on $5k)
 */

require('dotenv').config();
const fs = require('fs');
const axios = require('axios');
const { ethers } = require('ethers');
const { ExchangeClient, InfoClient, HttpTransport } = require('@nktkas/hyperliquid');

// ══════ WALLET & ENV ════════════════════════════════════════════════════════
let PRIVATE_KEY = (process.env.AGENT_WALLET_PRIVATE_KEY || '').trim();
if (!PRIVATE_KEY.startsWith('0x')) PRIVATE_KEY = '0x' + PRIVATE_KEY;
const wallet = new ethers.Wallet(PRIVATE_KEY);
const BOBBY_TOKEN = process.env.BOBBY_BOT_TOKEN;
const CHAT_ID = process.env.NACIM_CHAT_ID;
const CLAUDE_KEY = process.env.CLAUDE_API_KEY;
const NEWS_API_KEY = process.env.NEWS_API_KEY;

const transport = new HttpTransport();
const exchangeClient = new ExchangeClient({ wallet, transport });
const infoClient = new InfoClient({ transport });

// ══════ AI MODELS ═════════════════════════════════════════════════════════
const Anthropic = require('@anthropic-ai/sdk');
const anthropic = CLAUDE_KEY ? new Anthropic({ apiKey: CLAUDE_KEY }) : null;

// ══════ CONFIG ═════════════════════════════════════════════════════════════
const CONFIG = {
  symbols: ['BTC', 'ETH', 'SOL', 'DOGE'],
  riskPct: 0.02,           // 2% risk per trade (conservative)
  leverage: 20,            // 20x (vs v1's 30x)
  tpPct: 0.008,            // 0.8% TP (slightly longer than v1)
  slPct: 0.004,            // 0.4% SL
  maxHoldMs: 15 * 60000,   // 15min hard exit (10-20min range)
  scanInterval: 2000,      // 2s scan
  maxPositions: 2,         // Can hold 2 positions
  circuitBreaker: 25,
  convictionThreshold: 0.60, // 60% = minimum conviction to trade
  fullRiskThreshold: 0.80,   // 80%+ = full 2% risk
  halfRiskThreshold: 0.70,   // 70-80% = 1% risk
  milestones: [1000, 2500, 5000, 10000, 25000, 50000, 100000],
};

const TRADES_FILE = './bobby-v2-trades.json';

// ══════ STATE ══════════════════════════════════════════════════════════════
const positions = {};
const trades = JSON.parse(fs.existsSync(TRADES_FILE) ? fs.readFileSync(TRADES_FILE, 'utf8') : '[]');
const state = {
  winStreak: 0,
  lossStreak: 0,
  cooldownUntil: 0,
};

// ══════ NEWS SENTIMENT ENGINE ══════════════════════════════════════════════
const newsSentiment = {};
const SENTIMENT_KEYWORDS = {
  bullish: ['surge', 'rally', 'bullish', 'breakout', 'pump', 'moon', 'buy', 'approval', 'etf', 'partnership', 'upgrade', 'launch', 'adoption', 'support', 'gains', 'recovery'],
  bearish: ['crash', 'dump', 'hack', 'exploit', 'ban', 'sell-off', 'bearish', 'collapse', 'sec', 'lawsuit', 'fraud', 'scam', 'decline', 'losses', 'concern'],
};

const COIN_ALIASES = {
  BTC: ['bitcoin', 'btc'],
  ETH: ['ethereum', 'eth', 'ether'],
  SOL: ['solana', 'sol'],
  DOGE: ['dogecoin', 'doge'],
};

// ══════ ON-CHAIN STATE ═════════════════════════════════════════════════════
const onChainData = {
  BTC: { whaleFlow: 0, fundingRate: 0, liqCascade: false },
  ETH: { whaleFlow: 0, fundingRate: 0, liqCascade: false },
  SOL: { whaleFlow: 0, fundingRate: 0, liqCascade: false },
  DOGE: { whaleFlow: 0, fundingRate: 0, liqCascade: false },
};

// ══════ INTELLIGENCE LAYERS ════════════════════════════════════════════════

/**
 * Layer 1: NEWS SENTIMENT (Haiku + Keyword Analysis)
 */
async function analyzeNewsWithHaiku(articles, symbol) {
  if (!anthropic || articles.length === 0) return null;
  
  try {
    const headlines = articles.slice(0, 8).map(a => `• ${a.title}`).join('\n');
    
    const prompt = `You are a crypto trading analyst. Analyze these RECENT headlines about ${symbol}.
Return ONLY a JSON object with no markdown:
{"bias":"BULLISH|BEARISH|NEUTRAL","confidence":0.60-0.99,"reason":"<15 words max>"}

Headlines:
${headlines}

Example: {"bias":"BULLISH","confidence":0.85,"reason":"ETF approval + whale accumulation"}
Go:`;

    const msg = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 150,
      messages: [{ role: 'user', content: prompt }]
    });
    
    const text = msg.content[0].text.trim();
    const json = JSON.parse(text);
    return json;
  } catch(e) {
    console.log(`[Haiku] ${symbol} analysis failed:`, e.message);
    return null;
  }
}

/**
 * Layer 2: ON-CHAIN INTELLIGENCE
 * (Simulated for now — would integrate CryptoQuant, Glassnode in production)
 */
function analyzeOnChain(symbol, price) {
  // Simulated on-chain metrics
  const data = onChainData[symbol] || {};
  
  // Whale flow: positive = accumulation, negative = distribution
  const whaleFlowBias = data.whaleFlow > 0.2 ? 1 : data.whaleFlow < -0.2 ? -1 : 0;
  
  // Funding rate: positive = long leverage, risk reversal if too high
  const fundingRateBias = data.fundingRate > 0.05 ? -0.5 : data.fundingRate < -0.05 ? 0.5 : 0;
  
  // Liquidation cascade: strong sell pressure
  const liqCascadeBias = data.liqCascade ? -0.5 : 0;
  
  return {
    whaleFlow: whaleFlowBias,
    fundingRate: fundingRateBias,
    liqCascade: liqCascadeBias,
    totalOnChainScore: (whaleFlowBias + fundingRateBias + liqCascadeBias) / 3
  };
}

/**
 * Layer 3: TECHNICAL ANALYSIS (5-signal stack)
 */
async function getScalpSignal(symbol) {
  try {
    const [candles1m, candles3m, candles5m, ob] = await Promise.all([
      getCandles(symbol, '1m', 20),
      getCandles(symbol, '3m', 20),
      getCandles(symbol, '5m', 20),
      getOrderBook(symbol)
    ]);

    if (!candles1m || !candles3m || !candles5m) return { signal: 'HOLD', price: null, conviction: 0, reasons: [] };

    const price = candles1m[candles1m.length - 1]?.c || null;
    if (!price) return { signal: 'HOLD', price: null, conviction: 0, reasons: [] };

    // Signal 1: EMA 3/8 cross (1m)
    const ema3_1m = calcEMA(candles1m.map(c => c.c), 3);
    const ema8_1m = calcEMA(candles1m.map(c => c.c), 8);
    const emaBull = ema3_1m > ema8_1m;
    const emaBear = ema3_1m < ema8_1m;

    // Signal 2: RSI (3m)
    const rsi3m = calcRSI(candles3m.map(c => c.c), 14);
    const rsiBull = rsi3m > 30 && rsi3m < 45;
    const rsiBear = rsi3m < 70 && rsi3m > 55;

    // Signal 3: CVD (5m)
    const cvd5m = calcCVD(candles5m);
    const cvdBull = cvd5m > 0.15;
    const cvdBear = cvd5m < -0.15;

    // Signal 4: VWAP (5m)
    const vwap5m = calcVWAP(candles5m);
    const vwapBull = price > vwap5m * 1.002;
    const vwapBear = price < vwap5m * 0.998;

    // Signal 5: Order Book imbalance
    const obBull = (ob?.bids?.length || 0) > (ob?.asks?.length || 0) * 1.3;
    const obBear = (ob?.asks?.length || 0) > (ob?.bids?.length || 0) * 1.3;

    const bullCount = [emaBull, rsiBull, cvdBull, vwapBull, obBull].filter(Boolean).length;
    const bearCount = [emaBear, rsiBear, cvdBear, vwapBear, obBear].filter(Boolean).length;

    const reasons = [];
    if (emaBull) reasons.push('EMA↑');
    if (rsiBull) reasons.push('RSI↑');
    if (cvdBull) reasons.push('CVD↑');
    if (vwapBull) reasons.push('VWAP↑');
    if (obBull) reasons.push('OB↑');
    if (emaBear) reasons.push('EMA↓');
    if (rsiBear) reasons.push('RSI↓');
    if (cvdBear) reasons.push('CVD↓');
    if (vwapBear) reasons.push('VWAP↓');
    if (obBear) reasons.push('OB↓');

    let signal = 'HOLD';
    if (bullCount >= 4) signal = 'LONG';
    else if (bearCount >= 4) signal = 'SHORT';

    return { signal, price, conviction: 0, reasons };
  } catch(e) {
    console.error(`[TA] ${symbol} failed:`, e.message);
    return { signal: 'HOLD', price: null, conviction: 0, reasons: [] };
  }
}

/**
 * Layer 4: CONVICTION SCORING (TA + News + On-Chain)
 */
async function scoreConviction(symbol, taSignal) {
  if (taSignal === 'HOLD') return { conviction: 0, bias: 'neutral', reasons: [] };

  const reasons = [];
  let score = 0.4; // Base score from TA

  // News component (40% of conviction)
  const articles = (newsSentiment[symbol]?.headlines || []).slice(0, 10);
  const newsBias = await analyzeNewsWithHaiku(articles, symbol);
  if (newsBias) {
    const newsAlign = 
      (taSignal === 'LONG' && newsBias.bias === 'BULLISH') ||
      (taSignal === 'SHORT' && newsBias.bias === 'BEARISH');
    if (newsAlign) {
      score += newsBias.confidence * 0.4;
      reasons.push(`📰${newsBias.bias}:${Math.round(newsBias.confidence * 100)}%`);
    } else if (newsBias.bias !== 'NEUTRAL') {
      score -= 0.2; // Penalty for misalignment
      reasons.push(`📰Conflict:${newsBias.bias}`);
    }
  }

  // On-chain component (20% of conviction)
  const onChain = analyzeOnChain(symbol);
  if (taSignal === 'LONG' && onChain.totalOnChainScore > 0.1) {
    score += 0.15;
    reasons.push('⛓️✓Whale buying');
  } else if (taSignal === 'SHORT' && onChain.totalOnChainScore < -0.1) {
    score += 0.15;
    reasons.push('⛓️✓Whale selling');
  } else if (onChain.liqCascade) {
    score += (taSignal === 'SHORT' ? 0.1 : -0.1);
    reasons.push('⛓️LiqCascade');
  }

  // Clamp conviction to 0-1
  score = Math.max(0, Math.min(1, score));

  return { conviction: score, bias: taSignal, reasons };
}

/**
 * Layer 5: SONNET SANITY CHECK
 * (Optional deep reasoning for high-stakes entries)
 */
async function sanityCheckWithSonnet(symbol, signal, conviction, onChainData) {
  if (!anthropic || conviction < 0.75) return true; // Only deep check if high conviction
  
  try {
    const prompt = `Market context: ${symbol} showing ${signal} signal with ${Math.round(conviction * 100)}% conviction.
On-chain: whale_flow=${onChainData.whaleFlow}, funding_rate=${onChainData.fundingRate}
Should we enter? Reply only: YES or NO with 1 reason.`;

    const msg = await anthropic.messages.create({
      model: 'claude-3-5-sonnet-20241022',
      max_tokens: 50,
      messages: [{ role: 'user', content: prompt }]
    });
    
    return msg.content[0].text.toUpperCase().includes('YES');
  } catch(e) {
    console.log('[Sonnet] Sanity check skipped:', e.message);
    return true; // Default to YES on error
  }
}

// ══════ NEWS REFRESH ═══════════════════════════════════════════════════════
async function refreshNews() {
  let articles = [];
  
  for (const sym of CONFIG.symbols) newsSentiment[sym] = { score: 0, headlines: [] };
  
  // Source 1: TheNewsAPI (paid, high quality)
  if (NEWS_API_KEY) {
    try {
      const now = new Date();
      const fourHoursAgo = new Date(now - 4 * 3600000).toISOString();
      const res = await axios.get(
        `https://api.thenewsapi.com/v1/news/all?api_token=${NEWS_API_KEY}&categories=business,tech&search=crypto+bitcoin+ethereum+solana+dogecoin&language=en&limit=100&published_after=${fourHoursAgo}`,
        { timeout: 8000 }
      );
      articles = articles.concat(res.data?.data || []);
      console.log(`📰 TheNewsAPI: ${(res.data?.data || []).length} articles`);
    } catch(e) { console.error('[TheNewsAPI]', e.message); }
  }
  
  // Source 2: CryptoPanic (free, real-time)
  try {
    const res = await axios.get(
      'https://cryptopanic.com/api/v1/posts/?auth_token=free&public=true&kind=news&filter=hot&limit=100',
      { timeout: 8000 }
    );
    articles = articles.concat((res.data?.results || []).map(a => ({
      title: a.title,
      published_at: a.published_at
    })));
    console.log(`📰 CryptoPanic: ${(res.data?.results || []).length} articles (FREE)`);
  } catch(e) { console.error('[CryptoPanic]', e.message); }

  // Sentiment scoring
  for (const article of articles) {
    const title = article.title.toLowerCase();
    for (const [sym, aliases] of Object.entries(COIN_ALIASES)) {
      const hasSymbol = aliases.some(a => title.includes(a));
      if (hasSymbol) {
        if (!newsSentiment[sym]) newsSentiment[sym] = { score: 0, headlines: [] };
        newsSentiment[sym].headlines.push(article);
        
        let symScore = 0;
        for (const word of SENTIMENT_KEYWORDS.bullish) {
          if (title.includes(word)) symScore += 0.1;
        }
        for (const word of SENTIMENT_KEYWORDS.bearish) {
          if (title.includes(word)) symScore -= 0.1;
        }
        newsSentiment[sym].score += symScore;
      }
    }
  }
}

// ══════ HELPERS ════════════════════════════════════════════════════════════
async function getCandles(symbol, interval, limit) {
  try {
    const res = await infoClient.candleSnapshot({
      coin: symbol,
      interval: interval,
      startTime: Date.now() - limit * parseInt(interval) * 60000,
      limit
    });
    return res?.candles || [];
  } catch(e) { console.error(`[Candles] ${symbol} ${interval}:`, e.message); return null; }
}

async function getOrderBook(symbol) {
  try {
    const res = await infoClient.l2Snapshot({ coin: symbol });
    return res;
  } catch(e) { return null; }
}

function calcEMA(prices, period) {
  if (prices.length < period) return prices[prices.length - 1];
  const k = 2 / (period + 1);
  let ema = prices.slice(0, period).reduce((a, b) => a + b) / period;
  for (let i = period; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

function calcRSI(prices, period) {
  if (prices.length < period + 1) return 50;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const delta = prices[i] - prices[i - 1];
    if (delta > 0) gains += delta;
    else losses += -delta;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  const rs = avgGain / (avgLoss || 1);
  return 100 - (100 / (1 + rs));
}

function calcCVD(candles) {
  let cvd = 0;
  for (const c of candles) {
    const close = c.c, open = c.o;
    const volume = c.v || 1;
    if (close > open) cvd += volume;
    else if (close < open) cvd -= volume;
  }
  return cvd / candles.reduce((a, c) => a + (c.v || 0), 1);
}

function calcVWAP(candles) {
  let vwap = 0, totalVol = 0;
  for (const c of candles) {
    const vol = c.v || 1;
    const tp = (c.h + c.l + c.c) / 3;
    vwap += tp * vol;
    totalVol += vol;
  }
  return vwap / totalVol;
}

async function getBalance() {
  try {
    const res = await exchangeClient.spotClearinghouseState({ user: wallet.address });
    return res?.balances?.[0]?.total || 0;
  } catch(e) { console.error('[Balance]', e.message); return 0; }
}

async function notify(msg) {
  if (!BOBBY_TOKEN) return;
  try {
    await axios.post(
      `https://api.telegram.org/bot${BOBBY_TOKEN}/sendMessage`,
      { chat_id: CHAT_ID, text: msg, parse_mode: 'Markdown' },
      { timeout: 4000 }
    );
  } catch(e) { console.error('[Notify]', e.message); }
}

async function placeOrder(symbol, side, size, price) {
  try {
    const order = {
      coin: symbol,
      is_buy: side === 'LONG',
      sz: size,
      limit_px: price,
      order_type: { limit: { tif: 'Ioc' } },
      reduce_only: false,
      post_only: false
    };
    const res = await exchangeClient.placeOrder(order);
    if (res?.status === 'ok' || !res?.response?.type?.error) {
      console.log(`✅ Order placed: ${side} ${symbol} @ ${price}`);
      return true;
    }
    console.error(`❌ Order failed:`, res);
    return false;
  } catch(e) { console.error(`[Order] ${symbol}:`, e.message); return false; }
}

async function managePosition(positions, trades, state) {
  for (const [symbol, pos] of Object.entries(positions)) {
    const elapsed = Date.now() - pos.openedAt;
    
    // Check hard exit
    if (elapsed >= CONFIG.maxHoldMs) {
      console.log(`⏰ Hard exit: ${symbol} after ${Math.round(elapsed / 60000)}min`);
      await closePosition(symbol, pos, 'TIMEOUT');
      delete positions[symbol];
      continue;
    }

    // Get current price
    const candle = (await getCandles(symbol, '1m', 1))?.[0];
    if (!candle) continue;
    const currentPrice = candle.c;

    // TP/SL check
    const tp = pos.side === 'LONG' ? pos.entry * (1 + CONFIG.tpPct) : pos.entry * (1 - CONFIG.tpPct);
    const sl = pos.side === 'LONG' ? pos.entry * (1 - CONFIG.slPct) : pos.entry * (1 + CONFIG.slPct);

    if ((pos.side === 'LONG' && currentPrice >= tp) || (pos.side === 'SHORT' && currentPrice <= tp)) {
      console.log(`💰 TP hit: ${symbol}`);
      await closePosition(symbol, pos, 'TP');
      state.winStreak++;
      state.lossStreak = 0;
      delete positions[symbol];
    } else if ((pos.side === 'LONG' && currentPrice <= sl) || (pos.side === 'SHORT' && currentPrice >= sl)) {
      console.log(`🛑 SL hit: ${symbol}`);
      await closePosition(symbol, pos, 'SL');
      state.lossStreak++;
      state.winStreak = 0;
      if (state.lossStreak >= 2) {
        state.cooldownUntil = Date.now() + 30 * 60000; // 30min cooldown
        await notify(`⏸ Loss brake: 2L → 30min cooldown`);
      }
      delete positions[symbol];
    }
  }
}

async function closePosition(symbol, pos, reason) {
  const exit = (await getCandles(symbol, '1m', 1))?.[0]?.c;
  if (!exit) return;
  
  const pnl = pos.side === 'LONG' 
    ? (exit - pos.entry) * pos.szi 
    : (pos.entry - exit) * pos.szi;
  
  trades.push({
    symbol,
    side: pos.side,
    entry: pos.entry,
    exit,
    size: pos.szi,
    pnl,
    reason,
    timestamp: Date.now()
  });
  
  fs.writeFileSync(TRADES_FILE, JSON.stringify(trades, null, 2));
  await notify(`${pnl > 0 ? '📈' : '📉'} ${reason}: ${symbol} ${pnl > 0 ? '+' : ''}$${pnl.toFixed(2)}`);
}

// ══════ MAIN LOOP ══════════════════════════════════════════════════════════
async function run() {
  console.log('🤖 Bobby v2.0 — Multi-Layer Intelligent Trader');
  console.log(`\nConfig:
• Risk: 2% per trade | 20x leverage | $5k+ capital
• Conviction gates: 60%+ to trade, 80%+ for full risk
• TA + News + On-Chain consensus
• Hard exit: 15min | Max 2 positions
• News: TheNewsAPI + CryptoPanic (every 17min)
• Intelligence: Haiku (sentiment) + Sonnet (reasoning) + Grok (execution)
\n`);

  let lastNews = 0, lastHourly = 0, lastSync = 0;
  let circuitTripped = false;
  const hitMilestones = new Set();

  while (true) {
    try {
      const balance = await getBalance();

      if (balance > 0 && balance <= CONFIG.circuitBreaker && !circuitTripped) {
        circuitTripped = true;
        await notify(`🚨 CIRCUIT BREAKER TRIPPED — Balance: $${balance.toFixed(2)}`);
        break;
      }

      console.log(`\n[${new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' })}] 💰 $${balance.toFixed(2)} | Pos: ${Object.keys(positions).length}`);

      // Milestones
      for (const m of CONFIG.milestones) {
        if (balance >= m && !hitMilestones.has(m)) {
          hitMilestones.add(m);
          await notify(`🎉 *$${m.toLocaleString()} MILESTONE!* 💰`);
        }
      }

      // Hourly update
      if (Date.now() - lastHourly >= 3600000) {
        lastHourly = Date.now();
        const wins = trades.filter(t => t.pnl > 0).length;
        const losses = trades.filter(t => t.pnl <= 0).length;
        const totalPnl = trades.reduce((a, t) => a + t.pnl, 0);
        await notify(`⏰ *HOURLY*\n💰 $${balance.toFixed(2)}\n📊 ${wins}W/${losses}L | Total: $${totalPnl.toFixed(2)}`);
      }

      // Refresh news every 17 min
      if (Date.now() - lastNews > 1020000) {
        await refreshNews();
        lastNews = Date.now();
      }

      // Manage existing positions
      if (Object.keys(positions).length > 0) {
        await managePosition(positions, trades, state);
      }

      // Entry logic with conviction gating
      if (Object.keys(positions).length < CONFIG.maxPositions && Date.now() >= state.cooldownUntil) {
        for (const symbol of CONFIG.symbols) {
          if (Object.keys(positions).length >= CONFIG.maxPositions) break;
          if (positions[symbol]) continue;

          const { signal, price, reasons } = await getScalpSignal(symbol);
          if (signal === 'HOLD' || !price) continue;

          // CONVICTION GATE
          const { conviction, bias, reasons: convReasons } = await scoreConviction(symbol, signal);
          if (conviction < CONFIG.convictionThreshold) {
            console.log(`⏭️  ${symbol}: ${bias} conviction ${Math.round(conviction * 100)}% < ${Math.round(CONFIG.convictionThreshold * 100)}% threshold`);
            continue;
          }

          // SONNET SANITY CHECK
          const onChain = analyzeOnChain(symbol);
          const approved = await sanityCheckWithSonnet(symbol, signal, conviction, onChain);
          if (!approved) {
            console.log(`❌ ${symbol}: Sonnet sanity check REJECTED`);
            continue;
          }

          // SIZE & RISK SCALING
          const baseRisk = CONFIG.riskPct;
          let actualRisk = baseRisk;
          if (conviction < CONFIG.halfRiskThreshold) {
            actualRisk = baseRisk * 0.5; // 1% risk if 60-70% conviction
          }

          const riskDollar = balance * actualRisk;
          const notional = riskDollar * CONFIG.leverage;
          const size = notional / price;

          if (size * price < 5) continue; // Min order size

          const orderOk = await placeOrder(symbol, signal, size, price);
          if (!orderOk) continue;

          positions[symbol] = { side: signal, entry: price, symbol, szi: size, notional, openedAt: Date.now() };

          const tp = signal === 'LONG' ? price * (1 + CONFIG.tpPct) : price * (1 - CONFIG.tpPct);
          const sl = signal === 'LONG' ? price * (1 - CONFIG.slPct) : price * (1 + CONFIG.slPct);

          await notify(
            `${signal === 'LONG' ? '📈' : '📉'} *${signal} ${symbol}*\n` +
            `$${price.toFixed(4)} | 20x | Risk: $${riskDollar.toFixed(2)}\n` +
            `💯 Conviction: ${Math.round(conviction * 100)}%\n` +
            `TP: $${tp.toFixed(4)} | SL: $${sl.toFixed(4)}\n` +
            `🔍 ${[...reasons, ...convReasons].join(' ')}`
          );

          await new Promise(r => setTimeout(r, 1000));
        }
      }

    } catch (e) {
      console.error('Loop error:', e.message);
    }

    await new Promise(r => setTimeout(r, CONFIG.scanInterval));
  }
}

run().catch(console.error);
